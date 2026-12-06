import { beforeEach, describe, expect, it } from 'vitest';
import {
  createUploadTarget,
  deleteObject,
  downloadObject,
  saveObjectFromBuffer,
  verifyUploadedObject,
} from '@/lib/storage/gcs';
import {
  createTransaction,
  deleteTransaction,
  updateTransaction,
  type ShareContext,
  type TransactionInput,
} from '@/lib/data/transactions';
import { getBucket } from '@/lib/firebase/admin';
import { AppError } from '@/lib/errors';

/**
 * Cloud Storage (レシート画像) の統合テスト。
 *
 *   npm run test:integration
 *
 * 検証したいこと:
 *   - 保存先パスをサーバーが生成し、クライアントが指定できないこと
 *   - アップロード後に「実物」を検証していること (申告値を信用しない)
 *   - 別のペアのパスを渡しても拒否されること
 *   - 記録の削除・レシートの差し替えで、古い画像が Cloud Storage に残らないこと
 */

const PAIR_A = 'itest-pair-a';
const PAIR_B = 'itest-pair-b';
const USER = 'itest-uploader';

/** 検証用の小さなダミー画像 (中身は問わない。サイズと Content-Type だけを見る) */
const smallImage = Buffer.alloc(2048, 0x42);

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

/** 払い出しを受けて、実際にレシートを置くところまで (ブラウザの PUT の代わり) */
async function uploadReceipt(familyId: string): Promise<string> {
  const target = await createUploadTarget({
    familyId,
    kind: 'receipt',
    contentType: 'image/webp',
    byteSize: smallImage.byteLength,
  });
  await saveObjectFromBuffer({
    storagePath: target.storagePath,
    familyId,
    contentType: 'image/webp',
    buffer: smallImage,
  });
  return target.storagePath;
}

beforeEach(async () => {
  await clearFirestore();
});

describe('アップロード先の払い出し', () => {
  it('保存先パスはサーバーが生成する (ペア ID + UUID)', async () => {
    const target = await createUploadTarget({
      familyId: PAIR_A,
      kind: 'receipt',
      contentType: 'image/webp',
      byteSize: 300_000,
    });

    expect(target.storagePath).toMatch(
      new RegExp(`^families/${PAIR_A}/receipts/[0-9a-f-]{36}\\.webp$`),
    );
    expect(target.headers['Content-Type']).toBe('image/webp');
    expect(new Date(target.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('呼び出すたびに異なるファイル名になる (上書きの防止)', async () => {
    const params = { familyId: PAIR_A, kind: 'receipt', contentType: 'image/jpeg', byteSize: 1000 } as const;
    const a = await createUploadTarget(params);
    const b = await createUploadTarget(params);
    expect(a.storagePath).not.toBe(b.storagePath);
    expect(a.storagePath).toMatch(/\.jpg$/);
  });

  it('許可されていない形式は拒否する', async () => {
    await expect(
      createUploadTarget({ familyId: PAIR_A, kind: 'receipt', contentType: 'image/svg+xml', byteSize: 1000 }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('上限 (3MB) を超えるサイズは拒否する', async () => {
    await expect(
      createUploadTarget({
        familyId: PAIR_A,
        kind: 'receipt',
        contentType: 'image/webp',
        byteSize: 3 * 1024 * 1024 + 1,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });
});

describe('アップロード後の検証', () => {
  it('実際に保存されたオブジェクトのサイズと形式を返す', async () => {
    const path = await uploadReceipt(PAIR_A);

    const meta = await verifyUploadedObject({ storagePath: path, familyId: PAIR_A, kind: 'receipt' });
    expect(meta.byteSize).toBe(smallImage.byteLength);
    expect(meta.contentType).toBe('image/webp');
  });

  it('存在しないオブジェクトは not_found になる', async () => {
    await expect(
      verifyUploadedObject({
        storagePath: `families/${PAIR_A}/receipts/00000000-0000-0000-0000-000000000000.webp`,
        familyId: PAIR_A,
        kind: 'receipt',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('別のペアのパスは拒否される (IDOR 対策)', async () => {
    const path = await uploadReceipt(PAIR_B);

    // PAIR_A のユーザーとして PAIR_B のパスを検証しようとする
    await expect(
      verifyUploadedObject({ storagePath: path, familyId: PAIR_A, kind: 'receipt' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('申告と違う巨大なファイルは削除して拒否する', async () => {
    // 「小さい」と申告して払い出しを受け、実際には上限超えを置く
    const target = await createUploadTarget({
      familyId: PAIR_A,
      kind: 'receipt',
      contentType: 'image/webp',
      byteSize: 1000,
    });
    const oversized = Buffer.alloc(3 * 1024 * 1024 + 1024, 0x41);
    await saveObjectFromBuffer({
      storagePath: target.storagePath,
      familyId: PAIR_A,
      contentType: 'image/webp',
      buffer: oversized,
    });

    await expect(
      verifyUploadedObject({ storagePath: target.storagePath, familyId: PAIR_A, kind: 'receipt' }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    // 拒否したオブジェクトは残さない (課金され続けるため)
    expect(await exists(target.storagePath)).toBe(false);
  });

  it('許可されていない Content-Type で保存されたものは削除して拒否する', async () => {
    const path = `families/${PAIR_A}/receipts/11111111-1111-1111-1111-111111111111.webp`;
    await saveObjectFromBuffer({ storagePath: path, familyId: PAIR_A, contentType: 'image/svg+xml', buffer: smallImage });

    await expect(
      verifyUploadedObject({ storagePath: path, familyId: PAIR_A, kind: 'receipt' }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
    expect(await exists(path)).toBe(false);
  });
});

describe('オブジェクトの読み取りと削除', () => {
  it('保存したバイト列を取得できる', async () => {
    const path = await uploadReceipt(PAIR_A);

    const result = await downloadObject({ storagePath: path, familyId: PAIR_A });
    expect(result.buffer.byteLength).toBe(smallImage.byteLength);
    expect(result.contentType).toBe('image/webp');
  });

  it('別のペアのオブジェクトは読み取れない', async () => {
    const path = await uploadReceipt(PAIR_B);

    await expect(downloadObject({ storagePath: path, familyId: PAIR_A })).rejects.toThrowError(AppError);
  });

  it('別のペアのオブジェクトは削除できない', async () => {
    const path = await uploadReceipt(PAIR_B);

    await expect(deleteObject({ storagePath: path, familyId: PAIR_A })).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(await exists(path)).toBe(true);

    await deleteObject({ storagePath: path, familyId: PAIR_B });
  });

  it('パスの前方一致では別のペアに届かない (pair-a と pair-a2)', async () => {
    const path = await uploadReceipt(`${PAIR_A}2`);

    await expect(downloadObject({ storagePath: path, familyId: PAIR_A })).rejects.toMatchObject({
      code: 'forbidden',
    });
    await deleteObject({ storagePath: path, familyId: `${PAIR_A}2` });
  });
});

describe('記録とレシートのライフサイクル', () => {
  const context: ShareContext = { rules: {}, memberIds: [USER] };

  function input(receiptStoragePath: string | null): TransactionInput {
    return {
      date: '2026-12-06',
      amount: 3240,
      categoryId: 'food',
      memo: 'スーパー',
      paidBy: USER,
      burdenMode: 'rule',
      receiptStoragePath,
    };
  }

  it('記録を削除すると、レシート画像も Cloud Storage から消える', async () => {
    const path = await uploadReceipt(PAIR_A);
    const id = await createTransaction({ familyId: PAIR_A, userId: USER, input: input(path), context });
    expect(await exists(path)).toBe(true);

    await deleteTransaction({ familyId: PAIR_A, transactionId: id });

    expect(await exists(path)).toBe(false);
  });

  it('レシートを差し替えると、古い画像は消える', async () => {
    const oldPath = await uploadReceipt(PAIR_A);
    const newPath = await uploadReceipt(PAIR_A);
    const id = await createTransaction({ familyId: PAIR_A, userId: USER, input: input(oldPath), context });

    await updateTransaction({
      familyId: PAIR_A,
      transactionId: id,
      userId: USER,
      input: input(newPath),
      context,
    });

    expect(await exists(oldPath)).toBe(false);
    expect(await exists(newPath)).toBe(true);
    await deleteTransaction({ familyId: PAIR_A, transactionId: id });
  });
});
