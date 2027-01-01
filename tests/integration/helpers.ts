import { createFamily, ensureUserProfile, joinFamilyByInviteCode } from '@/lib/data/families';
import type { ShareContext, TransactionInput } from '@/lib/data/transactions';

/** 統合テストの準備: エミュレータを空にして、ふたりのペアを作る */

export const ME = 'pair-me';
export const PARTNER = 'pair-partner';
export const context: ShareContext = { rules: {}, memberIds: [ME, PARTNER] };

export async function resetPair(): Promise<string> {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, {
    method: 'DELETE',
  });
  await ensureUserProfile({ userId: ME, displayName: 'たろう', email: null, photoUrl: null });
  await ensureUserProfile({ userId: PARTNER, displayName: 'はなこ', email: null, photoUrl: null });
  const { familyId, inviteCode } = await createFamily({
    userId: ME,
    displayName: 'たろう',
    photoUrl: null,
    name: 'たろうのペア',
  });
  await joinFamilyByInviteCode({
    userId: PARTNER,
    displayName: 'はなこ',
    photoUrl: null,
    code: inviteCode,
  });
  return familyId;
}

export function txInput(overrides: Partial<TransactionInput> = {}): TransactionInput {
  return {
    date: '2026-12-10',
    amount: 3240,
    categoryId: 'food',
    memo: 'ライフ',
    paidBy: ME,
    burdenMode: 'rule',
    receiptStoragePath: null,
    ...overrides,
  };
}
