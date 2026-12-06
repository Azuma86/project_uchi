/**
 * 旧アプリ (予定・アルバム・写真・経費) のデータを消すスクリプト。
 * 本番への切り替えで 1 回だけ使う (docs/couple-money-design.md「12. 本番への切り替え」)。
 *
 *   # 何が消えるかを確認する (何も消さない)
 *   npx tsx scripts/cleanup-legacy.ts --project <プロジェクトID> --bucket <バケット名>
 *
 *   # 実際に消す (最後にプロジェクト ID を入力して確定する)
 *   npx tsx scripts/cleanup-legacy.ts --project <プロジェクトID> --bucket <バケット名> --execute
 *
 * 認証は ADC を使う (gcloud auth application-default login)。
 * FIRESTORE_EMULATOR_HOST と FIREBASE_STORAGE_EMULATOR_HOST を両方指定すると、エミュレータに対して動く。
 *
 * 消すもの:
 *   - Firestore: families/{id} の events / albums / photos / expenses (さらに下のサブコレクションも含む)
 *   - Cloud Storage: families/{id}/photos/ と thumbnails/ のすべて、旧経費から参照されているレシート
 * 残すもの:
 *   - ペア・メンバー・ユーザー・招待コード
 *   - 新しい記録 (transactions / recurring / settlements) と、そこから参照されているレシート
 */
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { applicationDefault, deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import {
  LEGACY_COLLECTIONS,
  executeLegacyCleanup,
  planLegacyCleanup,
  receiptsMissingFromBucket,
  type LegacyCleanupPlan,
  type LegacyCollection,
} from './lib/legacy-cleanup';

const COLLECTION_LABELS: Record<LegacyCollection, string> = {
  events: '予定',
  albums: 'アルバム',
  photos: '写真',
  expenses: '経費',
};

const USAGE =
  '使い方: npx tsx scripts/cleanup-legacy.ts --project <プロジェクトID> --bucket <バケット名> [--execute]';

class UsageError extends Error {}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      project: { type: 'string' },
      bucket: { type: 'string' },
      execute: { type: 'boolean', default: false },
    },
  });
  const { project, bucket: bucketName, execute } = values;
  if (!project || !bucketName) throw new UsageError(USAGE);

  // Firestore だけエミュレータ、Storage は本番、のような取り違えを防ぐ。
  // STORAGE_EMULATOR_HOST は @google-cloud/storage が直接読むので、こちらも見る
  const firestoreEmulator = process.env.FIRESTORE_EMULATOR_HOST;
  const storageEmulator =
    process.env.FIREBASE_STORAGE_EMULATOR_HOST || process.env.STORAGE_EMULATOR_HOST;
  if (Boolean(firestoreEmulator) !== Boolean(storageEmulator)) {
    throw new UsageError(
      'FIRESTORE_EMULATOR_HOST と FIREBASE_STORAGE_EMULATOR_HOST (または STORAGE_EMULATOR_HOST) は、' +
        '両方指定するか、両方外してください。',
    );
  }
  const useEmulator = Boolean(firestoreEmulator);

  console.log(
    useEmulator
      ? `\n接続先: エミュレータ (Firestore ${firestoreEmulator} / Storage ${storageEmulator})`
      : `\n接続先: 本番 (プロジェクト ${project} / バケット ${bucketName})`,
  );
  console.log(execute ? 'モード: 削除する\n' : 'モード: 確認だけ (何も消しません)\n');

  const app = initializeApp({
    projectId: project,
    storageBucket: bucketName,
    ...(useEmulator ? {} : { credential: applicationDefault() }),
  });
  try {
    const db = getFirestore(app);
    const bucket = getStorage(app).bucket(bucketName);

    const plan = await planLegacyCleanup(db, bucket);
    printPlan(plan);

    if (!hasWork(plan)) {
      console.log('\n消すものはありません。');
      return;
    }
    if (receiptsMissingFromBucket(plan)) {
      // このまま経費を消すと、レシートが新しいレシートと見分けられないまま残ってしまう
      throw new UsageError(
        `旧経費が参照しているレシート ${plan.referencedReceiptCount} 件が、バケット ${bucketName} に 1 件もありません。\n` +
          '--bucket が正しいか (Cloud Run の GCS_BUCKET と同じか) 確認してください。何も消していません。',
      );
    }
    if (!execute) {
      console.log('\n確認だけなので何も消していません。消すときは --execute を付けて実行してください。');
      return;
    }
    if (!useEmulator) await confirm(project);

    await executeLegacyCleanup(db, bucket, plan, (message) => console.log(`  ${message}`));

    const after = await planLegacyCleanup(db, bucket);
    console.log(
      hasWork(after)
        ? '\n消しきれなかったものがあります。もう一度実行してください。'
        : '\n旧データを削除しました。',
    );
  } finally {
    await deleteApp(app);
  }
}

function printPlan(plan: LegacyCleanupPlan): void {
  console.log(`ペア: ${plan.families.length} 件`);
  for (const family of plan.families) {
    const counts = LEGACY_COLLECTIONS.map(
      (name) => `${COLLECTION_LABELS[name]} ${family.docCounts[name]}`,
    ).join(' / ');
    const warning =
      family.memberCount > 2 ? '  ← 3 人以上なので、新しいアプリでは作り直しが必要です' : '';
    console.log(`  ${family.familyId}  メンバー ${family.memberCount} 人  ${counts}${warning}`);
  }

  const byFolder = new Map<string, number>();
  for (const path of plan.storagePaths) {
    const folder = path.split('/')[2] ?? '?';
    byFolder.set(folder, (byFolder.get(folder) ?? 0) + 1);
  }
  const breakdown = [...byFolder].map(([folder, count]) => `${folder} ${count}`).join(' / ');
  console.log(
    `\nCloud Storage: 消すオブジェクト ${plan.storagePaths.length} 件${breakdown ? ` (${breakdown})` : ''}`,
  );
  for (const path of plan.storagePaths.slice(0, 5)) console.log(`  ${path}`);
  if (plan.storagePaths.length > 5) console.log(`  ... ほか ${plan.storagePaths.length - 5} 件`);

  if (plan.referencedReceiptCount > 0) {
    const found = plan.storagePaths.filter((path) => path.split('/')[2] === 'receipts').length;
    console.log(
      `旧経費が参照しているレシート: ${plan.referencedReceiptCount} 件 (うちバケットにあって消すもの ${found} 件)`,
    );
  }
  if (plan.keptReceiptPaths.length > 0) {
    console.log(
      `\n旧経費のレシートのうち、新しい記録からも参照されているので残すもの: ${plan.keptReceiptPaths.length} 件`,
    );
  }
}

function hasWork(plan: LegacyCleanupPlan): boolean {
  return (
    plan.storagePaths.length > 0 ||
    plan.families.some((family) => LEGACY_COLLECTIONS.some((name) => family.docCounts[name] > 0))
  );
}

async function confirm(project: string): Promise<void> {
  if (!process.stdin.isTTY) {
    throw new UsageError('本番のデータを消すときは、ターミナルから実行して確認に答えてください。');
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      `\n本番のデータを消します。続けるときはプロジェクト ID (${project}) を入力してください: `,
    );
    if (answer.trim() !== project) throw new UsageError('入力が一致しないので中止しました。');
  } finally {
    rl.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof UsageError ? `\n${error.message}\n` : error);
    process.exit(1);
  });
