'use client';

import { useActionState, useState } from 'react';
import { updateCategoryRulesAction } from '@/features/family/actions';
import { emptyFormState, type FormState } from '@/lib/form-state';
import { findPartner, type MemberView } from '@/lib/members';
import { ALWAYS_VISIBLE_CATEGORY_ID, CATEGORY_IDS, CATEGORY_LABEL, type CategoryId } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/card';
import { FormError, FormSuccess } from '@/components/ui/field';
import { MemberDot, SplitDot } from '@/components/ui/member-dot';
import { CategoryIcon } from '@/components/ui/category-icon';
import { InfoIcon, PlusIcon } from '@/components/ui/icons';
import { cn } from '@/lib/cn';

/** 「外食・デート」が「デ／ート」で切れないよう、「・」の後ろでだけ折り返せるようにする */
function breakableLabel(id: CategoryId) {
  return CATEGORY_LABEL[id].replace(/・/g, '・​');
}

/**
 * カテゴリごとの担当と、記録画面に出すカテゴリを決めるフォーム。
 * 担当の値は「担当者の UID」または 'split' (折半)。
 * 一度決めれば、記録のたびに選ぶ必要はない (このアプリの使いやすさの要)。
 * 隠したカテゴリの担当も残しておき、また表示したときに元に戻す。
 */
export function CategoryRulesForm({
  familyId,
  members,
  initialValues,
  initialVisible,
}: {
  familyId: string;
  members: MemberView[];
  /** カテゴリ → 担当者の UID または 'split' */
  initialValues: Record<CategoryId, string>;
  /** 記録画面に出すカテゴリ */
  initialVisible: CategoryId[];
}) {
  const [state, action, pending] = useActionState(updateCategoryRulesAction, emptyFormState);
  const [values, setValues] = useState(initialValues);
  const [visible, setVisible] = useState<ReadonlySet<CategoryId>>(() => new Set(initialVisible));
  // 表示を編集している間だけ、担当の切り替えの代わりに「隠す」ボタンを出す (スマホの幅に両方は入らない)。
  // 編集中に隠した行はその場に残し (指の下で行がずれないように)、「完了」で下の一覧へ移す
  const [editing, setEditing] = useState<ReadonlySet<CategoryId> | null>(null);
  const [announcement, setAnnouncement] = useState('');
  // 最後に変更したときの送信結果。保存に成功すると state が新しくなるので「未保存」が消える
  const [editedAt, setEditedAt] = useState<FormState | null>(null);
  const dirty = editedAt !== null && (editedAt === state || !state.success);
  const markDirty = () => setEditedAt(state);
  const partner = findPartner(members);

  const listedIds = CATEGORY_IDS.filter((id) => visible.has(id) || editing?.has(id));
  const otherIds = CATEGORY_IDS.filter((id) => !listedIds.includes(id));

  function setShown(id: CategoryId, show: boolean) {
    if (id === ALWAYS_VISIBLE_CATEGORY_ID) return;
    setVisible((current) => {
      const next = new Set(current);
      if (show) next.add(id);
      else next.delete(id);
      return next;
    });
    markDirty();
    setAnnouncement(`${CATEGORY_LABEL[id]}を${show ? '記録画面に出します' : '隠します'}。`);
  }

  const options = [
    ...members.map((member) => ({
      value: member.userId,
      label: member.label,
      icon: <MemberDot color={member.color} />,
    })),
    { value: 'split', label: '折半', icon: <SplitDot /> },
  ];

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="familyId" value={familyId} />
      {CATEGORY_IDS.map((id) => (
        <input key={id} type="hidden" name={`rule_${id}`} value={values[id]} />
      ))}
      {CATEGORY_IDS.filter((id) => visible.has(id)).map((id) => (
        <input key={id} type="hidden" name="visible" value={id} />
      ))}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {!partner ? (
        <p className="flex items-start gap-2 rounded-xl bg-info-soft px-3.5 py-2.5 text-sm text-info">
          <InfoIcon size={18} className="mt-px" />
          パートナーが参加すると、パートナーを担当に選べるようになります。
        </p>
      ) : null}

      <section>
        <SectionHeader
          title={`記録画面に出すカテゴリ（${visible.size}）`}
          meta={
            <Button
              type="button"
              variant={editing ? 'primary' : 'secondary'}
              size="sm"
              aria-pressed={Boolean(editing)}
              onClick={() => setEditing((current) => (current ? null : new Set(visible)))}
            >
              {editing ? '完了' : '表示を編集'}
            </Button>
          }
        />
        {editing ? (
          <p className="mb-2 px-1 text-xs leading-relaxed text-ink-soft">
            隠したカテゴリは記録画面に出なくなります。これまでの記録と担当はそのまま残ります。
          </p>
        ) : null}
        <ul className="flex flex-col divide-y divide-line/70 overflow-hidden rounded-card border border-line/70 bg-surface shadow-card">
          {listedIds.map((id) => {
            const shown = visible.has(id);
            return (
              <li key={id} className="flex min-h-[59px] items-center gap-3 px-3 py-2.5 sm:px-4">
                <span className={cn('flex min-w-0 flex-1 items-center gap-3', !shown && 'opacity-40')}>
                  <CategoryIcon categoryId={id} size="sm" />
                  <span className="min-w-0 flex-1 text-[15px] font-semibold leading-tight text-ink [word-break:keep-all]">
                    {breakableLabel(id)}
                  </span>
                </span>
                {editing ? (
                  id === ALWAYS_VISIBLE_CATEGORY_ID ? (
                    <span className="shrink-0 px-2 text-xs font-semibold text-ink-faint">いつも表示</span>
                  ) : (
                    <Button
                      type="button"
                      variant={shown ? 'ghost' : 'soft'}
                      size="sm"
                      aria-pressed={!shown}
                      aria-label={`${CATEGORY_LABEL[id]}を記録画面から隠す`}
                      onClick={() => setShown(id, !shown)}
                    >
                      {shown ? '隠す' : '元に戻す'}
                    </Button>
                  )
                ) : (
                  <div
                    className="flex shrink-0 gap-0.5 rounded-xl bg-surface-muted p-1"
                    role="radiogroup"
                    aria-label={`${CATEGORY_LABEL[id]}の担当`}
                  >
                    {options.map((option) => {
                      const selected = values[id] === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => {
                            setValues((current) => ({ ...current, [id]: option.value }));
                            markDirty();
                          }}
                          className={cn(
                            'flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 text-[13px] font-bold transition-all sm:px-3',
                            selected ? 'bg-surface text-ink shadow-card' : 'text-ink-faint hover:text-ink-soft',
                          )}
                        >
                          <span className={cn('flex', !selected && 'opacity-50')}>{option.icon}</span>
                          <span className="max-w-[4.5em] truncate sm:max-w-[7em]">{option.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {otherIds.length > 0 ? (
        <section>
          <SectionHeader title="ほかのカテゴリ" />
          <p className="mb-2 px-1 text-xs leading-relaxed text-ink-faint">
            タップすると記録画面に出ます。
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {otherIds.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setShown(id, true)}
                aria-label={`${CATEGORY_LABEL[id]}を記録画面に出す`}
                className="pressable flex min-h-[50px] items-center gap-2 rounded-xl border border-dashed border-line bg-surface px-2.5 text-left text-sm font-semibold text-ink-soft hover:border-ink-faint hover:text-ink"
              >
                <CategoryIcon categoryId={id} size="sm" />
                <span className="min-w-0 flex-1 leading-tight [word-break:keep-all]">
                  {breakableLabel(id)}
                </span>
                <PlusIcon size={16} className="shrink-0 text-ink-soft" />
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <p className="px-1 text-xs leading-relaxed text-balance text-ink-faint">
        担当を変えても、これまでの記録の負担は変わりません。これからの記録から新しい担当が使われます。
      </p>

      {/* 保存ボタンは下に固定 (行が多くてもスクロールせずに押せるように) */}
      <div className="sticky bottom-[calc(76px+env(safe-area-inset-bottom))] z-10 flex flex-col gap-2 md:bottom-4">
        <FormError message={state.error} />
        {dirty ? (
          <p className="rounded-xl bg-surface/95 px-3 py-2 text-center text-sm font-semibold text-ink-soft shadow-card">
            保存していない変更があります
          </p>
        ) : (
          <FormSuccess message={state.success} />
        )}
        <Button type="submit" size="lg" pending={pending}>
          {pending ? '保存中…' : '保存する'}
        </Button>
      </div>
    </form>
  );
}
