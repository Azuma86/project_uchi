import { beforeEach, describe, expect, it } from 'vitest';
import {
  addComment,
  deleteComment,
  listTransactionsWithUnreadComments,
  markCommentsRead,
} from '@/lib/data/comments';
import { settleOpenTransactions } from '@/lib/data/settlements';
import { createTransaction, getTransaction, updateTransaction } from '@/lib/data/transactions';
import { MAX_COMMENTS } from '@/lib/comments';
import { context, ME, PARTNER, resetPair, txInput } from './helpers';

/** 記録へのひとことの統合テスト (npm run test:integration) */

let familyId = '';
beforeEach(async () => {
  familyId = await resetPair();
});

const create = () => createTransaction({ familyId, userId: ME, input: txInput(), context });
const get = async (transactionId: string) => (await getTransaction({ familyId, transactionId }))!;
const say = (transactionId: string, userId: string, text: string) =>
  addComment({ familyId, transactionId, userId, memberIds: [ME, PARTNER], text });
const unreadOf = async (userId: string) =>
  (await listTransactionsWithUnreadComments({ familyId, userId })).map((tx) => tx.id);

describe('ひとこと', () => {
  it('書いた順に並び、相手にだけ「届いています」が出て、読むと消える', async () => {
    const id = await create();
    await say(id, PARTNER, 'これ何？');
    expect(await unreadOf(ME)).toEqual([id]);
    expect(await unreadOf(PARTNER)).toEqual([]);

    await markCommentsRead({ familyId, transactionId: id, userId: ME });
    expect(await unreadOf(ME)).toEqual([]);

    await say(id, ME, 'お米だよ');
    expect((await get(id)).comments.map((c) => [c.userId, c.text])).toEqual([
      [PARTNER, 'これ何？'],
      [ME, 'お米だよ'],
    ]);
    expect(await unreadOf(PARTNER)).toEqual([id]);
  });

  it('精算済みの記録にも書け、金額・負担・精算の状態は変わらない', async () => {
    const id = await create();
    await settleOpenTransactions({ familyId, userId: ME, memberIds: [ME, PARTNER] });
    const before = await get(id);
    await say(id, PARTNER, 'ありがとう');
    expect(await get(id)).toEqual({
      ...before,
      comments: [expect.objectContaining({ userId: PARTNER, text: 'ありがとう' })],
      commentUnreadBy: [ME],
    });
  });

  it('記録を編集しても、ひとことは消えない', async () => {
    const id = await create();
    await say(id, PARTNER, 'これ何？');
    await updateTransaction({
      familyId,
      transactionId: id,
      userId: ME,
      input: txInput({ amount: 5000 }),
      context,
    });
    expect((await get(id)).comments).toHaveLength(1);
  });

  it('自分のひとことだけ消せる。全部消したら相手の「届いています」も消える', async () => {
    const id = await create();
    await say(id, PARTNER, 'まちがえた');
    const commentId = (await get(id)).comments[0]!.id;
    await expect(
      deleteComment({ familyId, transactionId: id, commentId, userId: ME }),
    ).rejects.toMatchObject({ code: 'forbidden' });

    await deleteComment({ familyId, transactionId: id, commentId, userId: PARTNER });
    expect((await get(id)).comments).toEqual([]);
    expect(await unreadOf(ME)).toEqual([]);
  });

  it('読んでいないひとことを消したら、読み終えた前のひとことを新着として出さない', async () => {
    const id = await create();
    await say(id, PARTNER, '読んだもの');
    await markCommentsRead({ familyId, transactionId: id, userId: ME });
    await say(id, PARTNER, 'まちがえた');
    expect(await unreadOf(ME)).toEqual([id]);

    const latest = (await get(id)).comments.at(-1)!;
    await deleteComment({ familyId, transactionId: id, commentId: latest.id, userId: PARTNER });
    expect(await unreadOf(ME)).toEqual([]);
  });

  it('同時に書いても両方残り、上限を超えたら断る', async () => {
    const id = await create();
    await Promise.all([say(id, ME, 'A'), say(id, PARTNER, 'B')]);
    expect((await get(id)).comments.map((c) => c.text).sort()).toEqual(['A', 'B']);

    for (let i = 2; i < MAX_COMMENTS; i += 1) await say(id, ME, String(i));
    await expect(say(id, ME, 'もう1つ')).rejects.toMatchObject({ code: 'conflict' });
  });
});
