import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/entries/route';
import { listMonthPersonalExpenses } from '@/lib/data/personal-expenses';
import { getTransaction, listMonthTransactions } from '@/lib/data/transactions';
import { forbidden } from '@/lib/errors';
import { notifySafely } from '@/lib/notifications';
import { verifyUploadedObject } from '@/lib/storage/gcs';
import { ME, PARTNER, resetPair } from './helpers';

/** 新しい記録の入口 (/api/entries) の統合テスト。ログイン中の人だけを差し替える */

let familyId = '';
let signedInAs: string | null = ME;

vi.mock('@/lib/auth/session', () => ({
  getSessionContext: async () => (signedInAs ? { userId: signedInAs, familyId, displayName: 'テスト' } : null),
  requireFamilyAccess: async (requested: string) => {
    if (requested !== familyId) throw forbidden('このペアのデータにはアクセスできません。');
    return { userId: signedInAs, familyId, displayName: 'テスト' };
  },
}));
vi.mock('@/lib/notifications', () => ({ notifySafely: vi.fn(async () => undefined) }));
vi.mock('@/lib/storage/gcs', async (original) => ({
  ...(await original<typeof import('@/lib/storage/gcs')>()),
  verifyUploadedObject: vi.fn(async () => undefined),
}));

beforeEach(async () => {
  signedInAs = ME;
  vi.mocked(notifySafely).mockClear();
  vi.mocked(verifyUploadedObject).mockReset();
  familyId = await resetPair();
});

const entry = (overrides: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  userId: ME,
  familyId,
  scope: 'pair',
  amount: 1280,
  categoryId: 'food',
  paidBy: ME,
  date: '2026-12-30',
  memo: 'ライフ',
  burdenMode: 'rule',
  receiptStoragePath: null,
  ...overrides,
});

async function post(body: unknown, origin = 'http://app.test') {
  const response = await POST(
    new NextRequest('http://app.test/api/entries', {
      method: 'POST',
      headers: { origin, host: 'app.test', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  return { code: response.status, ...((await response.json()) as Record<string, unknown>) };
}
const all = () => listMonthTransactions({ familyId, yearMonth: '2026-12' });

describe('/api/entries', () => {
  it('ふたりの支出と自分だけの記録を受け取る。送り直しても 1 件で、通知も 1 回', async () => {
    const pair = entry();
    expect(await post(pair)).toMatchObject({ code: 200, status: 'saved', id: pair.id });
    expect(await post(pair)).toMatchObject({ code: 200, status: 'saved' });
    expect(await all()).toHaveLength(1);
    expect(notifySafely).toHaveBeenCalledTimes(1);

    const mine = entry({ scope: 'me' });
    await post(mine);
    expect(await post(mine)).toMatchObject({ status: 'saved' });
    expect(await listMonthPersonalExpenses({ userId: ME, yearMonth: '2026-12' })).toHaveLength(1);
    expect(await all()).toHaveLength(1);
    expect(notifySafely).toHaveBeenCalledTimes(1);
  });

  it('別サイト・未ログイン・別の人がログイン中・別のペアの記録は受け付けない', async () => {
    expect(await post(entry(), 'https://evil.example')).toMatchObject({ code: 403 });
    // 本人がログインしたときに送れるよう、端末に残させる
    signedInAs = PARTNER;
    expect(await post(entry())).toMatchObject({ code: 401, status: 'retry' });
    signedInAs = null;
    expect(await post(entry())).toMatchObject({ code: 401, status: 'retry' });
    signedInAs = ME;
    expect(await post(entry({ familyId: 'other' }))).toMatchObject({ code: 403, status: 'rejected' });
    expect(await all()).toEqual([]);
  });

  it('内容に問題があれば理由を返す', async () => {
    expect(await post(entry({ amount: -1 }))).toMatchObject({ code: 400, status: 'rejected' });
    expect(await post(entry({ id: 'rec_x_2026-12' }))).toMatchObject({ status: 'rejected' });
    expect(await post(entry({ paidBy: 'stranger' }))).toMatchObject({
      status: 'rejected',
      message: expect.stringContaining('払った人'),
    });
    expect(await post('not an entry')).toMatchObject({ code: 400, status: 'rejected' });
    expect(await all()).toEqual([]);
  });

  it('届いていた記録の送り直しは、あとでレシートが消えていても記録済みにする', async () => {
    const receiptStoragePath = `families/${familyId}/receipts/${randomUUID()}.webp`;
    const withReceipt = entry({ receiptStoragePath });
    await post(withReceipt);
    const missing = forbidden('レシートが見つかりません。');
    vi.mocked(verifyUploadedObject).mockRejectedValue(missing);
    expect(await post(withReceipt)).toMatchObject({ code: 200, status: 'saved' });

    // 届いていない記録や、ほかの人の同じ ID の記録なら断る
    expect(await post(entry({ receiptStoragePath }))).toMatchObject({ status: 'rejected' });
    signedInAs = PARTNER;
    expect(await post({ ...withReceipt, userId: PARTNER })).toMatchObject({ status: 'rejected' });
    expect(await getTransaction({ familyId, transactionId: withReceipt.id })).toMatchObject({
      createdBy: ME,
    });
    expect(await all()).toHaveLength(1);
  });
});
