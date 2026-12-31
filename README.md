# UCHI+ (ウチプラス)

**ふたりのお金を、かんたんに。カップル・夫婦のための、支出の記録と分担のアプリ (PWA)。**

家賃・光熱費・食費・日用品などを「どちらが負担するか」をカテゴリごとに決めておくと、
記録するだけで立替と精算の金額が自動で計算されます。ふたり (2 人) 専用です。

iPhone / Android / PC のブラウザから使えます。ホーム画面に追加すればアプリのように動きます。

このリポジトリには 2 つの目的があります。

1. **毎日使えるアプリを完成させること**
2. **GCP の主要サービスを実践的に learn できる教材にすること**

そのため、コードとドキュメントには
「なぜこのサービスを選んだのか」「どこで課金が発生するのか」「どの権限が必要なのか」
を必ず書いています。GCP をはじめて触る方は
[docs/gcp-learning.md](./docs/gcp-learning.md) から読むのがおすすめです。

---

## 目次

- [できること](#できること)
- [アーキテクチャ](#アーキテクチャ)
- [使用している GCP サービス](#使用している-gcp-サービス)
- [Firestore データモデル](#firestore-データモデル)
- [Cloud Storage の構成](#cloud-storage-の構成)
- [セキュリティ設計](#セキュリティ設計)
- [IAM 構成](#iam-構成)
- [ローカル開発](#ローカル開発)
- [セットアップ (GCP プロジェクト作成から)](#セットアップ-gcp-プロジェクト作成から)
- [デプロイ](#デプロイ)
- [CI/CD](#cicd)
- [Logging](#logging)
- [Monitoring](#monitoring)
- [コスト](#コスト)
- [テスト](#テスト)
- [トラブルシューティング](#トラブルシューティング)
- [ディレクトリ構成](#ディレクトリ構成)
- [設計判断の記録 (ADR)](#設計判断の記録-adr)
- [未実装・今後の拡張](#未実装今後の拡張)

---

## できること

| 機能 | 内容 |
|------|------|
| **記録** | 金額 → カテゴリ → 保存の 3 タップ。払った人・日付・メモ・レシート写真。保存する前に「誰の負担か」が見える |
| **カテゴリの担当** | 12 のカテゴリごとに「たろう / はなこ / 折半」を決める (項目担当型)。担当でない人が払うと自動で立替になる |
| **負担の変更** | 1 件ごとに「おごり」「今回は折半」「相手の分を立て替えた」に変えられる |
| **履歴** | 月ごとの合計、ふたりの負担の割合 (2 色のバー)、カテゴリ別、立替あり・未精算での絞り込み |
| **精算** | 未精算の立替を差し引きして「はなこ → たろう 4,280 円」と 1 本で表示。精算の記録と取り消し |
| **固定費** | 家賃・光熱費・通信・サブスク・年払いの保険などを登録。引き落とし日を過ぎたら自動で記録。金額が毎回変わるものは入力を促す |
| **ホーム** | 今月の負担、精算の状況、金額の入力待ち、7 日以内の引き落とし、最近の記録 |
| **ペア** | ペアの作成、招待コードによる参加 (2 人まで)、表示名と色 |
| **PWA** | ホーム画面に追加、スタンドアロン表示、圏外での記録 |

ふたりは対等で、権限の違いはありません。どちらも記録・編集・精算ができます
(精算済みの記録だけは、精算を取り消すまで変更できません)。

計算のルールと設計の理由は [docs/couple-money-design.md](./docs/couple-money-design.md) にまとめています。

---

## アーキテクチャ

```mermaid
graph TB
    subgraph client["ふたりの端末"]
        MOBILE(["iPhone / Android<br/>PWA"])
        PC(["PC ブラウザ"])
    end

    subgraph gcp["GCP プロジェクト — asia-northeast1 (東京)"]
        subgraph run["Cloud Run (min-instances = 0)"]
            NEXT["Next.js 16<br/>Server Components<br/>Server Actions<br/>Route Handlers"]
        end

        AUTH["Firebase<br/>Authentication"]
        FS[("Cloud Firestore<br/>ペアのデータ")]
        GCS[("Cloud Storage<br/>レシート画像<br/>非公開バケット")]
        SM["Secret Manager"]
        LOG["Cloud Logging"]
        MON["Cloud Monitoring"]
        AR["Artifact Registry"]
        SA{{"Service Account<br/>uchi-plus-run"}}
    end

    subgraph ci["CI/CD"]
        GHA["GitHub Actions"]
        WIF["Workload Identity<br/>Federation"]
    end

    MOBILE -->|"① HTTPS"| NEXT
    PC -->|"① HTTPS"| NEXT
    MOBILE -.->|"② ログイン"| AUTH
    MOBILE -.->|"⑤ 署名付き URL で<br/>画像を直接やり取り"| GCS

    NEXT -->|"③ 実行 ID"| SA
    SA -->|"セッション検証"| AUTH
    SA -->|"④ 読み書き<br/>datastore.user"| FS
    SA -->|"署名付き URL 発行<br/>objectAdmin"| GCS
    SA -->|"secretAccessor"| SM
    NEXT -->|"構造化 JSON ログ"| LOG
    LOG --> MON

    GHA --> WIF
    WIF -->|"短命トークン"| AR
    WIF -->|"deploy"| NEXT
    AR -->|"イメージ取得"| NEXT

    style NEXT fill:#e2f1fa,stroke:#0b72b5
    style FS fill:#e3e9f4,stroke:#28477d
    style GCS fill:#dcf2ef,stroke:#0d7a70
    style SA fill:#fbf0db,stroke:#9a6412
```

### リクエストの流れ

```mermaid
sequenceDiagram
    autonumber
    participant B as ブラウザ
    participant R as Cloud Run<br/>(Next.js)
    participant A as Firebase Auth
    participant F as Firestore
    participant S as Cloud Storage

    Note over B,A: ログイン
    B->>A: Firebase SDK でログイン
    A-->>B: ID トークン (1時間)
    B->>R: POST /api/auth/session { idToken }
    R->>A: ID トークンを検証
    R-->>B: Set-Cookie __session (HttpOnly, 5日)

    Note over B,F: 画面表示 (Server Component)
    B->>R: GET /transactions/{id} (Cookie 付き)
    R->>A: セッション Cookie を検証 → UID
    R->>F: users / families / members を取得 → ペアを確定
    R->>F: その記録を取得
    R->>S: レシートの署名付き URL を発行 (30分)
    R-->>B: HTML (署名付き URL 埋め込み済み)
    B->>S: 画像を直接取得 (Cloud Run を経由しない)

    Note over B,F: 精算 (Server Action)
    B->>R: 精算した
    R->>R: requireFamilyAccess() でペアへの所属を確認
    R->>F: transaction: 未精算の立替を読み直して精算済みにする
    R-->>B: 画面を再描画
```

### レシートのアップロードの流れ

Cloud Run を **画像が通らない** のが要点です。CPU 時間もリクエストサイズ上限も消費しません。

```mermaid
sequenceDiagram
    autonumber
    participant B as ブラウザ
    participant R as Cloud Run
    participant S as Cloud Storage

    B->>B: Canvas で縮小 + WebP 変換<br/>(5MB → 数百KB / EXIF 除去)
    B->>R: Server Action: 署名付き URL がほしい<br/>(contentType, byteSize)
    R->>R: ペアへの所属を検証<br/>保存先パスをサーバーが生成
    R-->>B: 署名付き PUT URL (10分有効)
    B->>S: PUT 画像本体
    B->>R: Server Action: 記録を保存 (storagePath 付き)
    R->>S: 実物のサイズ・Content-Type を検証
    R->>R: Firestore に記録を保存
    R-->>B: 完了
```

---

## 使用している GCP サービス

各サービスについて「役割 / なぜ使うのか / 代替 / このアプリでの使われ方」をまとめます。

### Cloud Run

| | |
|---|---|
| **役割** | Next.js アプリをコンテナとして実行する |
| **なぜ使うのか** | **min instances = 0 でゼロまでスケールする**ため、ふたりが使っていない時間 (1 日の大半) の課金がゼロになる。サーバーの管理・HTTPS 証明書・スケーリングがすべて不要 |
| **代替** | App Engine (Flexible は常時課金) / GKE (ふたりのアプリには過剰、月 1 万円〜) / Vercel (GCP 学習にならない) |
| **このアプリでの使われ方** | すべての画面と Server Action。`asia-northeast1`、CPU 1 / メモリ 512Mi / 最大 3 インスタンス / concurrency 80。詳細は [ADR 002](./docs/adr/002-cloud-run.md) |

### Artifact Registry

| | |
|---|---|
| **役割** | Docker イメージの保管庫 |
| **なぜ使うのか** | Cloud Run はイメージを Artifact Registry (または GCR) から取得する。リポジトリ単位で IAM を設定でき、リージョンも選べる |
| **代替** | Container Registry (`gcr.io`、非推奨) / Docker Hub (GCP の IAM と統合されない、レート制限あり) |
| **このアプリでの使われ方** | GitHub Actions が `docker push`。イメージはコミット SHA でタグ付け。クリーンアップポリシーで直近 10 世代/30 日以内だけ保持 |

### Cloud Firestore

| | |
|---|---|
| **役割** | ペア・メンバー・支出の記録・固定費・精算を保存する |
| **なぜ使うのか** | 従量課金でゼロスケールする。**Security Rules によるデータベース側の防御**が使える。ペア → 記録/固定費/精算という階層構造と相性が良い |
| **代替** | Cloud SQL (常時課金 + アクセス制御を自作) / Realtime Database (クエリが弱い) / MongoDB Atlas (GCP 外) |
| **このアプリでの使われ方** | `families/{familyId}/` 配下にペアのデータを集約。サーバーからは Admin SDK、防御は Security Rules。詳細は [ADR 001](./docs/adr/001-firestore-vs-cloud-sql.md) |

### Firebase Authentication

| | |
|---|---|
| **役割** | ログイン (メール+パスワード / Google / メールリンク) |
| **なぜ使うのか** | 認証を自作すると必ず穴が空く。パスワードのハッシュ化・リセット・レート制限をすべて任せられる。**Firestore Security Rules で `request.auth.uid` がそのまま使える**のが決め手 |
| **代替** | Identity Platform (上位版。MFA/SAML が必要になったら移行) / Auth0 / NextAuth + 自前 DB |
| **このアプリでの使われ方** | Firebase UID をアプリ内部のユーザー ID として使用。ID トークン → セッション Cookie に交換。詳細は [ADR 004](./docs/adr/004-auth.md) |

### Cloud Storage

| | |
|---|---|
| **役割** | レシートの画像を保存する |
| **なぜ使うのか** | Firestore のドキュメント上限は 1MiB で画像を入れるのに向かない。大きなファイルを安く置け、署名付き URL で細かくアクセス制御できる |
| **代替** | Firestore に Base64 (不可能) / 外部 CDN (アクセス制御が弱い) |
| **このアプリでの使われ方** | 非公開バケット。`families/{familyId}/photos|thumbnails|receipts/{uuid}.webp`。署名付き URL でブラウザと直接やり取り。詳細は [ADR 003](./docs/adr/003-storage.md) |

### Secret Manager

| | |
|---|---|
| **役割** | LINE のトークンなど秘密情報を保管する |
| **なぜ使うのか** | 環境変数に直接書くとリビジョン設定や Terraform state に平文で残る。バージョン管理・監査ログ・シークレット単位の IAM が使える |
| **代替** | 環境変数に直書き (履歴に残る) / KMS で暗号化して保存 (自前実装が増える) |
| **このアプリでの使われ方** | `LINE_CHANNEL_SECRET` / `LINE_CHANNEL_ACCESS_TOKEN` の入れ物を Terraform で作成。Cloud Run が環境変数として注入。取得は `src/lib/secrets/` |

### IAM

| | |
|---|---|
| **役割** | どのサービスアカウントがどの GCP リソースを操作できるかを決める |
| **なぜ使うのか** | 権限は「漏洩したときの被害の上限」を決める。最小権限にしておけば、アプリに脆弱性があっても被害を限定できる |
| **代替** | なし (GCP の基盤機能) |
| **このアプリでの使われ方** | アプリ用とデプロイ用でサービスアカウントを分離。Editor / Owner は付与しない。[IAM 構成](#iam-構成)を参照 |

### Cloud Logging

| | |
|---|---|
| **役割** | アプリのログを集約し、検索・フィルタできるようにする |
| **なぜ使うのか** | Cloud Run の標準出力が自動転送される。**JSON で出力すれば `severity` や `userId` で絞り込める** |
| **代替** | Datadog / New Relic (有料、ふたりのアプリには過剰) |
| **このアプリでの使われ方** | `src/lib/logging/logger.ts` が構造化 JSON を出力。個人情報は自動で `[REDACTED]` |

### Cloud Monitoring

| | |
|---|---|
| **役割** | リクエスト数・レイテンシ・エラー率・インスタンス数を監視する |
| **なぜ使うのか** | 「壊れているのに気付かない」「知らないうちに課金が膨らむ」を防ぐ |
| **代替** | Uptime Robot などの外形監視 (Cloud Run の内部メトリクスは取れない) |
| **このアプリでの使われ方** | 5xx エラー率とインスタンス数のアラートを Terraform で定義 |

### GitHub Actions + Workload Identity Federation

| | |
|---|---|
| **役割** | push をトリガーにテスト → ビルド → Cloud Run へデプロイ |
| **なぜ使うのか** | **サービスアカウント鍵を GitHub に保存せずに済む。** GitHub の OIDC トークンを GCP が検証し、短命なアクセストークンに交換する |
| **代替** | Cloud Build ([選定理由](#なぜ-cloud-build-ではなく-github-actions-か)) / 手動デプロイ |
| **このアプリでの使われ方** | `.github/workflows/deploy.yml`。`attribute_condition` でリポジトリを固定 |

### 意図的に使っていないサービス

「GCP をたくさん使うこと」は目的ではありません。以下は**必要になるまで入れません**。

| サービス | 入れない理由 |
|---------|------------|
| GKE / Kubernetes | ふたりのアプリに対して運用コストが釣り合わない (月 1 万円〜) |
| Pub/Sub | 非同期処理が現状ない。通知は同期で足りている |
| Cloud Tasks | 遅延実行・リトライが必要な処理がない |
| Memorystore (Redis) | キャッシュが必要なほどのアクセスがない。常時課金 |
| BigQuery | 分析要件がない。Firestore の集計で足りている |
| Cloud CDN | 画像は署名付き URL で GCS から直接配信しており、ふたりではキャッシュの効果が薄い |
| Cloud Load Balancing | Cloud Run の標準 URL で足りる。LB は最低月 2,000 円程度かかる |

---

## Firestore データモデル

```
users/{userId}                                  ← Firebase UID
  ├── displayName, email, photoUrl
  ├── familyIds: [familyId]                     ← 所属ペア (非正規化)
  └── lastActiveFamilyId

inviteCodes/{code}                              ← 招待コード → familyId の逆引き
  ├── familyId, createdBy, createdAt
  └── expiresAt                                 (クライアントからは一切読めない)

families/{familyId}                             ← ペア (コレクション名は families のまま)
  ├── name, createdBy, createdAt, updatedAt
  ├── inviteCode, inviteCodeExpiresAt
  ├── memberCount                               ← 最大 2
  ├── categoryRules                             ← { rent: { type: 'owner', userId }, dining: { type: 'split' }, ... }
  │
  ├── members/{userId}                          ← ドキュメント ID = Firebase UID
  │     └── displayName, photoUrl, color ('blue' | 'coral'), joinedAt
  │
  ├── transactions/{transactionId}              ← 支出の記録
  │     └── date, yearMonth, amount, categoryId, memo, paidBy,
  │         burdenMode, shares { uid: 円 }, advance, settleStatus, settlementId,
  │         recurringId, receiptStoragePath, createdBy, createdAt, updatedAt
  │
  ├── recurring/{recurringId}                   ← 固定費
  │     └── name, categoryId, paidBy, amount (null = 毎回変わる),
  │         frequency, dayOfMonth, month, active, lastPostedMonth,
  │         createdBy, createdAt, updatedAt
  │
  └── settlements/{settlementId}                ← 精算
        └── fromUserId, toUserId, amount, transactionIds, settledAt, createdBy
```

### 設計の要点

**1. ペアのデータをすべて `families/{familyId}/` のサブコレクションに置いた**

Security Rules で `families/{familyId}` の階層に対して
「そのメンバーか」を 1 か所で判定できます。
クライアントが `familyId` を書き換えても、
そのペアの `members/{自分の uid}` が存在しなければアクセスできません。
これがペアの分離の根拠になっています。

コレクション名を `couples` などに変えなかったのは、認証・招待・セッションまわりの
コードと Rules をそのまま使えるためです。画面では「ペア」と表示しています。

**2. 負担額 (`shares`) と立替額 (`advance`) を書き込み時に確定する**

記録を保存するときに、カテゴリの担当ルールから各人の負担額と立替額を計算して書き込みます
(`src/lib/money/shares.ts`。記録画面のプレビューも同じ関数を使います)。

- 月の集計や精算が、記録を足し合わせるだけで済む
- あとから担当ルールを変えても、過去の月の分担が書き換わらない
- 精算額が、精算した時点の記録と一致し続ける

**3. `settleStatus` を 3 つの値で持つ**

`'none'` (立替なし) / `'open'` (未精算) / `'settled'` (精算済み)。
「未精算の立替」を `settleStatus == 'open'` の **等価条件 1 つ** で引けるので、
複合インデックスが要りません。

**4. `yearMonth` を書き込み時に確定する**

`"2026-12"` という文字列を JST で確定させています。

- 月次集計を **範囲クエリではなく等価条件 1 つ** で引ける (インデックスが小さい)
- **タイムゾーンのバグを構造的に防げる**。
  JST 基準の月を書き込み時に 1 回だけ確定するので、
  「11/30 23:30 の買い物が 12 月に計上される」事故が起きません

**5. 担当ルールをペアのドキュメントに埋め込んだ**

カテゴリは 12 個しかなく、記録のたびに必要になります。
サブコレクションにすると読み取りが増えるだけなので、マップで持たせています。

**6. 固定費の自動記録は、決まった ID で書く**

自動で作る記録の ID を `rec_{固定費ID}_{YYYY-MM}` に固定し、
固定費の `lastPostedMonth` と合わせて transaction の中で確認します。
ふたりが同時にホームを開いても、同じ月の分は 1 件しかできません。

**7. `users.familyIds` を非正規化した**

ログイン直後に「この人はどのペアに所属しているか」を知る必要があります。
これを `collectionGroup('members').where('userId','==',uid)` で探すと
コストもインデックスも増えるため、ユーザードキュメントに配列で持たせています。

**重要**: この配列はクライアントから書き換えられません
(Security Rules で `users` への書き込みを全面的に禁止し、
サーバー経由でのみ更新しています)。書き換えられると任意のペアに「所属」できてしまいます。

**8. `inviteCodes` をトップレベルに置いた**

参加しようとしている人は、まだそのペアのメンバーではないので
`families/{familyId}` を読めません。招待コードからペアを逆引きする必要があります。

このコレクションは **Security Rules で全面的に読み書き禁止** にしてあります。
読めると総当たりでペアの ID を収集できてしまうためです。
参加処理は Server Action (Admin SDK) だけが行い、transaction の中で
メンバーを数え直して 2 人を超えないようにしています。

### 集計の設計判断

「クライアント集計 / aggregate query / 集計用ドキュメント」のうち、
**「その月の記録を 1 クエリで取得してサーバー側で合計する」** 方式を採用しました
(`src/lib/money/balance.ts`)。

| 方式 | 採否 | 理由 |
|------|------|------|
| **都度集計** | **採用** | 常に正確。実装が単純。一覧表示に使うデータを使い回すので追加 read がゼロ |
| aggregate query (`sum()`) | 不採用 | 一覧表示にどのみち全件必要なので、別クエリを足すと逆にコストが増える。人ごとの負担額 (マップ) も合計できない |
| 集計用ドキュメント | 不採用 | 書き込みが重くなり、一度ズレると修復が面倒。ふたりの規模では見合わない |

ふたりの支出は月に多くて百件程度です。
Firestore の無料枠は 1 日 50,000 read なので、
履歴を 1 日 100 回開いても無料枠に収まります。
精算は未精算の立替 (`settleStatus == 'open'`) だけを読みます。精算のたびに締まるので件数は増え続けません。

**見直す条件**: 1 か月の記録が 1,000 件を超えたら集計用ドキュメントを検討します。
詳細は [ADR 006](./docs/adr/006-aggregation.md)。

### 複合インデックス

`firebase/firestore.indexes.json` で定義しています。
Firestore は「単一フィールドの並び替え」は自動でインデックスしますが、
**複数の条件を組み合わせるクエリには事前定義が必要** です。

| コレクション | フィールド | 用途 |
|------------|-----------|------|
| transactions | yearMonth ASC, date DESC | 月ごとの記録の一覧と集計 |

ほかのクエリ (未精算の立替、固定費の一覧、精算の履歴) は
等価条件 1 つか単一フィールドの並び替えなので、自動のインデックスで足ります。

作り替える前の経費・写真用のインデックスは、次のコマンドで本番から削除できます
(`--force` を付けると、ファイルに無いインデックスを消します)。

```bash
firebase deploy --only firestore:indexes --force
```

---

## Cloud Storage の構成

### バケットとパス

```
gs://{PROJECT_ID}-media/                      ← 非公開バケット (公開設定を構成レベルで禁止)
└── families/
    ├── {familyId}/
    │   └── receipts/{uuid}.webp              ← レシート (長辺 1400px, 品質 0.8)
    └── {別の familyId}/ ...
```

**パスは必ずサーバーが生成します** (`src/lib/storage/paths.ts`)。
クライアントは保存先を指定できません。ペア ID とファイル名 (UUID) はサーバーが決めます。

ファイル名に元のファイル名を使わない理由:

- 元のファイル名に個人情報が含まれることがある (`田中_クリニック_領収書.jpg`)
- 同名ファイルで上書きされる
- 推測できるファイル名は列挙攻撃の対象になる

### アップロードの制限

| 項目 | 値 | どこで検証するか |
|------|-----|----------------|
| 選択できる形式 | JPEG / PNG / WebP / HEIC / HEIF / GIF | ブラウザ (`accept` 属性) |
| 保存できる形式 | WebP / JPEG のみ | **サーバー** (署名前と、アップロード後の実物) |
| 元ファイルの上限 | 25MB | ブラウザ |
| レシート (変換後) | 3MB | **サーバー** (署名前 + 実物検証) |

**サーバーで 2 回検証しています。**

1. 署名付き URL を発行する前 — クライアントの申告値
2. アップロード完了後 — **Cloud Storage 上の実物のメタデータ**

2 が重要です。クライアントは「300KB の WebP です」と申告しながら
実際には別のものを PUT できるため、実物を確認してから Firestore に登録します。
サイズ超過や形式違反ならオブジェクトを削除して拒否します。

### EXIF の扱い

スマホの写真には **GPS 座標 (自宅の位置)** や端末情報が埋め込まれています。

UCHI+ ではブラウザの Canvas で再エンコードするため、
**アップロードされる画像から EXIF はすべて失われます**。
位置情報が Cloud Storage に保存されることはありません。

また `createImageBitmap(file, { imageOrientation: 'from-image' })` で
EXIF の回転情報を反映してから描画しているため、
縦に撮ったレシートが横向きで保存されることもありません。

### 署名付き URL (Signed URL)

バケットは非公開なので、閲覧・アップロードには署名付き URL を使います。

| | アップロード | 閲覧 |
|---|------------|------|
| **メソッド** | PUT | GET |
| **有効期限** | **10 分** (`UPLOAD_URL_TTL_SECONDS`) | **30 分** (`SIGNED_URL_TTL_SECONDS`) |
| **発行場所** | Server Action `requestUploadTargetAction` | Server Component (ページ描画時) |
| **署名する内容** | パス + メソッド + Content-Type + 期限 | パス + メソッド + 期限 |
| **発行前の検証** | ペアへの所属、サイズ、形式 | ペアへの所属 |

**発行回数を抑える工夫**

- 一覧では署名しない (レシートは記録の詳細・編集画面を開いたときだけ発行する)
- 発行済み URL をインスタンス内でメモリキャッシュし、期限の 60 秒前まで再利用する
  (`src/lib/storage/gcs.ts` の `readUrlCache`)

**署名に必要な IAM (最もハマるところ)**

Cloud Run の ADC には秘密鍵がありません。
そのためライブラリは **IAM Credentials API の `signBlob`** を使って署名します。

必要なもの:

1. サービスアカウント **自身に対する** `roles/iam.serviceAccountTokenCreator`
2. `iamcredentials.googleapis.com` の有効化

```hcl
# infra/terraform/service-accounts.tf
resource "google_service_account_iam_member" "app_token_creator" {
  service_account_id = google_service_account.app.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.app.email}"  # 自分自身
}
```

これが無いと `Permission 'iam.serviceAccounts.signBlob' denied` になります。

### CORS

ブラウザから署名付き URL へ直接アクセスするため、バケットに CORS 設定が必要です。

```bash
# infra/gcs-cors.json の origin を自分の Cloud Run URL に書き換えてから実行
gcloud storage buckets update gs://PROJECT_ID-media --cors-file=infra/gcs-cors.json
```

Terraform を使う場合は `infra/terraform/storage.tf` の `cors` ブロックが自動設定します
(`app_url` 変数を設定してください)。

### Storage Security Rules

`firebase/storage.rules` は **すべて拒否** にしています。

このアプリはブラウザから Firebase Storage SDK を使わず、
署名付き URL 経由でのみ Cloud Storage にアクセスするためです。
「使わない入口は閉じておく」という多層防御です。

**注意**: Storage Rules は `firebasestorage.googleapis.com` 経由のリクエストにのみ
適用されます。署名付き URL や GCS の JSON API には適用されません。
そちらは **バケットを非公開に保つこと** と **IAM** で守ります。

**このルールは本番へ配布していません。** Firebase Storage のバケットを
作っていないため、適用する対象がそもそも存在しないからです。配布するには
まずバケットを作る必要があり、それは「拒否するための入口を新設する」ことに
なります。入口が無い今の状態の方が強いので、`firebase deploy` の `--only` に
`storage` を含めていません。このファイルはローカルのエミュレータが読むほか、
将来 Firebase Storage SDK を使う方式へ切り替える際の出発点として残しています。

---

## セキュリティ設計

### 三層の防御

同じ判定を 3 か所に書いています。冗長ですが意図的です。

| 層 | 場所 | 何を守るか |
|----|------|-----------|
| **1. Firestore Security Rules** | `firebase/firestore.rules` | Firestore API への**直接アクセス** |
| **2. Server Action / Route Handler** | `src/lib/permissions/`, `src/lib/auth/session.ts` | アプリ経由の操作 |
| **3. UI** | 各コンポーネント | 誤操作の防止 (**防御ではない**) |

UI の出し分けは防御ではありません。
ボタンを隠しても、DevTools からリクエストは送れます。だから 1 と 2 が必要です。

### なぜ Security Rules が必要なのか

このアプリは Firestore の読み書きをすべてサーバー (Admin SDK) 経由で行います。
「ならば Security Rules は不要では?」と思えますが、**必要です。**

Firestore は **インターネットに直接公開された API** です。
ログイン済みのユーザーがブラウザの DevTools で ID トークンを取り出せば、
このアプリを一切通さずに Firestore を叩けます。

```js
// ログイン済みのユーザーがブラウザのコンソールで実行できてしまうこと
await fetch('https://firestore.googleapis.com/v1/projects/.../documents/families/他人のペア/transactions',
  { headers: { Authorization: `Bearer ${idToken}` } });
```

このとき唯一の防御が Security Rules です。

### Security Rules が保証していること

`firebase/firestore.rules` で以下を保証し、`tests/rules/` で **26 件のテスト**で検証しています。

クライアントに許しているのは「自分のペアのデータを読むこと」だけです。
書き込みはすべてサーバー (Admin SDK) 経由にしています。負担額・立替額は担当ルールから計算した値で
なければならず、Rules の中で同じ計算を再現するとずれて精算額が狂うためです。

| 保証 | ルール上の実装 |
|------|--------------|
| 未ログインは一切アクセス不可 | `request.auth != null` をすべての判定の前提にする |
| 所属外のペアのデータは読めない | `exists(families/$(familyId)/members/$(uid))` |
| **familyId を偽装しても別のペアに届かない** | **パス上の familyId** に対してメンバーシップを確認する |
| ペアの一覧を取得できない | `families` の `list` を禁止 |
| **負担額・立替額を直接書き換えられない** | `transactions` への書き込みを全面禁止 |
| **自分で精算済みにできない** | `transactions` / `settlements` への書き込みを全面禁止 |
| 担当ルールを直接書き換えられない | `families` への書き込みを全面禁止 |
| **3 人目を直接追加できない** | `members` への書き込みを全面禁止 (参加はサーバーの transaction で人数を確認) |
| 招待コードは総当たりできない | `inviteCodes` は読み書き全面禁止 |
| familyIds を自分で書き換えられない | `users` への書き込みを全面禁止 |
| 未定義パス (廃止した経費・写真・予定を含む) はすべて拒否 | 最後に `match /{document=**} { allow read, write: if false; }` |

### 実装しているセキュリティ対策

| 対策 | 実装 |
|------|------|
| **Firebase Auth トークン検証** | `verifySessionCookie(cookie, true)` — `checkRevoked=true` で失効済みも弾く |
| **セッションの安全な保管** | `HttpOnly` + `Secure` (本番) + `SameSite=Lax` Cookie。localStorage に置かない |
| **XSS** | React の自動エスケープ。`dangerouslySetInnerHTML` を一切使っていない。CSP 相当のヘッダを `next.config.ts` で付与 |
| **CSRF** | `SameSite=Lax` / Server Actions の Origin 検証 (Next.js 内蔵) / `/api/auth/session`・`/api/entries` で Origin を明示検証 |
| **入力検証** | Zod スキーマをクライアントと **サーバーの両方** で実行 (`src/lib/validation/`) |
| **ファイル MIME 検証** | 保存できるのは WebP / JPEG のみ。**GCS 上の実物のメタデータ**を確認 |
| **ファイルサイズ制限** | 種別ごとに上限。署名前と実物の 2 回チェック |
| **ランダムなファイル名** | `crypto.randomUUID()`。元のファイル名を使わない |
| **familyId の検証** | すべての Server Action で `requireFamilyAccess(familyId)` を通す |
| **記録の状態の検証** | 精算済みの記録は変更・削除できない。transaction の中で読み直して判定 (`assertCanModifyTransaction`) |
| **メンバーの検証** | 払った人・カテゴリの担当がペアのメンバーであることをサーバーで確認 |
| **人数の上限** | 参加処理を transaction で行い、メンバーを数え直して 2 人を超えさせない |
| **IDOR 対策** | すべてのデータ取得を `families/{自分の familyId}/...` スコープで行う。他のペアの ID を渡しても「見つからない」になる |
| **パス・トラバーサル対策** | `..` と `//` を拒否、正規表現で形式を固定 (`isPathOwnedByFamily`) |
| **前方一致の悪用対策** | `families/fam1/` のように末尾スラッシュ付きで比較 (`fam12` が `fam1` にマッチしない) |
| **秘密情報の分離** | Secret Manager。サービスアカウント鍵をリポジトリに置かない (`.gitignore` 済み) |
| **最小権限** | Editor / Owner を付与しない。バケット・シークレット単位で権限を絞る |
| **ログの安全性** | パスワード・トークン・メール・署名付き URL を自動で `[REDACTED]` |
| **クリックジャッキング** | `X-Frame-Options: DENY` |
| **MIME スニッフィング** | `X-Content-Type-Options: nosniff` |
| **検索エンジン対策** | `robots: { index: false }` — ふたり専用のアプリなのでインデックスさせない |

### レート制限 (将来の拡張)

現状はレート制限を実装していません。ふたりでの利用では不要なためです。
必要になった場合は以下の順で検討します。

1. **Cloud Armor** — Cloud Run の前段に置く (要ロードバランサ、月 2,000 円程度)
2. **アプリ内でのカウント** — Firestore に試行回数を記録
3. **Firebase App Check** — 正規のアプリからのリクエストか検証

なお、ログインの総当たりは **Firebase Authentication が標準でレート制限** しています。

### セキュリティ上の注意点 (運用時)

- **招待コードを SNS に貼らない。** 10 桁 (32^10 通り) で推測は困難ですが、
  パートナーが参加する前に漏れると、別の人が先に参加できてしまいます。
  ふたりそろえばコードでは参加できなくなります
- **Cloud Run の URL は公開されています。** URL を知られても
  ログイン画面しか見えませんが、URL 自体を広めないでください
- **Firebase の API キーに HTTP リファラー制限をかける。**
  Google Cloud コンソール →「APIとサービス」→「認証情報」から設定できます
- **バケットに `allUsers` を絶対に付けない。**
  Terraform では `public_access_prevention = "enforced"` で構成レベルで禁止しています
- **サービスアカウント鍵を作らない。** ADC と WIF で完結します

---

## IAM 構成

### サービスアカウントを 2 つに分ける理由

アプリが乗っ取られてもデプロイはできず、CI が漏洩してもふたりのレシートは読めません。
**被害範囲を切り分ける** のが目的です。

### 1. アプリ実行用: `uchi-plus-run@PROJECT_ID.iam.gserviceaccount.com`

Cloud Run のリビジョンがこのサービスアカウントとして動きます。

| ロール | スコープ | なぜ必要か | なぜこれ以上広げないか |
|--------|---------|-----------|---------------------|
| `roles/datastore.user` | プロジェクト | Firestore の読み書き | `datastore.owner` はインデックス操作やインポート/エクスポートもできてしまう |
| `roles/storage.objectAdmin` | **バケットのみ** | レシート画像の作成・読み取り・削除、署名付き URL の生成 | プロジェクト全体に付けると他のバケットも操作できてしまう。`objectViewer` では削除できず、`objectCreator` では読めない |
| `roles/secretmanager.secretAccessor` | **各シークレットのみ** | LINE トークンの取得 | プロジェクト全体に付けると将来追加する全シークレットを読めてしまう |
| `roles/logging.logWriter` | プロジェクト | 構造化ログの出力 | 書き込みのみ。`logging.admin` はログの削除もできてしまう |
| `roles/monitoring.metricWriter` | プロジェクト | カスタムメトリクスの送信 (将来用) | 書き込みのみ |
| `roles/firebaseauth.admin` | プロジェクト | セッション Cookie の発行、ユーザー情報の参照 | これより狭い定義済みロールが存在しない。さらに絞るならカスタムロールを検討 |
| `roles/iam.serviceAccountTokenCreator` | **自分自身** | 署名付き URL の生成 (`signBlob`) | 他のサービスアカウントに対しては付けない |

**付与しないもの**: `roles/editor`, `roles/owner`, `roles/storage.admin`,
`roles/datastore.owner`, `roles/secretmanager.admin`

### 2. デプロイ用: `uchi-plus-deployer@PROJECT_ID.iam.gserviceaccount.com`

GitHub Actions が Workload Identity Federation を通じて借ります。

| ロール | スコープ | なぜ必要か |
|--------|---------|-----------|
| `roles/artifactregistry.writer` | プロジェクト | Docker イメージの push |
| `roles/run.admin` | プロジェクト | Cloud Run サービスの更新 |
| `roles/iam.serviceAccountUser` | **app SA に対して** | Cloud Run を app SA として実行するために必要 |
| `roles/firebaserules.admin` | プロジェクト | Security Rules のデプロイ |
| `roles/datastore.indexAdmin` | プロジェクト | Firestore インデックスのデプロイ |
| `roles/serviceusage.serviceUsageConsumer` | プロジェクト | firebase-tools が配布前に API の有効状態を確認するため |

**このサービスアカウントはふたりのデータを読めません。**
`datastore.user` も `storage.objectViewer` も付けていないためです。

### 3. Workload Identity Pool

| 設定 | 値 | 意味 |
|------|-----|------|
| Issuer | `https://token.actions.githubusercontent.com` | GitHub の OIDC 発行者 |
| **Attribute condition** | `attribute.repository == 'owner/repo'` | **これが無いと世界中の GitHub リポジトリから使われる** |
| Principal | `principalSet://.../attribute.repository/owner/repo` | このリポジトリだけが deployer SA を借りられる |

---

## ローカル開発

### 必要なもの

| ツール | バージョン | 用途 |
|--------|-----------|------|
| Node.js | **22 以上** | アプリの実行 |
| npm | 10 以上 | パッケージ管理 |
| **JDK** | **21 以上** | Firebase Emulator (Java 製) の実行 |
| Docker | 任意 | イメージのビルド検証 |

> **JDK について**
> Firebase CLI v15 以降は JDK 21 以上を要求します。
> macOS なら `brew install openjdk@21` を実行してください。
> `JAVA_HOME` の設定は不要です — `scripts/find-java.sh` が
> Homebrew の場所や `/usr/libexec/java_home` を順に探して自動で設定します
> (keg-only なのでシステムの既定 Java は変わりません)。

### 手順

**1 コマンドで全部立ち上がります。**

```bash
npm install
npm run dev:local
```

`npm run dev:local` がやること:

1. `.env.local` が無ければ `.env.example` から作成
2. JDK 21+ を自動的に探して `JAVA_HOME` を設定
3. Firebase Emulator (Auth / Firestore / Storage) を起動
4. 起動を待って、**初回のみ**シードデータを投入
5. Next.js の開発サーバーを起動

`Ctrl+C` でエミュレータごとまとめて終了します。

```
  ────────────────────────────────────────────────
   UCHI+ ローカル開発環境

   アプリ          http://localhost:3000
   Emulator UI     http://127.0.0.1:4000
  ────────────────────────────────────────────────
```

シードデータを入れ直したいときは:

```bash
npm run dev:local -- --seed     # 起動と同時に入れ直す
npm run seed                    # 起動中に別ターミナルから入れ直す
```

> シードは**何度実行しても同じ状態**になります (シード用のペアのデータを消してから作り直すため)。
> 手で作ったデータは、シード用のペア (`seed-pair-sato`) 以外なら残ります。
> 作り替える前の家族向けのシード (`seed-family-yamada`) が残っていれば、それも消します。

### 個別に起動したい場合

```bash
# ターミナル 1: エミュレータ
npm run emulators

# ターミナル 2: シードデータ
npm run seed

# ターミナル 3: 開発サーバー
npm run dev
```

### シードデータでログインする

| 表示名 | メールアドレス | パスワード | 色 |
|--------|--------------|-----------|----|
| たろう | `taro@example.com` | `password123` | 青 |
| はなこ | `hanako@example.com` | `password123` | コーラル |

カテゴリの担当は、家賃・光熱費・サブスク・保険・交通がたろう、食費・日用品・通信がはなこ、
外食・家具家電・医療・その他が折半です。

シードデータには、固定費 6 件 (家賃・電気代・ガス代・通信・サブスク・年払いの保険)、
先月と今月の支出 14 件 (立替・折半・おごり・レシート付きを含む)、先月分の精算 1 件が入っています。
先月分は精算済み、今月分は未精算です。

### 動作確認チェックリスト

ブラウザで一通り触って確認する手順です。
**シークレットウィンドウでもう 1 人をログインさせる** と、ふたりの画面を見比べられます。

**記録と立替 — たろうでログイン**

- [ ] `http://localhost:3000` を開き、`taro@example.com` / `password123` でログイン
- [ ] ホームに「12月のふたりの支出」(ふたりの負担を 2 色のバーで表示) と「立替の精算」のカードが出る
- [ ] 下のナビの真ん中「記録」から `1980` → 日用品 を選ぶ。カテゴリのボタンには担当者の色の点が付いている
- [ ] 保存する前に「はなこの分をたろうが立て替えます」と出る (日用品の担当ははなこ)
- [ ] 保存するとホームに戻って「記録しました。」と出る。精算の金額が 1,980 円増えている
- [ ] 「負担を変える・レシートを付ける」を開くと、負担の変更とレシートの撮影 / 選択ができる (選ぶとプレビューが出る)
- [ ] 履歴で「立替あり」「未精算」の絞り込みが効く。前の月に切り替えると先月分 (精算済み) が見える
- [ ] 記録を開いて「これはおごりにする」を押すと、立替が消えて精算の金額が減る
- [ ] 精算済みの記録には「編集」ボタンが出ない (精算を取り消せば出る)

**精算**

- [ ] 精算画面に、未精算の立替と「はなこ → たろう ○○円」が出る
- [ ] 「精算した」を押すと未精算が 0 件になり、過去の精算に追加される。はなこにも同じ内容が見える
- [ ] 過去の精算の「取り消す」で、含まれていた立替が未精算に戻る

**固定費**

- [ ] 固定費の一覧に 6 件出て、毎月と年間の合計が出る
- [ ] 引き落とし日を過ぎた固定費 (金額あり) は、ホームを開いた時点で今月分が記録されている
- [ ] 金額が空欄の固定費 (電気代・ガス代) は、引き落とし日を過ぎるとホームに「金額の入力をお願いします」と出る
- [ ] 今日より前の引き落とし日で固定費を追加し「今月分も記録する」をオンにすると、次にホームを開いたときに記録される

**設定**

- [ ] 「カテゴリの担当」で担当を変えられる。変えたあとの記録だけ新しいルールになる (過去の記録は変わらない)
- [ ] ふたりそろっているので、招待コードは出ない

**ペアの作成と参加 (新しいアカウントで)**

- [ ] ログイン画面から新しいアカウントを作り、ペアを作成すると招待コードが出る
- [ ] 別のアカウントでそのコードを入力すると参加できる。3 人目は「このペアはすでにふたりそろっています。」で断られる

**アップロード**

- [ ] Emulator UI (`http://127.0.0.1:4000`) の Storage タブに
      `families/.../receipts/{UUID}.webp` として保存されているのが見える
      (元のファイル名ではなく UUID になっていること、サイズが圧縮されていること)

**PWA (スマホで確認)**

- [ ] 同じ Wi-Fi のスマホから `http://<PCのIP>:3000` を開く
      (起動時に表示される `Network:` の URL)
- [ ] 下部にボトムナビが出て、真ん中の「記録」を片手で押せる
- [ ] PC ブラウザでウィンドウを広げるとサイドバーに切り替わる

> **注意**: スマホからの「ホーム画面に追加」は HTTPS が必要なため、
> ローカルの HTTP では PWA としてインストールできません。
> インストールの確認は Cloud Run へデプロイした後に行ってください。
> (画面のレイアウト自体はローカルでも確認できます)

**Emulator UI で中身を見る**

`http://127.0.0.1:4000` を開くと、

- **Authentication** タブ: 作成されたユーザー
- **Firestore** タブ: `families/{familyId}/transactions/...` のデータ構造
- **Storage** タブ: 保存された画像

が見えます。**記録の画面と、Firestore の `shares` / `advance` / `settleStatus` を見比べる** と、
計算のルールとデータモデルの理解が早いです。

### エミュレータ利用時の違い

Storage エミュレータは署名付き URL に対応していません。そのため、

- アップロード: `/api/dev-upload` (アプリ内のエンドポイント) を経由
- 閲覧: `/api/media` でアプリがバイト列を返す

これらのエンドポイントは **`USE_FIREBASE_EMULATORS=true` のときだけ有効** で、
本番では 404 を返します。

### よく使うコマンド

```bash
npm run dev              # 開発サーバー
npm run build            # 本番ビルド
npm run start            # 本番ビルドを起動
npm run lint             # ESLint
npm run typecheck        # tsc --noEmit
npm test                 # ユニットテスト (エミュレータ不要)
npm run test:rules       # Security Rules テスト (エミュレータを自動起動)
npm run test:integration # データ層の統合テスト (エミュレータを自動起動)
npm run test:all         # 全テスト
npm run emulators        # Firebase Emulator 起動
npm run seed             # シードデータ投入
npm run docker:build     # Docker イメージのビルド
```

---

## セットアップ (GCP プロジェクト作成から)

はじめて GCP を触る方でも進められるよう、順を追って説明します。
所要時間は 30〜60 分程度です。

以下では例として `uchi-plus-prod` というプロジェクト ID を使います。
実際には **全世界で一意** である必要があるので、`uchi-plus-yamada-2026` のように
自分だけの名前を付けてください。

### 事前準備

```bash
# gcloud CLI をインストールする
#   https://cloud.google.com/sdk/docs/install
gcloud --version

# Google アカウントでログインする
gcloud auth login
```

### 1. GCP プロジェクトを作成する

```bash
export PROJECT_ID="uchi-plus-prod"     # 自分の名前に変更してください
export REGION="asia-northeast1"

gcloud projects create "$PROJECT_ID" --name="UCHI+"
gcloud config set project "$PROJECT_ID"
```

コンソールから作る場合: https://console.cloud.google.com/projectcreate

### 2. 課金アカウントを紐付ける

**課金を有効にしないと、ほとんどの API が使えません。**
無料枠の範囲なら請求は発生しませんが、紐付け自体は必要です。

```bash
# 利用可能な課金アカウントを確認する
gcloud billing accounts list

# 紐付ける
gcloud billing projects link "$PROJECT_ID" --billing-account=XXXXXX-XXXXXX-XXXXXX
```

> **予算アラートを必ず設定してください。**
> コンソール →「お支払い」→「予算とアラート」から、
> 月 1,000 円などの予算としきい値 (50% / 90% / 100%) を設定しておくと、
> 想定外の課金にすぐ気付けます。無料で設定できます。

### 3. 必要な API を有効化する

```bash
gcloud services enable \
  run.googleapis.com \
  artifactregistry.googleapis.com \
  firestore.googleapis.com \
  firebase.googleapis.com \
  identitytoolkit.googleapis.com \
  storage.googleapis.com \
  secretmanager.googleapis.com \
  iamcredentials.googleapis.com \
  logging.googleapis.com \
  monitoring.googleapis.com \
  cloudresourcemanager.googleapis.com \
  iam.googleapis.com \
  sts.googleapis.com \
  --project="$PROJECT_ID"
```

> `iamcredentials.googleapis.com` は **署名付き URL の生成に必須** です。
> 忘れるとレシートの表示・アップロードが失敗します。

### 4. Firebase をプロジェクトに追加する

Firebase Authentication を使うために、GCP プロジェクトに Firebase を有効化します。

1. https://console.firebase.google.com/ を開く
2. 「プロジェクトを追加」→「**既存の Google Cloud プロジェクトを選択**」
3. 作成した `uchi-plus-prod` を選ぶ
4. Google Analytics は **不要** (ふたりのアプリなので無効でよい)

次に **Web アプリ** を登録します。

1. プロジェクトの概要 → 「</>」(ウェブ) アイコン
2. アプリのニックネーム: `UCHI+ Web`
3. 「Firebase Hosting も設定する」は **チェックしない** (Cloud Run を使うため)
4. 表示される設定値を控える

```js
const firebaseConfig = {
  apiKey: "AIzaSy...",                          // → FIREBASE_API_KEY
  authDomain: "uchi-plus-prod.firebaseapp.com", // → FIREBASE_AUTH_DOMAIN
  projectId: "uchi-plus-prod",                  // → FIREBASE_PROJECT_ID
  storageBucket: "...",                         // (使わない。GCS_BUCKET を別途指定)
  messagingSenderId: "123456789012",            // → FIREBASE_MESSAGING_SENDER_ID
  appId: "1:123456789012:web:abcdef"            // → FIREBASE_APP_ID
};
```

> **apiKey は秘密情報ではありません。** ブラウザに配られる前提の識別子です。
> アクセス制御は Firebase Authentication と Security Rules が行います。
> ただし「APIとサービス」→「認証情報」から
> **HTTP リファラー制限** をかけておくことを推奨します。

### 5. Authentication を設定する

Firebase コンソール → **Authentication** → 「始める」

**Sign-in method** で以下を有効にします。

| プロバイダ | 設定 |
|-----------|------|
| **メール / パスワード** | 有効にする。さらに「**メールリンク (パスワードなしでログイン)**」も有効にする |
| **Google** | 有効にする。プロジェクトのサポートメールを選択 |

**Settings** → **承認済みドメイン** に、Cloud Run の URL のホスト名を追加します。

```
uchi-plus-xxxxxxxxxx-an.a.run.app
```

> これを忘れると `auth/unauthorized-domain` エラーで Google ログインが失敗します。
> Cloud Run の URL は最初のデプロイ後に決まるので、**手順 13 の後で追加**してください。

### 6. Firestore を作成する

```bash
gcloud firestore databases create \
  --location="$REGION" \
  --type=firestore-native \
  --project="$PROJECT_ID"
```

コンソールから作る場合は Firebase コンソール → Firestore Database →
「データベースの作成」→ **本番環境モード** → ロケーション `asia-northeast1`。

> **ロケーションは後から変更できません。** 慎重に選んでください。
> 「本番環境モード」を選ぶと初期ルールが「全拒否」になります。
> このあと自分のルールをデプロイするので問題ありません。

### 7. Cloud Storage バケットを作成する

```bash
export BUCKET="${PROJECT_ID}-media"

gcloud storage buckets create "gs://${BUCKET}" \
  --location="$REGION" \
  --uniform-bucket-level-access \
  --public-access-prevention \
  --project="$PROJECT_ID"
```

| オプション | 意味 |
|-----------|------|
| `--uniform-bucket-level-access` | オブジェクト単位の ACL を無効化。うっかり公開する事故を防ぐ |
| `--public-access-prevention` | 公開設定を構成レベルで禁止する |

**CORS を設定します** (ブラウザから署名付き URL へ直接アクセスするため)。

```bash
# infra/gcs-cors.json の origin を自分の URL に書き換えてから
gcloud storage buckets update "gs://${BUCKET}" --cors-file=infra/gcs-cors.json
```

### 8. Artifact Registry のリポジトリを作成する

```bash
gcloud artifacts repositories create uchi-plus \
  --repository-format=docker \
  --location="$REGION" \
  --description="UCHI+ のコンテナイメージ" \
  --project="$PROJECT_ID"

# ローカルの Docker から push できるように認証を設定する
gcloud auth configure-docker "${REGION}-docker.pkg.dev"
```

### 9. サービスアカウントを作成する

```bash
# アプリ実行用
gcloud iam service-accounts create uchi-plus-run \
  --display-name="UCHI+ Cloud Run runtime" \
  --project="$PROJECT_ID"

# デプロイ用 (GitHub Actions が借りる)
gcloud iam service-accounts create uchi-plus-deployer \
  --display-name="UCHI+ GitHub Actions deployer" \
  --project="$PROJECT_ID"

export APP_SA="uchi-plus-run@${PROJECT_ID}.iam.gserviceaccount.com"
export DEPLOY_SA="uchi-plus-deployer@${PROJECT_ID}.iam.gserviceaccount.com"
```

### 10. IAM ロールを付与する

```bash
# ---- アプリ実行用 SA ----
for ROLE in \
  roles/datastore.user \
  roles/logging.logWriter \
  roles/monitoring.metricWriter \
  roles/firebaseauth.admin
do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:${APP_SA}" --role="$ROLE" --condition=None
done

# バケット単位で付与する (プロジェクト全体には付けない)
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET}" \
  --member="serviceAccount:${APP_SA}" --role="roles/storage.objectAdmin"

# 署名付き URL の生成に必要 (自分自身に対して付与する)
gcloud iam service-accounts add-iam-policy-binding "$APP_SA" \
  --member="serviceAccount:${APP_SA}" \
  --role="roles/iam.serviceAccountTokenCreator" \
  --project="$PROJECT_ID"

# ---- デプロイ用 SA ----
for ROLE in \
  roles/artifactregistry.writer \
  roles/run.admin \
  roles/firebaserules.admin \
  roles/datastore.indexAdmin \
  roles/serviceusage.serviceUsageConsumer
do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:${DEPLOY_SA}" --role="$ROLE" --condition=None
done

# Cloud Run を app SA として動かすために必要
gcloud iam service-accounts add-iam-policy-binding "$APP_SA" \
  --member="serviceAccount:${DEPLOY_SA}" \
  --role="roles/iam.serviceAccountUser" \
  --project="$PROJECT_ID"
```

> **Editor や Owner は絶対に付けないでください。**
> 権限は「漏洩したときの被害の上限」を決めます。

### 11. Secret Manager にシークレットを登録する

LINE 連携を使わない場合はこの手順を飛ばして構いません
(その場合は `.github/workflows/deploy.yml` の `secrets:` ブロックを削除してください)。

```bash
# 入れ物を作る
gcloud secrets create LINE_CHANNEL_ACCESS_TOKEN \
  --replication-policy="user-managed" --locations="$REGION" --project="$PROJECT_ID"
gcloud secrets create LINE_CHANNEL_SECRET \
  --replication-policy="user-managed" --locations="$REGION" --project="$PROJECT_ID"

# 値を登録する
echo -n "実際のトークン" | \
  gcloud secrets versions add LINE_CHANNEL_ACCESS_TOKEN --data-file=- --project="$PROJECT_ID"

# アプリ SA に、このシークレットだけの読み取り権限を付ける
for SECRET in LINE_CHANNEL_ACCESS_TOKEN LINE_CHANNEL_SECRET; do
  gcloud secrets add-iam-policy-binding "$SECRET" \
    --member="serviceAccount:${APP_SA}" \
    --role="roles/secretmanager.secretAccessor" --project="$PROJECT_ID"
done
```

### 12. Workload Identity Federation の設定

GitHub Actions が **鍵ファイルなしで** GCP を操作できるようにします。

```bash
export GITHUB_REPO="your-name/uchi-plus"   # 自分のリポジトリに変更
export PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')

# 1. Workload Identity Pool を作る
gcloud iam workload-identity-pools create github-pool \
  --location=global --display-name="GitHub Actions" --project="$PROJECT_ID"

# 2. GitHub の OIDC プロバイダを登録する
gcloud iam workload-identity-pools providers create-oidc github-provider \
  --location=global \
  --workload-identity-pool=github-pool \
  --display-name="GitHub OIDC" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="attribute.repository == '${GITHUB_REPO}'" \
  --project="$PROJECT_ID"

# 3. このリポジトリだけが deployer SA を借りられるようにする
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github-pool/attribute.repository/${GITHUB_REPO}" \
  --project="$PROJECT_ID"

# 4. GitHub Secrets に登録する値を表示する
echo "WIF_PROVIDER = projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github-pool/providers/github-provider"
echo "WIF_SERVICE_ACCOUNT = ${DEPLOY_SA}"
```

> **`--attribute-condition` は必須です。**
> これが無いと、**世界中のどの GitHub リポジトリからでも**
> あなたの GCP プロジェクトを操作できてしまいます。
> WIF の設定ミスとして最も多く、最も危険なものです。

**GitHub リポジトリの Settings → Secrets and variables → Actions** に以下を登録します。

| Secret 名 | 値 |
|-----------|-----|
| `WIF_PROVIDER` | 上で表示された `projects/.../providers/github-provider` |
| `WIF_SERVICE_ACCOUNT` | `uchi-plus-deployer@PROJECT_ID.iam.gserviceaccount.com` |
| `RUNTIME_SERVICE_ACCOUNT` | `uchi-plus-run@PROJECT_ID.iam.gserviceaccount.com` |
| `GCP_PROJECT_ID` | `uchi-plus-prod` |
| `GCS_BUCKET` | `uchi-plus-prod-media` |
| `APP_URL` | Cloud Run の URL (手順 13 の後で登録) |
| `FIREBASE_API_KEY` | 手順 4 で控えた値 |
| `FIREBASE_AUTH_DOMAIN` | `uchi-plus-prod.firebaseapp.com` |
| `FIREBASE_APP_ID` | 手順 4 で控えた値 |
| `FIREBASE_MESSAGING_SENDER_ID` | 手順 4 で控えた値 |

### 13. Cloud Run へデプロイする

まずは手元から 1 回デプロイして、動くことを確認します。

```bash
export IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/uchi-plus/uchi-plus:v1"

# ビルドして push する
#
# 重要: --platform linux/amd64 を必ず付ける。
#   Cloud Run は linux/amd64 のイメージしか動かせない。
#   Apple Silicon の Mac でそのまま docker build すると arm64 のイメージが
#   できてしまい、デプロイ時に次のエラーになる:
#     Container manifest type '...oci.image.index.v1+json' must support amd64/linux
#
# --provenance=false を付ける理由:
#   buildx は既定で provenance (来歴) の添付情報を付ける。添付情報があると
#   単一アーキテクチャでも image index 形式になり、Cloud Run が受け付けない
#   ことがある。付けないことで素直な単一マニフェストになる。
#
# --push で直接 push する理由:
#   buildx の結果はローカルの docker images に載らない場合があるため、
#   ビルドと push を 1 コマンドにまとめるのが確実。
docker buildx build \
  --platform linux/amd64 \
  --provenance=false \
  -t "$IMAGE" \
  --push \
  .

# デプロイする
gcloud run deploy uchi-plus \
  --image="$IMAGE" \
  --region="$REGION" \
  --service-account="$APP_SA" \
  --min-instances=0 \
  --max-instances=3 \
  --cpu=1 \
  --memory=512Mi \
  --concurrency=80 \
  --timeout=60s \
  --allow-unauthenticated \
  --set-env-vars="GCP_PROJECT_ID=${PROJECT_ID},FIREBASE_PROJECT_ID=${PROJECT_ID},GCS_BUCKET=${BUCKET},FIREBASE_API_KEY=AIzaSy...,FIREBASE_AUTH_DOMAIN=${PROJECT_ID}.firebaseapp.com,FIREBASE_APP_ID=1:...,FIREBASE_MESSAGING_SENDER_ID=...,NOTIFICATION_DRIVER=console,OCR_DRIVER=dummy,LOG_LEVEL=info" \
  --project="$PROJECT_ID"

# 発行された URL を確認する
gcloud run services describe uchi-plus --region="$REGION" \
  --format='value(status.url)' --project="$PROJECT_ID"
```

**URL が決まったら、以下を忘れずに行ってください。**

1. Cloud Run の環境変数 `APP_URL` にその URL を設定する
   ```bash
   gcloud run services update uchi-plus --region="$REGION" \
     --update-env-vars="APP_URL=https://uchi-plus-xxxx-an.a.run.app"
   ```
2. Firebase コンソール → Authentication → Settings → **承認済みドメイン** にホスト名を追加
3. `infra/gcs-cors.json` の `origin` にその URL を書き、バケットに適用
4. GitHub Secrets の `APP_URL` に登録

### 14. Security Rules とインデックスをデプロイする

```bash
npx firebase deploy \
  --only firestore:rules,firestore:indexes \
  --project "$PROJECT_ID"
```

`storage` を含めていないのは、このプロジェクトに Firebase Storage の
バケットを作っていないためです (後述の「Storage Security Rules」を参照)。

**これを忘れるとアプリが動きません。**
Firestore を「本番環境モード」で作ると初期ルールが全拒否になっているためです。

### 15. 動作確認

1. Cloud Run の URL をスマホで開く
2. 「新規登録」からアカウントを作る
3. 「ふたりをはじめる」でペアを作成する
4. 設定画面で招待コードを確認し、パートナーに共有する
5. パートナーが「招待コードで参加」から参加する (ふたりそろうと招待コードは使えなくなる)
6. 設定 →「カテゴリの担当」で、家賃・食費などの担当を決める

---

## Terraform で構築する (推奨)

手順 3 / 7〜12 は Terraform で自動化できます。

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars
# terraform.tfvars を編集する (project_id, github_repository など)

terraform init
terraform plan     # 何が作られるかを必ず確認する
terraform apply

# GitHub Secrets に登録する値が出力される
terraform output github_secrets_checklist
terraform output workload_identity_provider
```

### Terraform で管理するもの / しないもの

| リソース | 管理 | 理由 |
|---------|------|------|
| API の有効化 | Terraform | |
| Artifact Registry | Terraform | |
| Cloud Storage バケット + CORS + ライフサイクル | Terraform | |
| サービスアカウント + IAM | Terraform | |
| Secret Manager の**入れ物** | Terraform | |
| Secret Manager の**値** | **手動** (`gcloud`) | tfstate に平文で残るため |
| Cloud Run サービス | Terraform (イメージは `ignore_changes`) | イメージは CI が更新するため |
| Workload Identity Federation | Terraform | |
| Cloud Monitoring アラート | Terraform | 通知チャネルはコンソールで紐付け |
| Firestore データベース | Terraform (`prevent_destroy`) | 既に作成済みなら `terraform import` |
| **Firebase プロジェクトの追加** | **手動** | コンソールが確実 |
| **Firebase Authentication のプロバイダ設定** | **手動** | Terraform 対応が不完全 |
| **Security Rules / インデックス** | **手動 / CI** | `firebase deploy` の方が反復開発に向く |

> `terraform.tfstate` には機密情報が含まれます。**Git にコミットしないでください**
> (`.gitignore` 済み)。チームで使うなら `infra/terraform/versions.tf` の
> GCS バックエンド設定を有効にしてください。

---

## デプロイ

### 通常のデプロイ (CI 経由)

```bash
git push origin main
```

`main` への push で `.github/workflows/deploy.yml` が動きます。

### 手動デプロイ

```bash
export PROJECT_ID="uchi-plus-prod"
export REGION="asia-northeast1"
export TAG=$(git rev-parse --short=12 HEAD)
export IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/uchi-plus/uchi-plus:${TAG}"

# Cloud Run は linux/amd64 のみ。Mac (Apple Silicon) からは必ず platform を指定する
docker buildx build --platform linux/amd64 --provenance=false -t "$IMAGE" --push .

gcloud run deploy uchi-plus --image="$IMAGE" --region="$REGION" --project="$PROJECT_ID"
```

### ロールバック

```bash
# リビジョンの一覧を見る
gcloud run revisions list --service=uchi-plus --region="$REGION"

# 特定のリビジョンに 100% 戻す
gcloud run services update-traffic uchi-plus \
  --to-revisions=uchi-plus-00041-xyz=100 --region="$REGION"
```

### 段階的なリリース (カナリアデプロイ)

```bash
# 新しいリビジョンに 10% だけ流す
gcloud run services update-traffic uchi-plus \
  --to-revisions=uchi-plus-00042-abc=10,uchi-plus-00041-xyz=90 --region="$REGION"
```

---

## CI/CD

### なぜ Cloud Build ではなく GitHub Actions か

**GitHub Actions + Workload Identity Federation + Artifact Registry + Cloud Run** を採用しました。

| 観点 | GitHub Actions ★採用 | Cloud Build |
|------|---------------------|-------------|
| コードの所在との近さ | GitHub にコードがあるので自然。PR にチェック結果が出る | Webhook 連携が必要 |
| 無料枠 | パブリックは無制限 / プライベートは月 2,000 分 | 月 120 分 (ビルド数回で尽きる) |
| GCP 認証 | **WIF で鍵なし** | プロジェクト内なので最初から権限がある |
| 学習価値 | **WIF という実務で最重要の認証パターンを学べる** | GCP 完結の手軽さ |
| エコシステム | Actions が豊富 | GCP 連携に特化 |

**決め手**: 無料枠の大きさと、**Workload Identity Federation を学べること**。
「サービスアカウント鍵を CI に置かない」は実務で最も重要なプラクティスの 1 つです。

Cloud Build を選ぶべきケース: GitHub を使わない、VPC 内のリソースにアクセスする、
GCP の中で完結させたい、といった場合です。

### ワークフロー

**`.github/workflows/ci.yml`** — PR と main への push

```
npm ci → lint → typecheck → unit test → JDK 21 → rules test → build
```

**`.github/workflows/deploy.yml`** — main への push (または手動実行)

```
検証 → WIF 認証 → docker build → Artifact Registry へ push
     → Cloud Run へデプロイ → Firestore ルール/インデックスを反映
```

最後のステップが重要です。**アプリだけ更新してルールが古いままだと
権限エラーで動かなくなる** ため、必ずセットでデプロイします。

イメージのタグは **コミット SHA の先頭 12 文字** です。
「今動いているリビジョンがどのコードか」を確実に特定できます。

---

## Logging

### 構造化ログ

`console.log("文字列")` だけだと、Cloud Logging では
すべてが `textPayload` の INFO になり、絞り込みができません。

UCHI+ の `src/lib/logging/logger.ts` は JSON を出力します。

```ts
logger.info('精算しました', {
  userId: params.userId,
  familyId: params.familyId,
  action: 'settlement.create',
  settlementId: settlementRef.id,
  count: settlement.transactionIds.length,
});
```

出力:

```json
{
  "severity": "INFO",
  "message": "精算しました",
  "time": "2026-12-06T05:30:00.000Z",
  "service": "uchi-plus",
  "userId": "kX9dP2mQ...",
  "familyId": "sato-abc123",
  "action": "settlement.create",
  "settlementId": "st-001",
  "count": 12
}
```

Cloud Run はこれを自動的に `jsonPayload` として解釈します。

### 個人情報を出さない

ログは長期間保存され、閲覧できる人も増えます。
ロガーは以下のキーを **自動的に `[REDACTED]`** に置き換えます。

```
password, token, idToken, accessToken, refreshToken, sessionCookie,
authorization, cookie, secret, apiKey, privateKey,
email, photoUrl, signedUrl, receiptStoragePath, storagePath
```

出すのは **識別子** (userId, familyId, action) だけです。
「誰が何をしたか」は追えますが、「何を買ったか」「いくらか」は残りません。

### ログの確認方法

```bash
# エラーだけを見る
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="uchi-plus" AND severity>=ERROR' \
  --limit=50 --project="$PROJECT_ID"

# 特定のペアの操作を追う
gcloud logging read \
  'resource.type="cloud_run_revision" AND jsonPayload.familyId="sato-abc123"' \
  --limit=50 --project="$PROJECT_ID"

# 精算だけを見る
gcloud logging read \
  'resource.type="cloud_run_revision" AND jsonPayload.action="settlement.create"' \
  --limit=50 --project="$PROJECT_ID"

# リアルタイムで追う
gcloud beta logging tail 'resource.type="cloud_run_revision"' --project="$PROJECT_ID"
```

コンソール: https://console.cloud.google.com/logs

### ログの量を抑える

Cloud Logging は **月 50GiB まで無料**、超過分は従量課金です。

- 本番では `LOG_LEVEL=info` (既定)。`debug` にしない
- ヘルスチェックのログは `_Default` シンクの除外フィルタで落とせる
- 保持期間は既定 30 日。長期保存が必要ならバケットの設定を変更する

---

## Monitoring

### 確認できる主要メトリクス

Cloud Run は以下を自動で記録します。
コンソール → Cloud Run → サービス選択 → **指標** タブで見られます。

| メトリクス | メトリクス名 | 見るポイント |
|-----------|------------|------------|
| **リクエスト数** | `run.googleapis.com/request_count` | 急増は攻撃・クロールの兆候。`response_code_class` で 2xx/4xx/5xx に分解できる |
| **レイテンシ** | `run.googleapis.com/request_latencies` | p95 が数秒ならコールドスタートが多い |
| **エラー率** | `request_count` を `response_code_class="5xx"` で絞る | 上昇はアプリの不具合 |
| **インスタンス数** | `run.googleapis.com/container/instance_count` | **課金に直結**。ふたりの利用なら常時 0〜1 |
| **CPU 使用率** | `container/cpu/utilizations` | 高止まりならメモリ/CPU の見直し |
| **メモリ使用率** | `container/memory/utilizations` | 100% に近いと OOM で落ちる |

```bash
# CLI で確認する
gcloud monitoring time-series list \
  --filter='metric.type="run.googleapis.com/container/instance_count" AND resource.labels.service_name="uchi-plus"' \
  --project="$PROJECT_ID"
```

### アラートポリシー

`infra/terraform/monitoring.tf` で 2 つ定義しています。
ふたりのアプリでは「壊れて気付かない」「課金が膨らむ」の 2 つを押さえれば十分です。

**1. 5xx エラー率**

```
条件: 5 分間で 5xx が 5 件以上
対処: Cloud Logging で severity>=ERROR を確認 → 必要ならリビジョンを戻す
```

**2. インスタンス数の異常**

```
条件: インスタンス数が 2 を超える状態が 10 分継続
対処: アクセス元を確認。クロールや不正アクセスの可能性
```

> **通知先の設定が必要です。**
> Terraform では通知チャネル (メールアドレス) を管理していません。
> コンソール → Monitoring → アラート → 通知チャネル でメールを登録し、
> 作成済みのアラートポリシーに紐付けてください。

### 追加を検討してもよいアラート

```
- Firestore の read が 1 日 40,000 を超えた   (無料枠 50,000 に近づいている)
- Cloud Storage の保存量が 4GB を超えた       (無料枠 5GB に近づいている)
- 予算アラート: 月 1,000 円の 50% / 90% / 100%  ← これは必ず設定してください
```

### 外形監視 (Uptime Check)

「そもそもアプリが起動するか」を外から確認したい場合、
Uptime Check を `/api/health` に設定できます。

ただし **min-instances=0 の場合は注意** が必要です。
定期的にアクセスすることでインスタンスが起動し続け、
「使っていない時間は無料」という利点が失われます。
ふたりのアプリでは設定しないことをおすすめします。

---

## コスト

> **料金は変更されます。** 実際の金額は必ず公式の料金ページで確認してください。
> - [Cloud Run](https://cloud.google.com/run/pricing)
> - [Firestore](https://cloud.google.com/firestore/pricing)
> - [Cloud Storage](https://cloud.google.com/storage/pricing)
> - [Firebase Authentication](https://firebase.google.com/pricing)
> - [Secret Manager](https://cloud.google.com/secret-manager/pricing)
> - [Artifact Registry](https://cloud.google.com/artifact-registry/pricing)
> - [Cloud Logging](https://cloud.google.com/stackdriver/pricing)
> - [料金計算ツール](https://cloud.google.com/products/calculator)

### どのサービスで課金が発生しうるか

| サービス | 無料枠 (2026年時点の目安) | 課金ポイント | このアプリで気を付けること |
|---------|------------------------|-------------|---------------------------|
| **Cloud Run** | 月 200万リクエスト / 36万 GB秒 / 18万 vCPU秒 | リクエスト数、CPU 時間、メモリ時間 | **min-instances は必ず 0。** 1 にすると常時課金 (月 1,000 円前後)。**CPU always allocated を有効にしない。** max-instances を小さく (暴走時の歯止め) |
| **Firestore** | 1日 5万 read / 2万 write / 2万 delete / 1GiB 保存 | **読んだドキュメント数**、書き込み数、保存量 | 一覧に `limit` を付ける。件数だけなら `count()`。リアルタイムリスナーを使わない (放置タブが read を積む) |
| **Cloud Storage** | 5GB (US リージョンのみ) / 東京は無料枠なし | 保存量、ネットワーク送信、オペレーション数 | **必ず圧縮してから保存** (5MB→300KB)。サムネイルを分けて一覧の転送量を減らす。バージョニングの古い世代をライフサイクルで削除 |
| **Firebase Authentication** | 月 5万認証 (Identity Platform 版) | 認証回数、SMS (未使用) | ふたりなら確実に無料枠内 |
| **Secret Manager** | 6シークレットバージョン / 月 1万アクセス | 保管数、アクセス数 | 環境変数として注入すればアクセスは起動時のみ。`getSecret()` は 5 分キャッシュ |
| **Artifact Registry** | 0.5GB | 保存量、ネットワーク送信 | **イメージは 1 つ 150〜300MB。放置すると無料枠を超える。** クリーンアップポリシーで自動削除 (直近10世代/30日) |
| **Cloud Logging** | 月 50GiB 取り込み | 取り込み量、保持期間の延長 | `LOG_LEVEL=debug` にしない。ヘルスチェックのログを除外 |
| **Cloud Monitoring** | GCP の標準メトリクスは無料 | カスタムメトリクス、API 呼び出し | 標準メトリクスのみ使用。**Uptime Check は min-instances=0 を無意味にするので使わない** |
| **ネットワーク** | 同一リージョン内は無料 | リージョン間・インターネットへの送信 | **すべて asia-northeast1 に揃える。** 画像は GCS から直接配信し Cloud Run を経由させない |
| **IAM / Workload Identity** | 無料 | — | — |
| **GitHub Actions** | パブリック無制限 / プライベート月 2,000 分 | 実行時間 | 1 回のデプロイで 3〜5 分程度 |

### 想定コスト (ふたり、月間の目安)

| 項目 | 想定 | 概算 |
|------|------|------|
| Cloud Run | 1 日 100 リクエスト × 30 日 = 3,000 リクエスト | **無料枠内** |
| Firestore read | 1 日 500 read × 30 日 = 15,000 read | **無料枠内** (1 日 5万) |
| Firestore write | 月 500 write | **無料枠内** |
| Firestore 保存 | 数十 MB | **無料枠内** (1GiB) |
| Cloud Storage 保存 | レシート 年 1,000 枚 × 200KB ≒ 200MB | **月 数円** (東京は無料枠なし) |
| Cloud Storage 送信 | 月 数百 MB | **月 10 円未満** |
| Artifact Registry | 300MB × 10 世代 = 3GB | **月 30 円程度** |
| Firebase Auth | 月 200 認証 | **無料枠内** |
| Cloud Logging | 月 100MB | **無料枠内** |
| **合計** | | **月 50 円前後** |

**注意**: 東京リージョンの Cloud Storage には Always Free の無料枠がありません
(US の一部リージョンのみ 5GB 無料)。それでも数十円程度です。

### コストが跳ね上がる 5 つのパターン

| パターン | 影響 | 対策 |
|---------|------|------|
| **min-instances を 1 以上にする** | 月 1,000 円前後の固定費 | コールドスタートが気になっても、まず `startup_cpu_boost` で様子を見る |
| **CPU always allocated を有効にする** | 待機中も CPU 課金 | バックグラウンド処理が無いなら不要 |
| **リアルタイムリスナー (`onSnapshot`) を使う** | タブを開いたままにすると read が積み上がる | 本アプリはサーバー読み取りのみで使っていない |
| **圧縮せずに画像を保存する** | 保存量と転送量が 15 倍 | ブラウザ側で必ず圧縮 (実装済み) |
| **古い Docker イメージを消さない** | 無料枠 0.5GB をすぐ超える | クリーンアップポリシー (設定済み) |

### 必ずやること: 予算アラート

コンソール →「お支払い」→「予算とアラート」→「予算を作成」

```
予算額: 1,000 円 / 月
しきい値: 50% / 90% / 100% でメール通知
```

**無料で設定できます。** 想定外の課金に最速で気付ける手段です。

---

## テスト

```bash
npm test                  # ユニットテスト (105 件、エミュレータ不要、約 1 秒)
npm run test:rules        # Security Rules テスト (26 件)
npm run test:integration  # データ層の統合テスト (39 件)
npm run test:emulator     # Security Rules + 統合テスト
npm run test:all          # 全部
```

> **`npm run dev:local` を起動したままだとエミュレータ系のテストは動きません。**
> テストは自分でエミュレータを起動するため、ポートが衝突します。
> `Ctrl+C` で開発サーバーを止めてからテストを実行してください。
> (`npm test` のユニットテストはエミュレータ不要なので、起動中でも実行できます)

### ユニットテスト (`tests/unit/`)

外部サービスに一切アクセスしないので、CI で常に高速に実行できます。

| ファイル | 検証内容 |
|---------|---------|
| `money.test.ts` | **負担額と立替の計算** (担当・折半・おごり・端数・相手が未参加)、精算の差し引き、月の集計、固定費の引き落とし日 (月末の丸め・年払い) と記録済みの判定 |
| `datetime.test.ts` | UTC ↔ JST 変換、日付境界 (UTC 15:00 = JST 翌日 0:00)、月の日数、相対表現 |
| `format.test.ts` | 円表示、全角数字を含む金額パース、バイト数表示 |
| `permissions.test.ts` | 精算済みの記録の変更禁止、おごりにできる条件 |
| `validation.test.ts` | Zod スキーマ (記録・固定費・担当ルール)、パス・トラバーサル拒否 |
| `storage-paths.test.ts` | ペアのスコープの判定、前方一致の悪用防止 (`fam12` ≠ `fam1`) |

### Security Rules テスト (`tests/rules/`)

Firebase Emulator に実際のルールを読み込ませ、
**アプリのコードを通さずに** Firestore を叩いて検証します。

主な検証項目:

- 未ログインユーザーはペアのデータを一切読めない
- メンバーは自分のペア・記録・固定費・精算を読める
- 別のペアのユーザーは、ペア・メンバー・記録・固定費・精算を読めない
- 負担額を書き換えて立替を消すことはできない
- 自分で精算済みにする / 精算の記録を作ることはできない
- 担当ルールを直接書き換えられない
- 3 人目のメンバーを直接追加できない / 自分をメンバーとして書き込んで別のペアに入れない
- 招待コードはクライアントから読めない
- `users.familyIds` を自分で書き換えられない
- 廃止した経費・写真・アルバム・予定のコレクションは読み書きできない

### 統合テスト (`tests/integration/`)

Firestore と Cloud Storage のエミュレータに実際に読み書きし、
Security Rules では表現できない部分を検証します。

**ペアとお金** (`pair-and-money.test.ts`)

- **ペアは 2 人まで** (招待コードがあっても 3 人目は参加できない。二重参加もできない)
- 参加した人に、使われていない色が割り当てられること。ひとりが抜けたあとに入った人にも、空いた色が割り当てられること
- 書き込み時に負担額・立替額・`settleStatus` が確定し、`yearMonth` が JST で決まること
- 担当ルールを変えても過去の記録は変わらないこと
- 精算で未精算の立替がまとめて精算済みになり、取り消すと元に戻ること
- 精算済みの記録は編集・削除・おごりにできないこと
- **固定費の自動記録が二重にならないこと** (何度呼んでも 1 か月 1 件。削除しても作り直さない)
- 金額が毎回変わる固定費は自動で記録せず、金額を入力すると記録済みになること
- 「今月分も記録する」の有無で今月分の扱いが変わること

**レシート画像** (`receipts-storage.test.ts`)

- 保存先パスをサーバーが生成し、毎回異なる UUID になること
- 許可されていない形式・サイズ超過を拒否すること
- **申告と異なる巨大ファイルをアップロードされたら、検証で弾いてオブジェクトを削除すること**
- 別のペアのパスに対する検証・読み取り・削除がすべて拒否されること
- 記録の削除・レシートの差し替えで、古い画像が Cloud Storage に残らないこと

> **注意**: 統合テストは実行のたびにエミュレータの Firestore を空にします。
> シードデータで手動確認している最中に実行すると消えるので、
> 終わったら `npm run seed` で入れ直してください。

---

## トラブルシューティング

### Firebase Auth でログインできない

| 症状 | 原因 | 対処 |
|------|------|------|
| `auth/unauthorized-domain` | Cloud Run のドメインが未登録 | Firebase コンソール → Authentication → Settings → **承認済みドメイン** にホスト名を追加 |
| `auth/operation-not-allowed` | ログイン方法が無効 | Firebase コンソール → Authentication → Sign-in method で有効化 |
| `auth/invalid-api-key` | `FIREBASE_API_KEY` が違う | Cloud Run の環境変数を確認。Firebase コンソールの値と一致させる |
| `auth/api-key-not-valid` | API キーに制限がかかっている | 「APIとサービス」→「認証情報」でリファラー制限を確認 |
| ログインは成功するが画面が戻る | セッション Cookie が発行できていない | ブラウザの DevTools → Network で `/api/auth/session` のレスポンスを確認。`Set-Cookie` が来ているか |
| ローカルでログインできない | エミュレータが起動していない | `npm run emulators` を確認。`.env.local` の `USE_FIREBASE_EMULATORS=true` も確認 |
| Cookie が保存されない (本番) | HTTPS でない | 本番では `Secure` 属性が付くため HTTP では保存されない。Cloud Run は HTTPS なので通常は問題なし |

```bash
# Cloud Run の環境変数を確認する
gcloud run services describe uchi-plus --region=asia-northeast1 \
  --format='value(spec.template.spec.containers[0].env)'
```

### Firestore で Permission Denied

| 症状 | 原因 | 対処 |
|------|------|------|
| デプロイ直後に全画面が失敗 | **Security Rules をデプロイしていない** | `npx firebase deploy --only firestore:rules --project PROJECT_ID` |
| サーバー側で `PERMISSION_DENIED` | サービスアカウントに `datastore.user` が無い | 手順 10 の IAM 付与を確認 |
| `The query requires an index` | 複合インデックスが未作成 | エラーメッセージ内の URL を開くと作成画面に飛べる。または `npx firebase deploy --only firestore:indexes` |
| ローカルで permission denied | エミュレータにルールが読み込まれていない | `firebase.json` の `firestore.rules` のパスを確認 |
| ルールは正しいはずなのに拒否される | `resource` と `request.resource` の取り違え | `resource.data` = 変更前、`request.resource.data` = 変更後 |

```bash
# 現在のルールを確認する
npx firebase firestore:rules get --project PROJECT_ID

# サービスアカウントの権限を確認する
gcloud projects get-iam-policy PROJECT_ID \
  --flatten="bindings[].members" \
  --filter="bindings.members:uchi-plus-run@PROJECT_ID.iam.gserviceaccount.com" \
  --format="table(bindings.role)"
```

### Storage で Permission Denied / 画像が表示されない

| 症状 | 原因 | 対処 |
|------|------|------|
| `Permission 'iam.serviceAccounts.signBlob' denied` | **署名付き URL の生成権限が無い** | サービスアカウント **自身に** `roles/iam.serviceAccountTokenCreator` を付与 (手順 10 参照) |
| `SERVICE_DISABLED: iamcredentials.googleapis.com` | API が無効 | `gcloud services enable iamcredentials.googleapis.com` |
| アップロードで CORS エラー | バケットの CORS が未設定 | `gcloud storage buckets update gs://BUCKET --cors-file=infra/gcs-cors.json` |
| PUT が 403 になる | Content-Type が署名と不一致 | 署名時と PUT 時で同じ `Content-Type` を送る (実装済み。手動で叩く場合は注意) |
| 画像リンクが期限切れ | 署名付き URL の有効期限 (30 分) | ページを再読み込みする。`SIGNED_URL_TTL_SECONDS` で調整可能 |
| ローカルで画像が出ない | Storage エミュレータは署名付き URL 非対応 | `USE_FIREBASE_EMULATORS=true` なら `/api/media` 経由になる。設定を確認 |
| `storage.objects.create` denied | バケットへの IAM が無い | `gcloud storage buckets add-iam-policy-binding` を確認 |

```bash
# バケットの IAM を確認する
gcloud storage buckets get-iam-policy gs://PROJECT_ID-media

# CORS 設定を確認する
gcloud storage buckets describe gs://PROJECT_ID-media --format="value(cors_config)"
```

### Cloud Run が 403 を返す

| 症状 | 原因 | 対処 |
|------|------|------|
| URL を開くと `Forbidden` | 未認証アクセスが許可されていない | `gcloud run services add-iam-policy-binding uchi-plus --member=allUsers --role=roles/run.invoker --region=asia-northeast1` |
| 組織ポリシーで allUsers が禁止されている | `constraints/iam.allowedPolicyMemberDomains` | 組織の管理者に例外設定を依頼する。個人アカウントの場合は通常発生しない |
| デプロイ時に `iam.serviceaccounts.actAs` denied | デプロイ SA に `serviceAccountUser` が無い | 手順 10 の「Cloud Run を app SA として動かすために必要」を実行 |

### デプロイ時に「must support amd64/linux」と言われる

```
ERROR: (gcloud.run.deploy) Cloud Run does not support image '...':
Container manifest type 'application/vnd.oci.image.index.v1+json' must support amd64/linux.
```

Apple Silicon の Mac (arm64) でビルドしたイメージを push すると必ず起きます。
Cloud Run が動かせるのは **linux/amd64** のイメージだけで、Mac の `docker build` は
既定でホストと同じ arm64 のイメージを作るためです。

対処 — platform を明示して作り直します。

```bash
docker buildx build --platform linux/amd64 --provenance=false -t "$IMAGE" --push .
```

エミュレーション (QEMU) で amd64 をビルドするため、Mac ではネイティブより
数倍遅くなります。待ち時間が気になる場合は、ビルド自体を GCP 側で走らせます。

```bash
# Cloud Build 上でビルド + push (実行環境が amd64 なので platform 指定は不要)
gcloud builds submit --tag "$IMAGE" --project "$PROJECT_ID"
```

なお GitHub Actions (`.github/workflows/deploy.yml`) は `ubuntu-latest` = amd64 で
動くため、CI 経由のデプロイではこの問題は起きません。

push 済みイメージのアーキテクチャは次で確認できます。

```bash
docker manifest inspect "$IMAGE" | grep -A2 platform
```

### Cloud Run の起動に失敗する

| 症状 | 原因 | 対処 |
|------|------|------|
| `The user-provided container failed to start and listen on the port` | `HOSTNAME=0.0.0.0` になっていない | Dockerfile の `ENV HOSTNAME=0.0.0.0` を確認。`127.0.0.1` では外から届かない |
| 同上 | `PORT` を見ていない | Cloud Run は `PORT` 環境変数を渡す。Next.js standalone は自動で読む |
| 起動時にクラッシュ | 必須の環境変数が無い | ログに「環境変数 XXX が設定されていません」が出る。Cloud Run の env vars を確認 |
| メモリ不足で落ちる (`OOMKilled`) | 512Mi では足りない | `--memory=1Gi` に上げる。ただし課金も増える |
| 起動が遅くタイムアウト | イメージが大きい | `output: 'standalone'` と `.dockerignore` を確認 |

```bash
# 起動時のログを確認する
gcloud run services logs read uchi-plus --region=asia-northeast1 --limit=100

# ローカルで本番と同じ条件を再現する
# (ここは手元で動かすだけなので、Mac ならネイティブ arch のままで速い方がよい)
docker build -t uchi-plus:test .
docker run --rm -p 8080:8080 -e PORT=8080 --env-file .env.local uchi-plus:test
```

### Secret Manager で Permission Denied

| 症状 | 原因 | 対処 |
|------|------|------|
| `Permission 'secretmanager.versions.access' denied` | SA にアクセス権が無い | `gcloud secrets add-iam-policy-binding SECRET_NAME --member=serviceAccount:APP_SA --role=roles/secretmanager.secretAccessor` |
| デプロイ時に `Secret not found` | シークレットが未作成 | `gcloud secrets create` で作成するか、workflow の `secrets:` ブロックを削除 |
| `Permission denied on secret` (Cloud Run 起動時) | Cloud Run のサービスエージェントにも権限が要る場合がある | Cloud Run が環境変数として注入する場合、実行 SA に権限があれば足りる。まず実行 SA を確認 |

> LINE 連携を使わない場合は、`.github/workflows/deploy.yml` の
> `secrets:` ブロックを丸ごと削除してください。存在しないシークレットを
> 参照するとデプロイが失敗します。

### GitHub Actions の IAM エラー

| 症状 | 原因 | 対処 |
|------|------|------|
| `Unable to acquire impersonated credentials` | WIF の設定ミス | `WIF_PROVIDER` が `projects/番号/locations/global/workloadIdentityPools/.../providers/...` の完全な形式か確認 |
| 同上 | **`attribute_condition` に一致していない** | リポジトリ名が完全一致しているか確認 (大文字小文字も含む) |
| `Error: google-github-actions/auth failed` | `permissions: id-token: write` が無い | ワークフローの `permissions` ブロックを確認。**最頻出の原因** |
| `Permission denied on service account` | `workloadIdentityUser` が付いていない | 手順 12 の 3 を実行 |
| `denied: Permission "artifactregistry.repositories.uploadArtifacts" denied` | デプロイ SA に `artifactregistry.writer` が無い | 手順 10 を確認 |
| `iam.serviceaccounts.actAs` denied | app SA への `serviceAccountUser` が無い | 手順 10 の最後を実行 |

```bash
# WIF プロバイダの完全な名前を取得する
gcloud iam workload-identity-pools providers describe github-provider \
  --location=global --workload-identity-pool=github-pool \
  --format='value(name)' --project=PROJECT_ID

# attribute-condition を確認する
gcloud iam workload-identity-pools providers describe github-provider \
  --location=global --workload-identity-pool=github-pool \
  --format='value(attributeCondition)' --project=PROJECT_ID
```

### 開発時のよくある問題

| 症状 | 対処 |
|------|------|
| `firebase-tools no longer supports Java version before 21` | JDK 21 以上をインストール。`brew install openjdk@21` → `export JAVA_HOME=/opt/homebrew/opt/openjdk@21` |
| エミュレータのポートが使用中 | `lsof -ti:8080 \| xargs kill` などで解放。`firebase.json` でポート変更も可 |
| `Firestore has already been initialized` | ホットリロード時の既知の問題。修正済み (`globalThis` で保持) |
| シードデータが消えた | 統合テストがエミュレータを空にする。`npm run seed` で再投入 |
| レシートがアップロードできない (ローカル) | Storage エミュレータが起動しているか確認 (`--only auth,firestore,storage`) |
| 古いシードのユーザー (`dad@example.com` など) でログインできてしまう | 作り替える前のエミュレータのデータが残っている。`npm run seed` で入れ直すと古いシードも消える。まっさらにするなら `.emulator-data/` を消して `npm run dev:local` |

---

## ディレクトリ構成

```
UCHI+/
├── src/
│   ├── app/                                # Next.js App Router
│   │   ├── layout.tsx                      # ルートレイアウト (env を読まない)
│   │   ├── page.tsx                        # 入口。ログイン状態で振り分け
│   │   ├── globals.css                     # Tailwind + デザイントークン
│   │   ├── manifest.ts                     # PWA マニフェスト
│   │   ├── (auth)/login/                   # ログイン画面
│   │   ├── onboarding/                     # ペアの作成 / 参加
│   │   ├── (app)/                          # ログイン必須のエリア
│   │   │   ├── layout.tsx                  # requireSession() で一括保護
│   │   │   ├── home/                       # ホーム (負担・精算・入力待ち・引き落とし予定)
│   │   │   ├── add/                        # 記録 (すばやい入力)
│   │   │   ├── transactions/               # 履歴 / 記録の詳細・編集
│   │   │   ├── settle/                     # 精算
│   │   │   ├── fixed-costs/                # 固定費
│   │   │   └── settings/                   # 設定・カテゴリの担当
│   │   └── api/
│   │       ├── auth/session/               # セッション Cookie の発行/破棄
│   │       ├── health/                     # ヘルスチェック
│   │       ├── media/                      # 画像配信 (エミュレータ時のみ)
│   │       └── dev-upload/                 # アップロード (エミュレータ時のみ)
│   │
│   ├── components/
│   │   ├── ui/                             # Button / Card / Field / Badge / Avatar / MemberDot
│   │   ├── nav/                            # BottomNav / Sidebar / AppHeader
│   │   ├── providers/                      # RuntimeConfig / Session の Context
│   │   └── pwa/                            # Service Worker の登録
│   │
│   ├── features/                           # 機能単位のコンポーネントと Server Actions
│   │   ├── auth/                           # ログインフォーム / ログアウト
│   │   ├── family/                         # ペアの作成・参加・カテゴリの担当
│   │   ├── transactions/                   # 記録画面 / 一覧の行 / レシート
│   │   ├── money/                          # 負担のバー
│   │   ├── settle/                         # 精算と取り消し
│   │   ├── fixed-costs/                    # 固定費フォーム
│   │   └── uploads/                        # 署名付き URL の発行
│   │
│   └── lib/
│       ├── env.ts                          # 環境変数の集約 (公開設定と秘密の分離)
│       ├── constants.ts                    # アプリ名・タイムゾーン・通貨
│       ├── types.ts                        # ドメイン型
│       ├── firebase/                       # admin.ts / client.ts / converters.ts
│       ├── auth/session.ts                 # セッションとペアへのアクセスの検証
│       ├── data/                           # Firestore アクセス (families/transactions/recurring/settlements)
│       ├── money/                          # ★ 負担額・立替・精算・固定費の計算 (純粋関数)
│       ├── members.ts                      # 表示用のメンバー (あなた / 相手・色)
│       ├── storage/                        # 署名付き URL / パス生成と検証
│       ├── permissions/                    # 記録を変更できるかの判定 (純粋関数)
│       ├── validation/                     # Zod スキーマ / アップロード制限
│       ├── datetime/                       # JST ↔ UTC 変換
│       ├── images/                         # ブラウザ側の圧縮
│       ├── logging/                        # 構造化ロガー
│       ├── notifications/                  # 通知の抽象化 (Console / LINE)
│       ├── ocr/                            # OCR の抽象化 (Dummy / Vision、フェーズ 2 で使う)
│       ├── secrets/                        # Secret Manager
│       ├── errors/                         # AppError と ActionResult
│       └── format/                         # 円表示・バイト数表示
│
├── firebase/
│   ├── firestore.rules                     # ★ Firestore Security Rules
│   ├── firestore.indexes.json              # 複合インデックス
│   └── storage.rules                       # Storage Rules (全拒否)
│
├── infra/
│   ├── terraform/                          # GCP リソースのコード化
│   └── gcs-cors.json                       # バケットの CORS 設定
│
├── tests/
│   ├── unit/                               # ユニットテスト (105 件)
│   ├── rules/                              # Security Rules テスト (26 件)
│   ├── integration/                        # データ層の統合テスト (39 件)
│   └── stubs/                              # server-only のスタブ
│
├── scripts/
│   ├── seed.ts                             # 開発用データの投入
│   ├── generate-icons.mjs                  # PWA アイコンの生成
│   └── seed-assets/                        # シード用のダミーのレシート画像
│
├── docs/
│   ├── couple-money-design.md              # ★ ふたりのお金アプリの設計 (計算のルール・画面・データ)
│   ├── gcp-learning.md                     # ★ GCP 入門 (16 章)
│   └── adr/                                # 設計判断の記録
│
├── public/
│   ├── icons/                              # PWA アイコン
│   ├── sw.js                               # Service Worker
│   └── offline.html                        # 圏外の画面の控えもないときの案内
│
├── .github/workflows/                      # ci.yml / deploy.yml
├── Dockerfile                              # マルチステージビルド
├── firebase.json                           # エミュレータとルールの設定
├── next.config.ts                          # standalone 出力 / セキュリティヘッダ
└── .env.example                            # 環境変数のサンプル
```

### 環境変数の一覧

| 変数 | 必須 | 用途 |
|------|:----:|------|
| `GCP_PROJECT_ID` | ○ | GCP プロジェクト ID。ログの trace 連携にも使う |
| `FIREBASE_PROJECT_ID` | ○ | Firebase プロジェクト ID (通常は上と同じ) |
| `FIREBASE_API_KEY` | ○ | Firebase Web API キー (公開してよい) |
| `FIREBASE_AUTH_DOMAIN` | ○ | `PROJECT_ID.firebaseapp.com` |
| `FIREBASE_APP_ID` | ○ | Firebase Web アプリの App ID |
| `FIREBASE_MESSAGING_SENDER_ID` | | Cloud Messaging の Sender ID |
| `GCS_BUCKET` | ○ | レシート画像を保存するバケット名 |
| `APP_URL` | ○ | アプリの公開 URL (メールリンクのリダイレクト先) |
| `SESSION_COOKIE_MAX_AGE_SECONDS` | | セッションの有効期間 (既定 5 日) |
| `SIGNED_URL_TTL_SECONDS` | | 閲覧用署名付き URL の有効期間 (既定 30 分) |
| `LOG_LEVEL` | | `debug` / `info` / `warn` / `error` (既定 `info`) |
| `NOTIFICATION_DRIVER` | | `noop` / `console` / `line` (既定 `console`) |
| `OCR_DRIVER` | | `dummy` / `vision` (既定 `dummy`) |
| `USE_FIREBASE_EMULATORS` | | `true` でエミュレータに接続 (ローカルのみ) |
| `FIREBASE_AUTH_EMULATOR_HOST` | | エミュレータのホスト |
| `FIRESTORE_EMULATOR_HOST` | | エミュレータのホスト |
| `FIREBASE_STORAGE_EMULATOR_HOST` | | エミュレータのホスト |
| `LINE_CHANNEL_SECRET` | | **Secret Manager から注入** |
| `LINE_CHANNEL_ACCESS_TOKEN` | | **Secret Manager から注入** |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | | 非推奨。ADC が使えない環境の最終手段 |

> **`NEXT_PUBLIC_*` は使っていません。**
> `NEXT_PUBLIC_*` は `next build` 時に JS バンドルへ焼き込まれるため、
> 環境ごとに Docker イメージを作り直す必要が出ます。
> 本アプリはサーバー実行時に環境変数を読み、Server Component 経由で
> ブラウザへ渡すことで、**同じイメージを dev → staging → prod へ昇格** できます。

---

## 設計判断の記録 (ADR)

アプリの設計 (計算のルール・画面・データモデル) は
[docs/couple-money-design.md](./docs/couple-money-design.md) にまとめています。
以下はインフラと技術の選択の記録です。

| # | タイトル |
|---|---------|
| [001](./docs/adr/001-firestore-vs-cloud-sql.md) | なぜ Cloud SQL ではなく Firestore を採用したか |
| [002](./docs/adr/002-cloud-run.md) | なぜ Cloud Run を採用したか |
| [003](./docs/adr/003-storage.md) | なぜ画像を Firestore ではなく Cloud Storage に保存するか (写真のときの記録。いまはレシートに当てはまる) |
| [004](./docs/adr/004-auth.md) | なぜ Firebase Authentication を使用するか |
| [005](./docs/adr/005-security.md) | Security Rules と IAM をどう使い分けるか |
| [006](./docs/adr/006-aggregation.md) | 集計をどう実装するか (経費のときの記録。考え方はいまの記録の集計にも当てはまる) |

---

## 未実装・今後の拡張

### フェーズ 2 (予定)

| 機能 | 内容 | 拡張ポイント |
|------|------|------------|
| **レポート** | 月ごとの推移、カテゴリ別の前月比、年間の固定費 | `summarizeMonth()` を月の範囲で回す。件数が増えたら月別の集計ドキュメントを検討 |
| **お金のカレンダー** | 引き落とし日・給料日・精算日を月のカレンダーに並べる | 固定費の `dueDayKey()` / `upcomingPayments()` をそのまま使える |
| **個人の記録 (`/me`)** | 自分だけが見られる支出。相手からは見えない | `users/{uid}/personal/...` に置き、Rules で本人だけに限定する |
| **レシートの読み取り (OCR)** | 写真から金額と日付を入れる | `ReceiptOcrService` インターフェース実装済み。`OCR_DRIVER=vision` |
| **通知と定期実行** | 「今月の電気代はいくら?」「精算がたまっています」 | Cloud Scheduler → Cloud Run のエンドポイントで固定費の記録と通知。`NOTIFICATION_DRIVER=line` |
| カテゴリの追加・並べ替え | 最初の 12 個以外を作れるようにする | `categoryRules` と同じくペアのドキュメントに持たせる |

### 意図的に実装していないもの

| 項目 | 理由 | 拡張ポイント |
|------|------|------------|
| **3 人以上のグループ** | ふたりに限定することで、精算が 1 本の矢印で済む | 割り勘アプリとして別に設計する |
| **負担比率の目安 (50:50 など)** | 項目担当型では比率は結果であって目標ではない | — |
| **アプリ内の送金** | お金の受け渡しはアプリの外で行い、記録だけを持つ | — |
| **LINE ログイン** | 初期版では不要 | カスタムトークン方式で追加可能 ([ADR 004](./docs/adr/004-auth.md) に手順あり) |
| **Push 通知** | iOS の Web Push は制約が多い | Firebase Cloud Messaging + Service Worker |
| **圏外での履歴の表示** | お金の記録は最新であるべき | 圏外でできるのは新しい記録だけ ([ADR 009](docs/adr/009-offline-entry.md)) |
| **レート制限** | ふたりでは不要 | Cloud Armor / Firebase App Check / Firestore でのカウント |
| **多言語対応** | 日本語のみ | `next-intl` などを導入 |
| **ダークモード** | MVP の範囲外 | CSS 変数を `prefers-color-scheme` で切り替え |

### 将来追加できる機能

- 予算の設定と超過のお知らせ
- 貯金の目標 (旅行・引っ越しなど) の共有
- 月次レポートの PDF / CSV 出力
- 銀行・カードの明細の取り込み

---

## ライセンス

私的利用を想定したプロジェクトです。自由に改変してお使いください。
