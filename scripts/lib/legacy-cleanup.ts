import type { Firestore } from 'firebase-admin/firestore';
import type { Storage } from 'firebase-admin/storage';

/**
 * 旧アプリ (予定・アルバム・写真・経費) のデータを探して消す処理。
 * 使い方とどこまで消すかは scripts/cleanup-legacy.ts を参照。
 *
 * 処理は「探す (plan)」と「消す (execute)」に分けてある。
 * 探す方は何も書き換えないので、本番に対して何度実行してもよい。
 */

type Bucket = ReturnType<Storage['bucket']>;

/** 旧アプリだけが使っていた families/{id} 直下のサブコレクション */
export const LEGACY_COLLECTIONS = ['events', 'albums', 'photos', 'expenses'] as const;
export type LegacyCollection = (typeof LEGACY_COLLECTIONS)[number];

/** 旧アプリだけが使っていた Cloud Storage のフォルダ。中身はすべて消してよい */
const LEGACY_FOLDER = /^families\/[^/]+\/(photos|thumbnails)\//;

/** Firestore の `in` に一度に渡せる値の数 */
const IN_QUERY_LIMIT = 30;
/** Cloud Storage のオブジェクトを同時に消す数 */
const DELETE_CONCURRENCY = 20;

export type FamilyReport = {
  familyId: string;
  memberCount: number;
  /** サブコレクション直下のドキュメント数 (さらに下のサブコレクションは数えない) */
  docCounts: Record<LegacyCollection, number>;
};

export type LegacyCleanupPlan = {
  families: FamilyReport[];
  /** 消す Cloud Storage のオブジェクト (写真・サムネイル・旧経費のレシート) */
  storagePaths: string[];
  /** 旧経費のレシートのうち、新しい記録からも参照されているので残すもの */
  keptReceiptPaths: string[];
  /** 旧経費から参照されているレシートの数 (バケットに無いものも含む) */
  referencedReceiptCount: number;
};

/** 旧経費が参照しているレシートが、バケットに 1 つも見つからない (--bucket の指定違いが疑われる) */
export function receiptsMissingFromBucket(plan: LegacyCleanupPlan): boolean {
  const legacyReceiptsFound =
    plan.keptReceiptPaths.length + plan.storagePaths.filter(isReceiptPath).length;
  return plan.referencedReceiptCount > 0 && legacyReceiptsFound === 0;
}

/** 消すものを探す。何も書き換えない */
export async function planLegacyCleanup(db: Firestore, bucket: Bucket): Promise<LegacyCleanupPlan> {
  // listDocuments はドキュメント本体が無くサブコレクションだけ残っているペアも返す
  const familyRefs = await db.collection('families').listDocuments();
  const families: FamilyReport[] = [];
  const legacyReceipts = new Set<string>();
  const usedReceipts = new Set<string>();

  for (const familyRef of familyRefs) {
    const docCounts = {} as Record<LegacyCollection, number>;
    for (const name of LEGACY_COLLECTIONS) {
      const snap = await familyRef.collection(name).count().get();
      docCounts[name] = snap.data().count;
    }
    const members = await familyRef.collection('members').count().get();
    families.push({ familyId: familyRef.id, memberCount: members.data().count, docCounts });

    if (docCounts.expenses === 0) continue;

    // 旧経費のレシートは新しい記録と同じ receipts/ に置かれているので、フォルダごとは消せない。
    // 旧経費から参照されているものだけを消す。経費を消すと参照が分からなくなるので、先に集める
    const expenses = await familyRef.collection('expenses').select('receiptStoragePath').get();
    const familyReceipts = [
      ...new Set(
        expenses.docs
          .map((doc) => doc.get('receiptStoragePath') as unknown)
          .filter((path): path is string => isReceiptOf(path, familyRef.id)),
      ),
    ];
    familyReceipts.forEach((path) => legacyReceipts.add(path));

    // 新しい記録 (transactions) が同じ画像を指していたら残す
    for (let i = 0; i < familyReceipts.length; i += IN_QUERY_LIMIT) {
      const chunk = familyReceipts.slice(i, i + IN_QUERY_LIMIT);
      const used = await familyRef
        .collection('transactions')
        .where('receiptStoragePath', 'in', chunk)
        .select('receiptStoragePath')
        .get();
      used.docs.forEach((doc) => usedReceipts.add(doc.get('receiptStoragePath') as string));
    }
  }

  // 実際にあるオブジェクトだけを対象にする (ペアのドキュメントが無い写真もここで拾える)
  const [files] = await bucket.getFiles({ prefix: 'families/' });
  const storagePaths: string[] = [];
  const keptReceiptPaths: string[] = [];
  for (const { name } of files) {
    if (LEGACY_FOLDER.test(name)) {
      storagePaths.push(name);
    } else if (legacyReceipts.has(name)) {
      (usedReceipts.has(name) ? keptReceiptPaths : storagePaths).push(name);
    }
  }

  return {
    families,
    storagePaths: storagePaths.sort(),
    keptReceiptPaths: keptReceiptPaths.sort(),
    referencedReceiptCount: legacyReceipts.size,
  };
}

/** plan で見つけたものを消す */
export async function executeLegacyCleanup(
  db: Firestore,
  bucket: Bucket,
  plan: LegacyCleanupPlan,
  onProgress: (message: string) => void = () => {},
): Promise<void> {
  // 1. Cloud Storage を先に消す。途中で止まっても旧経費 (レシートの参照元) が残っているので、
  //    もう一度実行すれば続きから消せる
  for (let i = 0; i < plan.storagePaths.length; i += DELETE_CONCURRENCY) {
    const chunk = plan.storagePaths.slice(i, i + DELETE_CONCURRENCY);
    await Promise.all(chunk.map((path) => bucket.file(path).delete({ ignoreNotFound: true })));
    onProgress(`Cloud Storage: ${i + chunk.length} / ${plan.storagePaths.length} 件を削除`);
  }

  // 2. Firestore。recursiveDelete は各ドキュメントの下のサブコレクションもまとめて消す。
  //    旧アプリはドキュメントの無いサブコレクションを作らないので、0 件のコレクションは飛ばす
  for (const { familyId, docCounts } of plan.families) {
    const names = LEGACY_COLLECTIONS.filter((name) => docCounts[name] > 0);
    if (names.length === 0) continue;
    for (const name of names) {
      await db.recursiveDelete(db.collection('families').doc(familyId).collection(name));
    }
    onProgress(`Firestore: families/${familyId} の旧データを削除`);
  }
}

function isReceiptPath(path: string): boolean {
  return /^families\/[^/]+\/receipts\//.test(path);
}

function isReceiptOf(path: unknown, familyId: string): boolean {
  return (
    typeof path === 'string' &&
    path.startsWith(`families/${familyId}/receipts/`) &&
    !path.includes('..') &&
    !path.includes('//')
  );
}
