<!--
UCHI+ の git 運用ルール（常時ロード。このプロジェクトが所有。claude-harness の更新では変更されない）。
機械的に強制している部分は .claude/hooks/git_guard.py と .claude/settings.json の ask ルール。
-->
# Git workflow (UCHI+)

- `main` is production: every push to `main` runs `.github/workflows/deploy.yml` (Cloud Run + Firestore rules/indexes). Never commit or push to `main` directly; changes reach it only through a PR after CI passes. `master` is a stale branch that `main` replaced: never use it as a base or target.
- Branch from `main` (or from the unmerged branch the work depends on) as `type/short-kebab-topic`, where type is feat, fix, refactor, docs, test, chore or ci.
- Commit messages follow the existing history: Conventional Commits with a Japanese summary and a half-width space after the colon, e.g. `fix: 月末の固定費の記録日を修正`. Optional body says why. One logical change per commit.
- Before committing: `python3 .claude/hooks/quality_gate.py verify`, plus `npm run test:rules` if `firebase/` changed. Stage explicit paths (not `git add -A`), then check `git status` and `git diff --cached --stat`. The git guard blocks commits that contain `.env*`, keys, `*.tfvars` or `*.tfstate`.
- Commit only when the user asks. Pushing and creating or merging PRs need the user's go-ahead. PRs target `main` (`gh pr create --base main`); the body lists the change, the verification commands run with results, and deploy impact (Firestore rules/indexes, env vars, infra).
- `package-lock.json` is committed together with `package.json` and never hand-edited; resolve its conflicts by re-running `npm install`.
- `next dev` re-adds the Next.js block to AGENTS.md. If it shows up in the diff, commit it with your change.
