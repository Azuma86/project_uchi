import { unstable_rethrow } from 'next/navigation';
import type { FormState } from '@/lib/form-state';

type FormAction = (prev: FormState, formData: FormData) => Promise<FormState>;

export const NETWORK_ERROR = '通信できませんでした。電波のよいところで、もう一度お試しください。';

/**
 * ブラウザから Server Action を呼ぶときに、通信の失敗をフォームのエラーとして返す。
 * 包まずに useActionState へ渡すと、圏外で押したときに画面全体がエラー画面に置き換わり、
 * 書きかけの文も消えてしまう。
 */
export function catchNetworkError(action: FormAction): FormAction {
  return async (prev, formData) => {
    try {
      return await action(prev, formData);
    } catch (error) {
      // redirect などは例外として届くので、Next.js に返す
      unstable_rethrow(error);
      return { error: NETWORK_ERROR };
    }
  };
}
