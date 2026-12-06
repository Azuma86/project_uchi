import { describe, expect, it } from 'vitest';
import {
  idSchema,
  inviteCodeSchema,
  personalExpenseFormSchema,
  updatePersonalExpenseSchema,
  recurringFormSchema,
  storagePathSchema,
  transactionFormSchema,
  updateCategoryRulesSchema,
  uploadTargetSchema,
} from '@/lib/validation/schemas';

/**
 * 入力バリデーションのテスト。
 * クライアントを信用せず、サーバー側でも同じスキーマで検証するため、
 * ここが「不正な入力の最後の砦」になる。
 */

const uuid = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

describe('ID の検証', () => {
  it('英数字とハイフン・アンダースコアのみ許可する', () => {
    expect(idSchema.safeParse('abc123_-XYZ').success).toBe(true);
  });

  it('パス・トラバーサルになりうる文字を拒否する', () => {
    expect(idSchema.safeParse('../other-pair').success).toBe(false);
    expect(idSchema.safeParse('pair/child').success).toBe(false);
    expect(idSchema.safeParse('').success).toBe(false);
  });
});

describe('招待コード', () => {
  it('10桁の英数字を受け付ける (紛らわしい文字は含まない)', () => {
    expect(inviteCodeSchema.safeParse('ABCD234XYZ').success).toBe(true);
  });

  it('小文字は大文字に正規化される', () => {
    const result = inviteCodeSchema.safeParse('abcd234xyz');
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toBe('ABCD234XYZ');
  });

  it('紛らわしい文字 (O, I, 0, 1) は使えない', () => {
    expect(inviteCodeSchema.safeParse('ABCD0O1IXY').success).toBe(false);
  });

  it('桁数が違うと拒否する', () => {
    expect(inviteCodeSchema.safeParse('ABC').success).toBe(false);
  });
});

describe('支出の記録', () => {
  const valid = {
    date: '2026-12-06',
    amount: 3240,
    categoryId: 'food',
    memo: 'ライフ',
    paidBy: 'user-me',
  };

  it('正しい入力を受け付け、負担は「ルールどおり」が既定になる', () => {
    const result = transactionFormSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.burdenMode).toBe('rule');
      expect(result.data.receiptStoragePath).toBeNull();
    }
  });

  it('メモは空でもよい', () => {
    expect(transactionFormSchema.safeParse({ ...valid, memo: '' }).success).toBe(true);
  });

  it('0 円以下・小数・極端に大きい金額は拒否する', () => {
    expect(transactionFormSchema.safeParse({ ...valid, amount: 0 }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...valid, amount: 10.5 }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...valid, amount: 10_000_001 }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...valid, amount: Number.NaN }).success).toBe(false);
  });

  it('存在しないカテゴリや負担の付け方は拒否する', () => {
    expect(transactionFormSchema.safeParse({ ...valid, categoryId: 'casino' }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...valid, burdenMode: 'nobody' }).success).toBe(false);
  });

  it('払った人の ID は形式を検証する', () => {
    expect(transactionFormSchema.safeParse({ ...valid, paidBy: '../admin' }).success).toBe(false);
  });

  it('日付の形式が違うと拒否する', () => {
    expect(transactionFormSchema.safeParse({ ...valid, date: '2026/12/06' }).success).toBe(false);
  });
});

describe('自分だけの記録', () => {
  const valid = { date: '2026-12-06', amount: 1650, categoryId: 'education', memo: '技術書' };

  it('正しい入力を受け付け、メモは省略できる', () => {
    expect(personalExpenseFormSchema.safeParse(valid).success).toBe(true);
    const result = personalExpenseFormSchema.safeParse({ ...valid, memo: undefined });
    expect(result.success && result.data.memo).toBe('');
  });

  it('金額・カテゴリ・日付はふたりの記録と同じ規則で拒否する', () => {
    expect(personalExpenseFormSchema.safeParse({ ...valid, amount: 0 }).success).toBe(false);
    expect(personalExpenseFormSchema.safeParse({ ...valid, amount: 10.5 }).success).toBe(false);
    expect(personalExpenseFormSchema.safeParse({ ...valid, categoryId: 'casino' }).success).toBe(false);
    expect(personalExpenseFormSchema.safeParse({ ...valid, date: '2026/12/06' }).success).toBe(false);
    expect(personalExpenseFormSchema.safeParse({ ...valid, memo: 'あ'.repeat(101) }).success).toBe(false);
  });

  it('持ち主の userId はフォームから受け取らない (余計なキーは捨てる)', () => {
    const result = personalExpenseFormSchema.safeParse({ ...valid, userId: 'someone-else' });
    expect(result.success).toBe(true);
    expect(result.success && 'userId' in result.data).toBe(false);
  });

  it('編集する記録の ID は形式を検証する', () => {
    expect(
      updatePersonalExpenseSchema.safeParse({ expenseId: '../users/x', expense: valid }).success,
    ).toBe(false);
    expect(updatePersonalExpenseSchema.safeParse({ expenseId: 'abc_123', expense: valid }).success).toBe(
      true,
    );
  });
});

describe('固定費', () => {
  const valid = {
    name: '家賃',
    categoryId: 'rent',
    paidBy: 'user-me',
    amount: 120000,
    frequency: 'monthly',
    dayOfMonth: 27,
    month: null,
  };

  it('正しい入力を受け付ける', () => {
    expect(recurringFormSchema.safeParse(valid).success).toBe(true);
  });

  it('金額が空 (null) なら「毎回入力する」固定費として受け付ける', () => {
    expect(recurringFormSchema.safeParse({ ...valid, amount: null }).success).toBe(true);
  });

  it('引き落とし日は 1〜31', () => {
    expect(recurringFormSchema.safeParse({ ...valid, dayOfMonth: 0 }).success).toBe(false);
    expect(recurringFormSchema.safeParse({ ...valid, dayOfMonth: 32 }).success).toBe(false);
  });

  it('毎年の固定費は月が必要', () => {
    expect(recurringFormSchema.safeParse({ ...valid, frequency: 'yearly' }).success).toBe(false);
    expect(
      recurringFormSchema.safeParse({ ...valid, frequency: 'yearly', month: 5 }).success,
    ).toBe(true);
  });
});

describe('カテゴリの担当', () => {
  it('担当者の ID か split を受け付ける', () => {
    expect(
      updateCategoryRulesSchema.safeParse({
        familyId: 'pair1',
        rules: { rent: 'user-me', dining: 'split' },
        visibleCategoryIds: ['rent', 'dining', 'travel'],
      }).success,
    ).toBe(true);
  });

  it('存在しないカテゴリは拒否する', () => {
    expect(
      updateCategoryRulesSchema.safeParse({
        familyId: 'pair1',
        rules: { casino: 'split' },
        visibleCategoryIds: [],
      }).success,
    ).toBe(false);
  });

  it('表示するカテゴリは省略できる (今の表示を変えない)', () => {
    expect(updateCategoryRulesSchema.safeParse({ familyId: 'pair1', rules: {} }).success).toBe(true);
  });

  it('表示するカテゴリに存在しないカテゴリは入れられない', () => {
    expect(
      updateCategoryRulesSchema.safeParse({
        familyId: 'pair1',
        rules: {},
        visibleCategoryIds: ['food', 'casino'],
      }).success,
    ).toBe(false);
  });
});

describe('Cloud Storage のパス', () => {
  it('レシートの正規のパスを受け付ける', () => {
    expect(storagePathSchema.safeParse(`families/fam1/receipts/${uuid}.jpg`).success).toBe(true);
    expect(storagePathSchema.safeParse(`families/fam1/receipts/${uuid}.webp`).success).toBe(true);
  });

  it('レシート以外のフォルダや families 以外のパスを拒否する', () => {
    expect(storagePathSchema.safeParse(`families/fam1/photos/${uuid}.webp`).success).toBe(false);
    expect(storagePathSchema.safeParse(`secret/${uuid}.webp`).success).toBe(false);
    expect(storagePathSchema.safeParse('https://evil.example.com/x.webp').success).toBe(false);
  });

  it('パス・トラバーサルを拒否する', () => {
    expect(storagePathSchema.safeParse(`families/../../etc/passwd`).success).toBe(false);
    expect(storagePathSchema.safeParse(`families/fam1/receipts/../../../x.webp`).success).toBe(false);
  });

  it('許可されていない拡張子を拒否する', () => {
    expect(storagePathSchema.safeParse(`families/fam1/receipts/${uuid}.svg`).success).toBe(false);
    expect(storagePathSchema.safeParse(`families/fam1/receipts/${uuid}.html`).success).toBe(false);
  });
});

describe('アップロード要求', () => {
  it('許可された形式とサイズを受け付ける', () => {
    expect(
      uploadTargetSchema.safeParse({
        familyId: 'fam1',
        kind: 'receipt',
        contentType: 'image/webp',
        byteSize: 300_000,
      }).success,
    ).toBe(true);
  });

  it('WebP / JPEG 以外の形式を拒否する', () => {
    expect(
      uploadTargetSchema.safeParse({
        familyId: 'fam1',
        kind: 'receipt',
        contentType: 'image/svg+xml',
        byteSize: 1000,
      }).success,
    ).toBe(false);
  });

  it('上限を超えるサイズを拒否する', () => {
    expect(
      uploadTargetSchema.safeParse({
        familyId: 'fam1',
        kind: 'receipt',
        contentType: 'image/webp',
        byteSize: 50 * 1024 * 1024,
      }).success,
    ).toBe(false);
  });

  it('レシート以外の種類は受け付けない', () => {
    expect(
      uploadTargetSchema.safeParse({
        familyId: 'fam1',
        kind: 'photo',
        contentType: 'image/webp',
        byteSize: 1000,
      }).success,
    ).toBe(false);
  });
});
