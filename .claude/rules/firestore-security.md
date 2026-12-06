---
paths:
  - "firebase/**"
  - "firebase.json"
  - "tests/rules/**"
  - "tests/integration/**"
  - "src/lib/auth/**"
  - "src/lib/permissions/**"
  - "src/lib/data/**"
  - "src/lib/storage/**"
  - "src/lib/firebase/**"
---
<!-- Firestore / 認可まわりを触るときだけ読み込まれる（UCHI+ 所有）。 -->
# Firestore, authorization and storage

- Defense in depth: clients may only *read* their own pair's documents (`firebase/firestore.rules`); every write goes through a Server Action using the Admin SDK, which bypasses rules. The server therefore re-checks pair membership (`requireFamilyAccess` in `src/lib/auth/session.ts`) and record state (`src/lib/permissions`) on every action. Never rely on the UI hiding a button.
- The catch-all `match /{document=**}` denies everything else, which keeps the retired collections closed. A new collection or field needs, in the same change: rules, a case in `tests/rules/firestore.test.ts`, converters in `src/lib/firebase/converters.ts`, and an index in `firebase/firestore.indexes.json` if queried.
- Invariants enforced in server transactions, with integration tests: a pair has at most 2 members; joining assigns a free color; settling marks all open advances settled and undo restores them.
- The pair collection is `families` (old name kept to avoid a migration). Invite codes are never readable by clients.
- Storage: the server generates object paths (random UUIDs) and checks the pair scope with a segment-exact prefix (`fam12` must not match `fam1`); files go to GCS through signed URLs. `firebase/storage.rules` is not deployed (no Firebase Storage bucket).
- Verification: rules changes need `npm run test:rules`; data-layer changes need `npm run test:integration`. Both start emulators (JDK 21+, `npm run dev:local` must be stopped) and are not part of the Stop gate. If you could not run them, say so.
- Rules and indexes deploy automatically when `main` is pushed, so a rules change ships with the app.
