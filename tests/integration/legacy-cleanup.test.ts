import { beforeEach, describe, expect, it } from 'vitest';
import { getBucket, getDb } from '@/lib/firebase/admin';
import {
  LEGACY_COLLECTIONS,
  executeLegacyCleanup,
  planLegacyCleanup,
  receiptsMissingFromBucket,
} from '../../scripts/lib/legacy-cleanup';

/**
 * 旧データの削除スクリプト (scripts/cleanup-legacy.ts) の統合テスト。
 *
 *   npm run test:integration
 *
 * 検証したいこと:
 *   - 旧アプリのコレクションと写真だけが消え、ペア・メンバー・新しい記録は残ること
 *   - receipts/ のうち、旧経費だけが参照しているレシートだけが消えること
 *   - 旧経費が別のペアのレシートを指していても、そのレシートは消さないこと
 *   - --bucket の指定違いで旧経費のレシートが見つからないときに気づけること
 *   - ドキュメント本体の無いペアに残った旧データも消えること
 *   - 確認 (plan) では何も消えないこと、2 回目の実行では消すものが無いこと
 */

const PAIR = 'itest-legacy-pair';
/** ドキュメント本体が無く、サブコレクションだけが残っているペア */
const GHOST_PAIR = 'itest-legacy-ghost';

const path = (pair: string, rest: string) => `families/${pair}/${rest}`;

const OLD_RECEIPT = path(PAIR, 'receipts/old.webp');
const SHARED_RECEIPT = path(PAIR, 'receipts/shared.webp');
const NEW_RECEIPT = path(PAIR, 'receipts/new.webp');
const ORPHAN_RECEIPT = path(PAIR, 'receipts/orphan.webp');
const PHOTO = path(PAIR, 'photos/p1.webp');
const THUMBNAIL = path(PAIR, 'thumbnails/p1.webp');
const GHOST_PHOTO = path(GHOST_PAIR, 'photos/g1.webp');
/** ID の先頭が同じ別のペアのレシート (前方一致の取り違えを確かめる) */
const SIBLING_RECEIPT = path(`${PAIR}x`, 'receipts/a.webp');

const ALL_OBJECTS = [
  OLD_RECEIPT,
  SHARED_RECEIPT,
  NEW_RECEIPT,
  ORPHAN_RECEIPT,
  PHOTO,
  THUMBNAIL,
  GHOST_PHOTO,
  SIBLING_RECEIPT,
];

async function clearFirestore(): Promise<void> {
  await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${process.env.FIREBASE_PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
}

async function exists(storagePath: string): Promise<boolean> {
  const [found] = await getBucket().file(storagePath).exists();
  return found;
}

async function seedLegacyData(): Promise<void> {
  const db = getDb();
  const pair = db.collection('families').doc(PAIR);
  await pair.set({ name: 'テスト', memberCount: 2 });
  await pair.collection('members').doc('u1').set({ displayName: 'A' });
  await pair.collection('members').doc('u2').set({ displayName: 'B' });

  await pair.collection('events').doc('e1').set({ title: '旧予定' });
  await pair.collection('albums').doc('a1').set({ title: '旧アルバム' });
  // アルバムの下のサブコレクションも消えること
  await pair.collection('albums').doc('a1').collection('extra').doc('x1').set({ v: 1 });
  await pair.collection('photos').doc('p1').set({ storagePath: PHOTO, thumbnailStoragePath: THUMBNAIL });
  await pair.collection('expenses').doc('x1').set({ receiptStoragePath: OLD_RECEIPT });
  await pair.collection('expenses').doc('x2').set({ receiptStoragePath: SHARED_RECEIPT });
  await pair.collection('expenses').doc('x3').set({ receiptStoragePath: null });
  // 別のペアのレシートを指す壊れた参照は無視すること
  await pair.collection('expenses').doc('x4').set({ receiptStoragePath: SIBLING_RECEIPT });

  await pair.collection('transactions').doc('t1').set({ receiptStoragePath: NEW_RECEIPT });
  await pair.collection('transactions').doc('t2').set({ receiptStoragePath: SHARED_RECEIPT });
  await pair.collection('recurring').doc('r1').set({ name: '家賃' });
  await pair.collection('settlements').doc('s1').set({ amount: 1000 });

  await db.collection('families').doc(GHOST_PAIR).collection('events').doc('e1').set({ title: '残骸' });

  const bucket = getBucket();
  await Promise.all(
    ALL_OBJECTS.map((p) =>
      bucket.file(p).save(Buffer.alloc(16, 0x42), { contentType: 'image/webp' }),
    ),
  );
}

async function countDocs(pair: string, collection: string): Promise<number> {
  const snap = await getDb().collection('families').doc(pair).collection(collection).get();
  return snap.size;
}

describe('旧データの削除', () => {
  beforeEach(async () => {
    await clearFirestore();
    await Promise.all(ALL_OBJECTS.map((p) => getBucket().file(p).delete({ ignoreNotFound: true })));
    await seedLegacyData();
  });

  it('確認では消すものを挙げるだけで、何も消さない', async () => {
    const plan = await planLegacyCleanup(getDb(), getBucket());

    expect(plan.storagePaths).toEqual([GHOST_PHOTO, PHOTO, OLD_RECEIPT, THUMBNAIL].sort());
    expect(plan.keptReceiptPaths).toEqual([SHARED_RECEIPT]);
    expect(plan.referencedReceiptCount).toBe(2);
    expect(receiptsMissingFromBucket(plan)).toBe(false);

    const pair = plan.families.find((f) => f.familyId === PAIR);
    expect(pair).toEqual({
      familyId: PAIR,
      memberCount: 2,
      docCounts: { events: 1, albums: 1, photos: 1, expenses: 4 },
    });
    const ghost = plan.families.find((f) => f.familyId === GHOST_PAIR);
    expect(ghost?.docCounts.events).toBe(1);

    for (const p of ALL_OBJECTS) expect(await exists(p)).toBe(true);
    expect(await countDocs(PAIR, 'expenses')).toBe(4);
  });

  it('旧データだけを消し、ペアと新しい記録とそのレシートは残す', async () => {
    const plan = await planLegacyCleanup(getDb(), getBucket());
    await executeLegacyCleanup(getDb(), getBucket(), plan);

    for (const pair of [PAIR, GHOST_PAIR]) {
      for (const name of LEGACY_COLLECTIONS) expect(await countDocs(pair, name)).toBe(0);
    }
    const extra = await getDb().collection(`families/${PAIR}/albums/a1/extra`).get();
    expect(extra.size).toBe(0);

    expect((await getDb().collection('families').doc(PAIR).get()).exists).toBe(true);
    expect(await countDocs(PAIR, 'members')).toBe(2);
    expect(await countDocs(PAIR, 'transactions')).toBe(2);
    expect(await countDocs(PAIR, 'recurring')).toBe(1);
    expect(await countDocs(PAIR, 'settlements')).toBe(1);

    for (const p of [PHOTO, THUMBNAIL, OLD_RECEIPT, GHOST_PHOTO]) expect(await exists(p)).toBe(false);
    // 新しい記録のレシート・両方から参照されているレシート・どこからも参照されていないレシートは残す
    for (const p of [NEW_RECEIPT, SHARED_RECEIPT, ORPHAN_RECEIPT, SIBLING_RECEIPT]) {
      expect(await exists(p)).toBe(true);
    }
  });

  it('2 回目は消すものが無い', async () => {
    await executeLegacyCleanup(getDb(), getBucket(), await planLegacyCleanup(getDb(), getBucket()));

    const again = await planLegacyCleanup(getDb(), getBucket());
    expect(again.storagePaths).toEqual([]);
    for (const family of again.families) {
      for (const name of LEGACY_COLLECTIONS) expect(family.docCounts[name]).toBe(0);
    }
  });

  it('旧経費のレシートがバケットに 1 つも無いときは、バケットの指定違いとして知らせる', async () => {
    await Promise.all(
      [OLD_RECEIPT, SHARED_RECEIPT].map((p) => getBucket().file(p).delete()),
    );

    const plan = await planLegacyCleanup(getDb(), getBucket());
    expect(plan.referencedReceiptCount).toBe(2);
    expect(receiptsMissingFromBucket(plan)).toBe(true);
  });
});
