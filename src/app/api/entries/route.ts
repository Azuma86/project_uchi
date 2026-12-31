import { NextResponse, type NextRequest } from 'next/server';
import { recordPairExpense } from '@/features/transactions/record';
import { toFormState } from '@/lib/actions';
import { getSessionContext, requireFamilyAccess } from '@/lib/auth/session';
import { createPersonalExpense } from '@/lib/data/personal-expenses';
import { isAppError } from '@/lib/errors';
import { isSameOrigin } from '@/lib/http/same-origin';
import { logger } from '@/lib/logging/logger';
import type { EntryResult } from '@/lib/offline/send-entry';
import { offlineEntrySchema } from '@/lib/validation/schemas';

/**
 * 新しい記録を 1 件受け取る (記録画面からの保存と、端末に預かっていた記録の送信)。
 *
 * Server Action ではなく Route Handler にしている理由:
 *   Server Action は、返事が来るまで画面の更新をまとめて待たせ、途中で打ち切れない。
 *   電波が弱いときに 12 秒で見切りをつけて端末に預かるには、中止できる fetch が要る。
 *
 * 同じ ID をもう一度受け取っても 2 件にならない (src/lib/data/create-once.ts)。
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function reply(result: EntryResult, status: number) {
  return NextResponse.json(result, { status });
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    logger.warn('別オリジンからの記録を拒否しました', { action: 'entries.csrf' });
    return reply({ status: 'rejected', message: '不正なリクエストです。' }, 403);
  }

  try {
    const session = await getSessionContext();
    if (!session) return reply({ status: 'retry' }, 401);

    const parsed = offlineEntrySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '入力内容を確認してください。';
      return reply({ status: 'rejected', message }, 400);
    }

    const { id, userId, familyId, scope, ...input } = parsed.data;
    // 記録した人と違う人がログインしていたら、その人の記録にしない (本人がログインしたときに送る)
    if (session.userId !== userId) return reply({ status: 'retry' }, 401);

    if (scope === 'me') {
      const { date, amount, categoryId, memo } = input;
      await createPersonalExpense({ userId, id, input: { date, amount, categoryId, memo } });
    } else {
      await recordPairExpense({ session: await requireFamilyAccess(familyId), id, input });
    }
    return reply({ status: 'saved', id }, 200);
  } catch (error) {
    const { error: message } = toFormState(error, { action: 'entries.create' });
    if (isAppError(error) && error.status < 500 && error.code !== 'unauthenticated') {
      return reply({ status: 'rejected', message: message ?? '記録できませんでした。' }, error.status);
    }
    return reply({ status: 'retry' }, 503);
  }
}
