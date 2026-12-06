import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth/session';
import { getHousehold } from '@/lib/data/household';
import { resolveCategoryRule } from '@/lib/money/shares';
import { toMemberViews } from '@/lib/members';
import { CATEGORY_IDS, type CategoryId } from '@/lib/types';
import { AppHeader } from '@/components/nav/app-header';
import { PageMain } from '@/components/ui/card';
import { CategoryRulesForm } from '@/features/family/category-rules-form';

export const metadata: Metadata = { title: 'カテゴリ' };
export const dynamic = 'force-dynamic';

export default async function CategoryRulesPage() {
  const session = await requireSession();
  const household = await getHousehold(session.familyId);

  const initialValues = Object.fromEntries(
    CATEGORY_IDS.map((id) => {
      const rule = resolveCategoryRule(id, household.rules, household.memberIds);
      return [id, rule.type === 'split' ? 'split' : rule.userId];
    }),
  ) as Record<CategoryId, string>;

  return (
    <>
      <AppHeader session={session} title="カテゴリ" backHref="/settings" size="narrow" />
      <PageMain size="narrow">
        <p className="mb-5 px-1 text-sm leading-relaxed text-ink-soft">
          カテゴリごとに、誰が負担するかを決めます。担当でない人が払ったときは、自動で「立替」になり、精算で清算できます。使わないカテゴリは隠しておけます。
        </p>
        <CategoryRulesForm
          familyId={session.familyId}
          members={toMemberViews(household.members, session.userId)}
          initialValues={initialValues}
          initialVisible={household.visibleCategoryIds}
        />
      </PageMain>
    </>
  );
}
