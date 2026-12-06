---
paths:
  - "infra/**"
  - "Dockerfile"
  - ".dockerignore"
  - ".github/workflows/**"
  - "firebase.json"
---
<!-- インフラ・CI を触るときだけ読み込まれる（UCHI+ 所有）。 -->
# Infrastructure and CI

- Changes here are high-risk under the harness rules: plan first and get approval.
- `ci.yml` runs on PRs and on pushes to `main`: lint, typecheck, unit tests, rules tests (Java 21) and build. `deploy.yml` runs on every push to `main`: Docker build, Artifact Registry, Cloud Run, then Firestore rules and indexes. Authentication uses Workload Identity Federation; never add service-account key files or JSON keys to secrets.
- Terraform values (`*.tfvars`) and state are secret and unreadable for Claude; use `terraform.tfvars.example` for structure. `terraform apply` and `destroy`, deploys and `gcloud` deletions always need the user's approval.
- The Cloud Run image must be linux/amd64. On Apple Silicon build with `docker buildx build --platform linux/amd64 --provenance=false`.
