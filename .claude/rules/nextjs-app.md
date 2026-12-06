---
paths:
  - "src/app/**"
  - "src/components/**"
  - "src/features/**"
  - "src/lib/env.ts"
  - "src/lib/firebase/**"
  - "next.config.ts"
  - "public/sw.js"
---
<!-- Next.js の画面・設定を触るときだけ読み込まれる（UCHI+ 所有）。 -->
# Next.js app

- Next.js 16 differs from training data (AGENTS.md). Before using an API you are unsure of, find the right page with `grep -rl "<api name>" node_modules/next/dist/docs | head` and read only that file; the docs tree is about 4 MB.
- There is no `NEXT_PUBLIC_*`: the same image is promoted across environments, so configuration is read at runtime from server env in `src/lib/env.ts` (server-only) and handed to the browser via `src/lib/firebase/client-config.ts`. A new env var must be added to `src/lib/env.ts`, `.env.example` and the `env_vars` of `.github/workflows/deploy.yml` (secrets go through Secret Manager and `infra/terraform/secrets.tf`).
- Modules that touch secrets or the Admin SDK start with `import 'server-only'`; never import them from client components.
- Images come from signed GCS URLs, so `next/image` is not used and `@next/next/no-img-element` is off on purpose.
