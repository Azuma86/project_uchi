@AGENTS.md
<!--
UCHI+ のプロジェクト固有の事実（常時ロード。このプロジェクトが所有）。
- 作業プロセスの共通ルール: .claude/rules/harness.md（claude-harness 管理。直接編集しない）
- git 運用: .claude/rules/git-workflow.md（常時ロード）
- 領域ごとの規約は .claude/rules/ の paths: 付きファイル（該当ファイルを扱うときだけロード）
- 100 行以内を保つ。コードを読めば分かることは書かない。
-->
# UCHI+

A PWA for couples to manage shared money: who bears which category, advances and their settlement, and fixed costs. Next.js 16 App Router, Firebase Auth and Firestore, Cloud Storage, deployed to Cloud Run. UI text, docs and commit messages are Japanese.

## Commands
- Setup: `npm install` (Node 22+, JDK 21+ for the Firebase emulators)
- Local app with emulators and seed data: `npm run dev:local` (app on :3000, Emulator UI on :4000); re-seed with `npm run seed`
- Fast verification, same as the Stop gate (lint, typecheck, unit tests; about 10 s): `python3 .claude/hooks/quality_gate.py verify`
- Unit tests: `npm test`; one file: `npx vitest run --project unit tests/unit/money.test.ts`
- Firestore rules tests: `npm run test:rules`; data-layer integration tests: `npm run test:integration` (both start the emulators)
- Build: `npm run build`
- After editing `.claude/hooks/git_guard.py`: `python3 -m unittest discover -s .claude/hooks/tests`

## Gotchas
- Emulator tests fail while `npm run dev:local` is running (port clash), so stop it first. Integration tests wipe the emulator Firestore; run `npm run seed` afterwards.
- The Stop gate covers only lint, typecheck and unit tests. After touching `firebase/`, `src/lib/data/` or storage code, run the emulator tests yourself or report them as not run.
- Unit tests run with `TZ=UTC`, as Cloud Run and CI do, so timezone bugs show up there rather than in local JST runs.
- Every push to `main` deploys to production; see `.claude/rules/git-workflow.md`.
- Custom classes in `src/app/globals.css` go in `@layer components`, and `cn` does not merge conflicting Tailwind classes: change a component's look through its props (size, variant), not by overriding the same property in `className`.

## Context economy
- README.md is about 2,100 lines: never read it whole. Run `grep -n '^## ' README.md`, then read only the section you need with offset/limit.
- `docs/gcp-learning.md` holds GCP learning notes; read it only when asked.
- Use `npm ls` (e.g. `npm ls next`) instead of reading `package-lock.json`, which is denied, like `.next/` and `*.tsbuildinfo`.
- Read narrowly: find the place with `grep -n`, then read only that range. Never `cat` several whole files in one command; to understand code spread over more than about three files, ask the Explore subagent and keep only its conclusions.
- Change an existing file with Edit (small old/new text), not by rewriting it with Write, a heredoc or a script: a rewrite puts the whole file into the context again.
- Screenshots: use `node scripts/screenshot.mjs <outDir> <width> <path...>` with an outDir in the scratchpad (with `npm run dev:local` running; viewport at DPR 1 by default, options in the file header) instead of writing a new script, and never view the same image twice. For a review of several screens, pass the image paths to `ui-ux-reviewer` instead of viewing them in the main thread.
- When a unit of work is done (committed, PR opened) and the next task is unrelated, suggest `/clear` or `/handoff` instead of continuing in the same session.

## On-demand docs
- `docs/couple-money-design.md`: product rules (splitting, advances, settlement, fixed costs, data model, MVP scope). Read the relevant section before changing behavior.
- `docs/adr/`: decisions on Firestore, Cloud Run, storage, auth, security and aggregation. Read before changing those designs; record a new decision as a new ADR.
- `infra/README.md` and `infra/terraform/`: GCP resources, read before infra work.
