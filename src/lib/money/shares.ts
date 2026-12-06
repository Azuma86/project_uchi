import {
  DEFAULT_CATEGORY_RULE,
  type BurdenMode,
  type CategoryId,
  type CategoryRule,
  type CategoryRules,
  type SettleStatus,
} from '@/lib/types';

/**
 * 「誰が払ったか」と「誰が負担するか」から、各人の負担額と立替額を決める。
 *
 * サーバー (記録の保存) とブラウザ (記録画面のプレビュー) の両方から使う
 * 純粋関数。同じ関数を通すので「画面で見た結果」と「保存される結果」がずれない。
 *
 * ルール (docs/couple-money-design.md「計算のルール」と同じ):
 *   - 担当者が払った         → 担当者の負担。立替なし
 *   - 担当でない人が払った   → 担当者の負担。払った人の立替
 *   - 折半                   → 半分ずつ。端数の 1 円は払った人が持つ
 *   - おごり (payer)         → 払った人が全額持つ。立替なし
 *   - パートナーが未参加     → 払った人が全額持つ
 */

/**
 * カテゴリのルールを決める。
 * 担当者がペアにいない (抜けた) 場合は、宙に浮かないよう折半として扱う。
 */
export function resolveCategoryRule(
  categoryId: CategoryId,
  rules: CategoryRules,
  memberIds: readonly string[],
): CategoryRule {
  const rule = rules[categoryId] ?? DEFAULT_CATEGORY_RULE;
  if (rule.type === 'owner' && !memberIds.includes(rule.userId)) return DEFAULT_CATEGORY_RULE;
  return rule;
}

export type ShareResult = {
  /** 各人の負担額。合計は amount と一致する。 */
  shares: Record<string, number>;
  /** 払っていない方が、払った人に返す額 */
  advance: number;
};

export function computeShares(params: {
  amount: number;
  paidBy: string;
  categoryId: CategoryId;
  burdenMode: BurdenMode;
  rules: CategoryRules;
  memberIds: readonly string[];
}): ShareResult {
  const { amount, paidBy } = params;
  const other = params.memberIds.find((id) => id !== paidBy) ?? null;

  // パートナーがまだ参加していなければ、払った人の負担として記録する
  if (!other) return { shares: { [paidBy]: amount }, advance: 0 };

  let bearer: 'payer' | 'other' | 'split';
  switch (params.burdenMode) {
    case 'payer':
    case 'other':
    case 'split':
      bearer = params.burdenMode;
      break;
    default: {
      const rule = resolveCategoryRule(params.categoryId, params.rules, params.memberIds);
      if (rule.type === 'split') bearer = 'split';
      else bearer = rule.userId === paidBy ? 'payer' : 'other';
    }
  }

  let otherShare: number;
  if (bearer === 'payer') otherShare = 0;
  else if (bearer === 'other') otherShare = amount;
  // 端数の 1 円は払った人が持つ (払っていない方の負担を切り捨てる)
  else otherShare = Math.floor(amount / 2);

  return {
    shares: { [paidBy]: amount - otherShare, [other]: otherShare },
    advance: otherShare,
  };
}

/** 立替があれば未精算、無ければ精算の対象外 */
export function settleStatusFor(advance: number): Exclude<SettleStatus, 'settled'> {
  return advance > 0 ? 'open' : 'none';
}
