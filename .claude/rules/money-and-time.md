---
paths:
  - "src/lib/money/**"
  - "src/lib/datetime/**"
  - "src/lib/data/**"
  - "src/lib/format/**"
  - "src/lib/validation/**"
  - "src/features/**"
  - "tests/unit/**"
  - "tests/integration/**"
---
<!-- お金の計算・日時を触るときだけ読み込まれる（UCHI+ 所有）。 -->
# Money and time rules

- The product rules live in `docs/couple-money-design.md` (section 4 on calculation, 6 on fixed costs). Read the relevant section (`grep -n '^##'`) before changing behavior, and update the doc when a rule changes.
- Amounts are integer yen. For a 50/50 split, the odd yen goes to the payer. `src/lib/money/shares.ts` is a pure function shared by the server (saving) and the browser (preview); never duplicate its logic.
- `shares`, `advance`, `settleStatus` and `yearMonth` are fixed at write time on the server. Changing category rules must not change past records, and settled records cannot be edited, deleted or turned into a treat (`src/lib/permissions`). Settlement amounts are recomputed on the server, never taken from the client.
- Fixed-cost auto-recording is idempotent: one record per cost per month, and a deleted record is not recreated.
- Time: store UTC and show or accept JST. Route every conversion through `src/lib/datetime`; never use local-time `Date` methods. `yearMonth` is the JST month. Unit tests run with `TZ=UTC`, so cover boundaries such as UTC 15:00 being 00:00 JST on the next day.
- Server Actions (`src/features/*/actions.ts`) follow one pattern: Zod `safeParse` (schemas in `src/lib/validation/schemas.ts`), then `requireFamilyAccess`, then the data layer, then `revalidatePath`, with errors mapped by `toFormState`.
