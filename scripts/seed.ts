/**
 * 開発用のシードデータ投入スクリプト。
 *
 *   npm run seed
 *
 * 前提: Firebase Emulator Suite が起動していること (npm run emulators)。
 *
 * 【安全装置】
 *   このスクリプトは「エミュレータに接続している」ことを確認してからでないと
 *   1 件も書き込まない。本番の Firestore を誤って上書きする事故を防ぐため。
 *
 * 作成されるもの:
 *   - ふたりのペア (たろう / はなこ) とカテゴリの担当
 *   - 固定費 (家賃・電気代・通信・サブスク・年払いの保険)
 *   - 先月と今月の支出 (担当者が払ったもの / 立替 / 折半 / おごり / レシート付き)
 *   - 先月分の精算
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
// 負担額の計算はアプリと同じ関数を使う (シードの値がアプリの計算とずれないように)
import { computeShares, settleStatusFor } from '../src/lib/money/shares';
import { computeNetBalance } from '../src/lib/money/balance';
import type { BurdenMode, CategoryId, CategoryRules } from '../src/lib/types';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// .env.local を読み込む
// (next dev は自動で読むが、このスクリプトは単体で動くので自前で読む)
// ---------------------------------------------------------------------------
function loadEnvLocal(): void {
  const envPath = join(__dirname, '..', '.env.local');
  if (!existsSync(envPath)) return;

  for (const rawLine of readFileSync(envPath, 'utf8').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    // 引用符を外す
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    // すでに指定されている環境変数を上書きしない
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvLocal();

// ---------------------------------------------------------------------------
// 安全装置: エミュレータ以外への接続を拒否する
// ---------------------------------------------------------------------------
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID ?? 'uchi-plus-demo';
const BUCKET = process.env.GCS_BUCKET ?? `${PROJECT_ID}.appspot.com`;

process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= '127.0.0.1:9199';

function assertEmulator(): void {
  const looksLikeEmulator =
    process.env.FIRESTORE_EMULATOR_HOST?.includes('127.0.0.1') ||
    process.env.FIRESTORE_EMULATOR_HOST?.includes('localhost');

  if (!looksLikeEmulator) {
    console.error(
      '\n中止しました: FIRESTORE_EMULATOR_HOST がローカルを指していません。\n' +
        'このスクリプトはエミュレータ専用です。本番データを壊さないため実行しません。\n',
    );
    process.exit(1);
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    console.warn(
      '警告: GOOGLE_APPLICATION_CREDENTIALS が設定されています。' +
        'エミュレータ利用時は不要です。\n',
    );
  }
}

assertEmulator();

// エミュレータへ接続する場合、Admin SDK は認証情報を必要としない
// (*_EMULATOR_HOST 環境変数を見て自動的にモックの認証情報を使う)
const app: App = initializeApp({
  projectId: PROJECT_ID,
  storageBucket: BUCKET,
});

const db = getFirestore(app);
const auth = getAuth(app);
const bucket = getStorage(app).bucket(BUCKET);

db.settings({ ignoreUndefinedProperties: true });

// ---------------------------------------------------------------------------
// 投入するデータ
// ---------------------------------------------------------------------------
const FAMILY_ID = 'seed-pair-sato';
const FAMILY_NAME = 'たろうのペア';

const TARO = {
  uid: 'seed-user-taro',
  email: 'taro@example.com',
  password: 'password123',
  displayName: 'たろう',
  color: 'blue',
};
const HANAKO = {
  uid: 'seed-user-hanako',
  email: 'hanako@example.com',
  password: 'password123',
  displayName: 'はなこ',
  color: 'coral',
};
const USERS = [TARO, HANAKO];
const MEMBER_IDS = USERS.map((user) => user.uid);

/** 項目担当型: 家賃・光熱費などはたろう、食費・日用品・通信ははなこ、外食などは折半 */
const RULES: CategoryRules = {
  rent: { type: 'owner', userId: TARO.uid },
  utilities: { type: 'owner', userId: TARO.uid },
  subscription: { type: 'owner', userId: TARO.uid },
  insurance: { type: 'owner', userId: TARO.uid },
  transport: { type: 'owner', userId: TARO.uid },
  food: { type: 'owner', userId: HANAKO.uid },
  daily: { type: 'owner', userId: HANAKO.uid },
  telecom: { type: 'owner', userId: HANAKO.uid },
  dining: { type: 'split' },
  furniture: { type: 'split' },
  medical: { type: 'split' },
  other: { type: 'split' },
};

/** JST の「今日」から dayOffset 日ずらした日の 0:00 (JST) を UTC で返す */
function jstDate(dayOffset: number): Date {
  const jstNow = new Date(Date.now() + 9 * 3600_000);
  return new Date(
    Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate() + dayOffset, -9),
  );
}

/** 今月 (monthOffset = 0) や先月 (-1) の day 日 0:00 (JST) を UTC で返す */
function jstDayOfMonth(monthOffset: number, day: number): Date {
  const jstNow = new Date(Date.now() + 9 * 3600_000);
  return new Date(Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth() + monthOffset, day, -9));
}

function yearMonthOf(date: Date): string {
  const jst = new Date(date.getTime() + 9 * 3600_000);
  return `${jst.getUTCFullYear()}-${String(jst.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function uploadSeedImage(fileName: string, storagePath: string): Promise<number> {
  const buffer = readFileSync(join(__dirname, 'seed-assets', fileName));
  await bucket.file(storagePath).save(buffer, {
    contentType: 'image/jpeg',
    resumable: false,
  });
  return buffer.byteLength;
}

/**
 * 同じシードを何度実行しても同じ状態になるように、
 * 先にシード用のペアのデータを消してから作り直す。
 * (消すのはシードが作ったペアだけ。手で作ったデータには触らない)
 */
/** 作り替える前 (家族向け) のシードが作ったもの。残っていると古い画面のデータでログインできてしまう */
const LEGACY_FAMILY_ID = 'seed-family-yamada';
const LEGACY_INVITE_CODE = 'YAMADA2026';
const LEGACY_USER_IDS = ['seed-user-dad', 'seed-user-mom', 'seed-user-kid'];

async function resetSeedData(): Promise<void> {
  await db.recursiveDelete(db.collection('families').doc(FAMILY_ID));
  for (const user of USERS) {
    // 自分だけの記録 (users/{uid}/personalExpenses) もまとめて消す
    await db.recursiveDelete(db.collection('users').doc(user.uid));
  }

  await db.recursiveDelete(db.collection('families').doc(LEGACY_FAMILY_ID));
  await db.collection('inviteCodes').doc(LEGACY_INVITE_CODE).delete();
  for (const uid of LEGACY_USER_IDS) {
    await db.collection('users').doc(uid).delete();
    try {
      await auth.deleteUser(uid);
    } catch {
      // 未作成なら無視
    }
  }

  // Cloud Storage 上のシード画像も消す (孤児オブジェクトを残さない)
  try {
    await bucket.deleteFiles({ prefix: `families/${FAMILY_ID}/` });
    await bucket.deleteFiles({ prefix: `families/${LEGACY_FAMILY_ID}/` });
  } catch {
    // エミュレータ起動直後などで失敗しても続行する
  }
}

type SeedTransaction = {
  date: Date;
  amount: number;
  categoryId: CategoryId;
  memo: string;
  paidBy: string;
  burdenMode?: BurdenMode;
  receipt?: string;
  recurringId?: string;
  /** 先月分の精算に含めるか */
  settled?: boolean;
};

async function main(): Promise<void> {
  console.log(`シードデータを投入します (project: ${PROJECT_ID})`);

  await resetSeedData();

  // -------------------------------------------------------------------------
  // 1) Authentication のユーザー
  // -------------------------------------------------------------------------
  for (const user of USERS) {
    try {
      await auth.deleteUser(user.uid);
    } catch {
      // 未作成なら無視
    }
    await auth.createUser({
      uid: user.uid,
      email: user.email,
      password: user.password,
      displayName: user.displayName,
      emailVerified: true,
    });
    console.log(`  ユーザー作成: ${user.displayName} <${user.email}>`);
  }

  // -------------------------------------------------------------------------
  // 2) ペアとメンバー
  // -------------------------------------------------------------------------
  const now = Timestamp.now();
  const familyRef = db.collection('families').doc(FAMILY_ID);
  const batch = db.batch();

  batch.set(familyRef, {
    name: FAMILY_NAME,
    createdBy: TARO.uid,
    // ふたりそろっているので招待コードは無し
    inviteCode: null,
    inviteCodeExpiresAt: null,
    memberCount: USERS.length,
    categoryRules: RULES,
    createdAt: now,
    updatedAt: now,
  });

  for (const user of USERS) {
    batch.set(familyRef.collection('members').doc(user.uid), {
      userId: user.uid,
      displayName: user.displayName,
      photoUrl: null,
      color: user.color,
      joinedAt: now,
    });
    batch.set(db.collection('users').doc(user.uid), {
      displayName: user.displayName,
      email: user.email,
      photoUrl: null,
      familyIds: [FAMILY_ID],
      lastActiveFamilyId: FAMILY_ID,
      createdAt: now,
      updatedAt: now,
    });
  }
  await batch.commit();
  console.log(`  ペアを作成: ${FAMILY_NAME} (担当ルールつき)`);

  // -------------------------------------------------------------------------
  // 3) 固定費
  //    先月分まで記録済み (lastPostedMonth = 先月) にしておく。
  //    今月分は、アプリでホームを開いたときに引き落とし日を過ぎたものから自動で記録される。
  // -------------------------------------------------------------------------
  const lastMonth = yearMonthOf(jstDayOfMonth(-1, 1));
  const recurringItems = [
    { id: 'seed-rent', name: '家賃', categoryId: 'rent', paidBy: TARO.uid, amount: 120000, frequency: 'monthly', dayOfMonth: 27, month: null },
    { id: 'seed-electricity', name: '電気代', categoryId: 'utilities', paidBy: TARO.uid, amount: null, frequency: 'monthly', dayOfMonth: 10, month: null },
    { id: 'seed-gas', name: 'ガス代', categoryId: 'utilities', paidBy: HANAKO.uid, amount: null, frequency: 'monthly', dayOfMonth: 20, month: null },
    { id: 'seed-internet', name: 'スマホ・光回線', categoryId: 'telecom', paidBy: HANAKO.uid, amount: 9680, frequency: 'monthly', dayOfMonth: 2, month: null },
    { id: 'seed-netflix', name: 'Netflix', categoryId: 'subscription', paidBy: TARO.uid, amount: 1490, frequency: 'monthly', dayOfMonth: 15, month: null },
    { id: 'seed-insurance', name: '火災保険', categoryId: 'insurance', paidBy: TARO.uid, amount: 20000, frequency: 'yearly', dayOfMonth: 1, month: 4 },
  ] as const;

  for (const item of recurringItems) {
    const { id, ...fields } = item;
    await familyRef.collection('recurring').doc(id).set({
      ...fields,
      familyId: FAMILY_ID,
      active: true,
      lastPostedMonth: item.frequency === 'monthly' ? lastMonth : null,
      createdBy: TARO.uid,
      createdAt: now,
      updatedAt: now,
    });
  }
  console.log(`  固定費を ${recurringItems.length} 件作成`);

  // -------------------------------------------------------------------------
  // 4) 支出の記録
  // -------------------------------------------------------------------------
  const receiptPaths: string[] = [];
  for (let i = 1; i <= 2; i += 1) {
    const path = `families/${FAMILY_ID}/receipts/${randomUUID()}.jpg`;
    await uploadSeedImage(`receipt-${i}.jpg`, path);
    receiptPaths.push(path);
  }

  const transactions: SeedTransaction[] = [
    // --- 先月 (精算済み) ---
    { date: jstDayOfMonth(-1, 27), amount: 120000, categoryId: 'rent', memo: '家賃', paidBy: TARO.uid, recurringId: 'seed-rent', settled: true },
    { date: jstDayOfMonth(-1, 10), amount: 7840, categoryId: 'utilities', memo: '電気代', paidBy: TARO.uid, recurringId: 'seed-electricity', settled: true },
    { date: jstDayOfMonth(-1, 20), amount: 4310, categoryId: 'utilities', memo: 'ガス代', paidBy: HANAKO.uid, recurringId: 'seed-gas', settled: true },
    { date: jstDayOfMonth(-1, 2), amount: 9680, categoryId: 'telecom', memo: 'スマホ・光回線', paidBy: HANAKO.uid, recurringId: 'seed-internet', settled: true },
    { date: jstDayOfMonth(-1, 6), amount: 6420, categoryId: 'food', memo: 'スーパー', paidBy: HANAKO.uid, settled: true },
    { date: jstDayOfMonth(-1, 14), amount: 5230, categoryId: 'food', memo: 'スーパー', paidBy: TARO.uid, settled: true },
    { date: jstDayOfMonth(-1, 18), amount: 8800, categoryId: 'dining', memo: '焼肉', paidBy: TARO.uid, settled: true },
    { date: jstDayOfMonth(-1, 22), amount: 2980, categoryId: 'daily', memo: 'ドラッグストア', paidBy: TARO.uid, settled: true },
    // --- 今月 (未精算) ---
    { date: jstDate(0), amount: 3240, categoryId: 'food', memo: 'ライフ', paidBy: TARO.uid, receipt: receiptPaths[0] },
    { date: jstDate(-1), amount: 1980, categoryId: 'daily', memo: 'ティッシュ・洗剤', paidBy: HANAKO.uid, receipt: receiptPaths[1] },
    { date: jstDate(-1), amount: 5001, categoryId: 'dining', memo: 'イタリアン', paidBy: HANAKO.uid },
    { date: jstDate(-2), amount: 4580, categoryId: 'food', memo: 'まとめ買い', paidBy: HANAKO.uid },
    { date: jstDate(-3), amount: 1200, categoryId: 'food', memo: 'パン屋さん', paidBy: TARO.uid, burdenMode: 'payer' },
    { date: jstDate(-4), amount: 12800, categoryId: 'furniture', memo: '電子レンジ', paidBy: TARO.uid },
  ];

  const settlementRef = familyRef.collection('settlements').doc();
  const settledRows: { paidBy: string; shares: Record<string, number>; id: string }[] = [];

  for (const tx of transactions) {
    const burdenMode = tx.burdenMode ?? 'rule';
    const { shares, advance } = computeShares({
      amount: tx.amount,
      paidBy: tx.paidBy,
      categoryId: tx.categoryId,
      burdenMode,
      rules: RULES,
      memberIds: MEMBER_IDS,
    });
    const settled = tx.settled === true && advance > 0;
    const ref = tx.recurringId
      ? familyRef.collection('transactions').doc(`rec_${tx.recurringId}_${yearMonthOf(tx.date)}`)
      : familyRef.collection('transactions').doc();

    await ref.set({
      familyId: FAMILY_ID,
      date: Timestamp.fromDate(tx.date),
      yearMonth: yearMonthOf(tx.date),
      amount: tx.amount,
      categoryId: tx.categoryId,
      memo: tx.memo,
      paidBy: tx.paidBy,
      burdenMode,
      shares,
      advance,
      settleStatus: settled ? 'settled' : settleStatusFor(advance),
      settlementId: settled ? settlementRef.id : null,
      recurringId: tx.recurringId ?? null,
      receiptStoragePath: tx.receipt ?? null,
      createdBy: tx.paidBy,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (settled) settledRows.push({ paidBy: tx.paidBy, shares, id: ref.id });
  }
  console.log(`  支出を ${transactions.length} 件作成 (先月分は精算済み)`);

  // -------------------------------------------------------------------------
  // 5) 先月分の精算
  // -------------------------------------------------------------------------
  const net = computeNetBalance(settledRows, MEMBER_IDS);
  await settlementRef.set({
    familyId: FAMILY_ID,
    fromUserId: net?.fromUserId ?? TARO.uid,
    toUserId: net?.toUserId ?? HANAKO.uid,
    amount: net?.amount ?? 0,
    transactionIds: settledRows.map((row) => row.id),
    settledAt: Timestamp.fromDate(jstDayOfMonth(0, 1)),
    createdBy: TARO.uid,
  });
  console.log(`  先月分の精算を作成 (${net ? `${net.amount}円` : '相殺'})`);

  // -------------------------------------------------------------------------
  // 6) 自分だけの記録 (相手には見えない)
  // -------------------------------------------------------------------------
  const personalExpenses: { uid: string; date: Date; amount: number; categoryId: CategoryId; memo: string }[] = [
    { uid: TARO.uid, date: jstDate(0), amount: 480, categoryId: 'dining', memo: 'コンビニのコーヒー' },
    { uid: TARO.uid, date: jstDate(-2), amount: 1_650, categoryId: 'education', memo: '技術書' },
    { uid: TARO.uid, date: jstDate(-5), amount: 3_300, categoryId: 'hobby', memo: 'ゲーム' },
    { uid: HANAKO.uid, date: jstDate(-1), amount: 2_200, categoryId: 'clothing', memo: 'ヘアカット' },
    { uid: HANAKO.uid, date: jstDate(-4), amount: 890, categoryId: 'dining', memo: 'ランチ' },
  ];
  for (const expense of personalExpenses) {
    await db
      .collection('users')
      .doc(expense.uid)
      .collection('personalExpenses')
      .doc()
      .set({
        date: Timestamp.fromDate(expense.date),
        yearMonth: yearMonthOf(expense.date),
        amount: expense.amount,
        categoryId: expense.categoryId,
        memo: expense.memo,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
  }
  console.log(`  自分だけの記録を ${personalExpenses.length} 件作成`);

  console.log('\n完了しました。以下でログインできます:\n');
  for (const user of USERS) {
    console.log(`  ${user.displayName.padEnd(6)} ${user.email} / ${user.password}`);
  }
  console.log('');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('シードの投入に失敗しました:', error);
    process.exit(1);
  });
