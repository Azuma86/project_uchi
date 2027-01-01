import 'server-only';
import type { DocumentData, DocumentReference } from 'firebase-admin/firestore';
import { conflict } from '@/lib/errors';

/** gRPC の ALREADY_EXISTS */
const ALREADY_EXISTS = 6;

/**
 * ドキュメントを作る。同じ ID がもうあれば、前に送った記録が届いていたとみなして何もしない。
 *
 * 通信が切れると「届いたのに返事だけ受け取れなかった」が起きるので、端末は同じ ID で送り直す。
 * ID は端末が決めるので、他の人の記録とぶつかったときは「届いていた」とは扱わない。
 *
 * @param ownerId 作った人 (createdBy) がこの人であることを確かめる。持ち主だけの場所なら null
 * @returns 新しく作ったか
 */
export async function createOnce(
  ref: DocumentReference,
  ownerId: string | null,
  data: DocumentData,
): Promise<boolean> {
  try {
    await ref.create(data);
    return true;
  } catch (error) {
    if ((error as { code?: unknown }).code !== ALREADY_EXISTS) throw error;
    const existing = await ref.get();
    if (existing.exists && ownerId !== null && existing.data()?.createdBy !== ownerId) {
      throw conflict('記録できませんでした。もう一度入力してください。');
    }
    return false;
  }
}
