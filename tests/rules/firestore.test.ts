import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

/**
 * Firestore Security Rules のテスト。
 *
 * 実行方法:
 *   npm run test:rules
 *   (firebase emulators:exec が Firestore エミュレータを起動してから実行する)
 *
 * ここで確認したいのは「アプリのコードを通さずに Firestore を直接叩かれても
 * ペアのデータが守られるか」。Server Action の判定とは独立した防御層。
 *
 * このアプリはすべての書き込みをサーバー (Admin SDK) で行うので、
 * クライアントに許すのは「自分のペアのデータを読むこと」だけ。
 */

const PROJECT_ID = 'uchi-plus-demo';

// テスト対象のペア
const PAIR_A = 'pair-sato';
const ME = 'user-me';
const PARTNER = 'user-partner';

// 別のペア (境界のテスト用)
const PAIR_B = 'pair-suzuki';
const OUTSIDER = 'user-outsider';

let testEnv: RulesTestEnvironment;

function ctx(uid: string) {
  return testEnv.authenticatedContext(uid).firestore();
}

function anon() {
  return testEnv.unauthenticatedContext().firestore();
}

const SUBCOLLECTIONS = ['transactions', 'recurring', 'settlements'] as const;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(process.cwd(), 'firebase/firestore.rules'), 'utf8'),
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();

  // ルールを無効化した状態で初期データを作る (Admin SDK で作る状況を再現)
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const now = Timestamp.now();

    await setDoc(doc(db, 'families', PAIR_A), {
      name: 'さとうのペア',
      createdBy: ME,
      memberCount: 2,
      categoryRules: { rent: { type: 'owner', userId: ME } },
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', PAIR_A, 'members', ME), {
      userId: ME,
      displayName: 'たろう',
      color: 'blue',
      joinedAt: now,
    });
    await setDoc(doc(db, 'families', PAIR_A, 'members', PARTNER), {
      userId: PARTNER,
      displayName: 'はなこ',
      color: 'coral',
      joinedAt: now,
    });
    await setDoc(doc(db, 'families', PAIR_A, 'transactions', 'tx1'), {
      familyId: PAIR_A,
      amount: 3240,
      categoryId: 'food',
      paidBy: ME,
      shares: { [ME]: 0, [PARTNER]: 3240 },
      advance: 3240,
      settleStatus: 'open',
      settlementId: null,
      yearMonth: '2026-12',
      date: now,
    });
    await setDoc(doc(db, 'families', PAIR_A, 'recurring', 'rent'), {
      familyId: PAIR_A,
      name: '家賃',
      amount: 120000,
      paidBy: ME,
    });
    await setDoc(doc(db, 'families', PAIR_A, 'settlements', 's1'), {
      familyId: PAIR_A,
      fromUserId: PARTNER,
      toUserId: ME,
      amount: 1000,
    });

    await setDoc(doc(db, 'families', PAIR_B), { name: 'すずきのペア', memberCount: 1 });
    await setDoc(doc(db, 'families', PAIR_B, 'members', OUTSIDER), {
      userId: OUTSIDER,
      displayName: 'じろう',
      color: 'blue',
    });

    await setDoc(doc(db, 'users', ME), { displayName: 'たろう', familyIds: [PAIR_A] });
    await setDoc(doc(db, 'users', ME, 'personalExpenses', 'pe1'), {
      amount: 1650,
      categoryId: 'education',
      memo: '技術書',
      yearMonth: '2026-12',
      date: now,
    });
    await setDoc(doc(db, 'inviteCodes', 'ABCD234XYZ'), { familyId: PAIR_A });
  });
});

describe('未ログイン', () => {
  it('ペアのデータは一切読めない', async () => {
    await assertFails(getDoc(doc(anon(), 'families', PAIR_A)));
    await assertFails(getDocs(collection(anon(), 'families', PAIR_A, 'transactions')));
  });
});

describe('ペアのメンバー', () => {
  it('自分のペアと、ふたりのメンバーを読める', async () => {
    await assertSucceeds(getDoc(doc(ctx(PARTNER), 'families', PAIR_A)));
    await assertSucceeds(getDocs(collection(ctx(PARTNER), 'families', PAIR_A, 'members')));
  });

  it.each(SUBCOLLECTIONS)('%s を読める', async (name) => {
    await assertSucceeds(getDocs(collection(ctx(ME), 'families', PAIR_A, name)));
  });

  it('担当ルールを直接書き換えられない (サーバー経由のみ)', async () => {
    await assertFails(
      updateDoc(doc(ctx(PARTNER), 'families', PAIR_A), {
        categoryRules: { rent: { type: 'owner', userId: PARTNER } },
      }),
    );
  });

  it('表示するカテゴリを直接書き換えられない (サーバー経由のみ)', async () => {
    await assertFails(
      updateDoc(doc(ctx(ME), 'families', PAIR_A), {
        visibleCategoryIds: ['food', 'other'],
      }),
    );
  });

  it('負担額を直接書き換えて立替を消すことはできない', async () => {
    await assertFails(
      updateDoc(doc(ctx(PARTNER), 'families', PAIR_A, 'transactions', 'tx1'), {
        shares: { [ME]: 3240, [PARTNER]: 0 },
        advance: 0,
        settleStatus: 'none',
      }),
    );
  });

  it('ひとことを直接書き込む・読んだことにすることはできない', async () => {
    const ref = doc(ctx(PARTNER), 'families', PAIR_A, 'transactions', 'tx1');
    await assertFails(
      updateDoc(ref, { comments: [{ id: 'c1', userId: ME, text: 'なりすまし', createdAt: new Date() }] }),
    );
    await assertFails(updateDoc(ref, { commentUnreadBy: [] }));
  });

  it('自分で精算済みにすることはできない', async () => {
    await assertFails(
      updateDoc(doc(ctx(PARTNER), 'families', PAIR_A, 'transactions', 'tx1'), {
        settleStatus: 'settled',
        settlementId: 'fake',
      }),
    );
    await assertFails(
      addDoc(collection(ctx(PARTNER), 'families', PAIR_A, 'settlements'), {
        fromUserId: PARTNER,
        toUserId: ME,
        amount: 0,
      }),
    );
  });

  it.each(SUBCOLLECTIONS)('%s を作成・削除できない (サーバー経由のみ)', async (name) => {
    await assertFails(addDoc(collection(ctx(ME), 'families', PAIR_A, name), { familyId: PAIR_A }));
    const existingId = { transactions: 'tx1', recurring: 'rent', settlements: 's1' }[name];
    await assertFails(deleteDoc(doc(ctx(ME), 'families', PAIR_A, name, existingId)));
  });

  it('3 人目のメンバーを直接追加できない (2 人の制限はサーバーで守る)', async () => {
    await assertFails(
      setDoc(doc(ctx(ME), 'families', PAIR_A, 'members', 'user-third'), {
        userId: 'user-third',
        displayName: 'さんにんめ',
        color: 'blue',
      }),
    );
  });

  it('自分の表示名もクライアントからは変更できない (サーバー経由のみ)', async () => {
    await assertFails(
      updateDoc(doc(ctx(ME), 'families', PAIR_A, 'members', ME), { displayName: 'へんこう' }),
    );
  });
});

describe('ペアの境界', () => {
  it('別のペアのデータは読めない', async () => {
    await assertFails(getDoc(doc(ctx(OUTSIDER), 'families', PAIR_A)));
    await assertFails(getDocs(collection(ctx(OUTSIDER), 'families', PAIR_A, 'members')));
  });

  it.each(SUBCOLLECTIONS)('別のペアの %s は読めない', async (name) => {
    await assertFails(getDocs(collection(ctx(OUTSIDER), 'families', PAIR_A, name)));
  });

  it('ペアの一覧は誰も取得できない', async () => {
    await assertFails(getDocs(collection(ctx(ME), 'families')));
  });

  it('自分をメンバーとして書き込んで、別のペアに入り込むことはできない', async () => {
    await assertFails(
      setDoc(doc(ctx(OUTSIDER), 'families', PAIR_A, 'members', OUTSIDER), {
        userId: OUTSIDER,
        displayName: 'じろう',
        color: 'coral',
      }),
    );
  });
});

describe('ユーザーと招待コード', () => {
  it('自分のユーザー情報だけ読める', async () => {
    await assertSucceeds(getDoc(doc(ctx(ME), 'users', ME)));
    await assertFails(getDoc(doc(ctx(PARTNER), 'users', ME)));
  });

  it('所属ペア (familyIds) を自分で書き換えられない', async () => {
    await assertFails(updateDoc(doc(ctx(OUTSIDER), 'users', OUTSIDER), { familyIds: [PAIR_A] }));
    await assertFails(setDoc(doc(ctx(OUTSIDER), 'users', OUTSIDER), { familyIds: [PAIR_A] }));
  });

  it('招待コードは誰も読めない (総当たりでペアを探せないように)', async () => {
    await assertFails(getDoc(doc(ctx(ME), 'inviteCodes', 'ABCD234XYZ')));
    await assertFails(getDocs(collection(ctx(OUTSIDER), 'inviteCodes')));
  });
});

describe('自分だけの記録', () => {
  it('本人は 1 件ずつ・一覧で読める', async () => {
    await assertSucceeds(getDoc(doc(ctx(ME), 'users', ME, 'personalExpenses', 'pe1')));
    await assertSucceeds(getDocs(collection(ctx(ME), 'users', ME, 'personalExpenses')));
  });

  it('同じペアの相手にも見えない', async () => {
    await assertFails(getDoc(doc(ctx(PARTNER), 'users', ME, 'personalExpenses', 'pe1')));
    await assertFails(getDocs(collection(ctx(PARTNER), 'users', ME, 'personalExpenses')));
  });

  it('ペアの外の人と未ログインは読めない', async () => {
    await assertFails(getDoc(doc(ctx(OUTSIDER), 'users', ME, 'personalExpenses', 'pe1')));
    await assertFails(getDocs(collection(anon(), 'users', ME, 'personalExpenses')));
  });

  it('本人もクライアントからは書けない (作成・変更・削除)', async () => {
    const own = collection(ctx(ME), 'users', ME, 'personalExpenses');
    await assertFails(addDoc(own, { amount: 100, categoryId: 'other', yearMonth: '2026-12' }));
    await assertFails(updateDoc(doc(own, 'pe1'), { amount: 1 }));
    await assertFails(deleteDoc(doc(own, 'pe1')));
  });

  it('相手の場所に書き込むこともできない', async () => {
    await assertFails(
      setDoc(doc(ctx(PARTNER), 'users', ME, 'personalExpenses', 'x'), { amount: 100 }),
    );
  });
});

describe('廃止したコレクション', () => {
  it.each(['expenses', 'photos', 'albums', 'events'])('%s には読み書きできない', async (name) => {
    await assertFails(getDocs(collection(ctx(ME), 'families', PAIR_A, name)));
    await assertFails(addDoc(collection(ctx(ME), 'families', PAIR_A, name), { familyId: PAIR_A }));
  });
});
