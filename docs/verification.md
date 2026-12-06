# 調査・検証記録

実施日: 2026-12-07（Asia/Tokyo）。対象はこのリポジトリの初期構築です。

**追記:** 初回コミット後、同日にGitHub Actionsでのself-hosted Renovate・自動承認構成を追加しました。以下の初期調査は採用元の記録として保持しています。現在の構成・有効化手順は [github-actions-setup.md](github-actions-setup.md)、追加検証は末尾を参照してください。

## 参考リポジトリ

`C:\projects\ts\rpc4next` を読み取り、HEAD `3fe0998982c7b3ca441e79e89daab10f42ff9348` を確認しました。参考・利用側リポジトリは変更していません。

| 調査対象 | 確認内容と採用方針 |
| --- | --- |
| `aqua/aqua.yaml` | 9ツールとregistryを完全固定。`checksum.enabled` / `require_checksum` はtrue、`supported_envs` はall。内容を変更せずルートへ配置 |
| `aqua/aqua-checksums.json` | 53個のSHA-256。全対応環境とregistryのチェックサムをGit管理。そのまま採用し、固定aquaで再生成して一致を確認 |
| `aqua/aqua-policy.yaml` | standard registry `>= 3.0.0` とその全パッケージを許可。内容を変更せず採用 |
| `.github/renovate.json` | `github>watanabe-1/github-actions-common//renovate/default.json#v1` を継承。`rebaseWhen: behind-base-branch` を採用。GitHub CLI拡張用custom managerは対象がないため除外 |
| 共通presetの `renovate/default.json`（`v1`） | aqua公式preset `2.13.0`、`group:allNonMajor`、7日待機、patch/minor自動マージ、major手動、platformAutomerge、5 PR/時。方針をローカル設定へ明示し、公式presetを直接継承 |
| 共通 `actions/setup-toolchain/action.yml`（`v1.2.12`） | aqua-installer `v4.0.4`、aqua `v2.66.1`。aquaセットアップはオプションで既定false。Node/Bunは `aqua/aqua.yaml` を解析して各setup Actionで導入する経路もある。aqua本体の固定値を `.aqua-version` へ集約 |
| `.github/workflows/autofix.yml` と委譲先（`v1.2.12`） | aquaを有効にして `aqua upc -prune` を実行し、autofix.ciでチェックサム等をPRへ反映。チェックサムの経路のみ共通リポジトリへ採用 |
| `.github/workflows/renovate.yml` | GitHub App認証でself-hosted Renovateを毎日・push等で実行。Appのsecretやenvironmentに依存する実行基盤は移植せず、Renovate GitHub Appを前提に説明 |
| `.github/workflows/actions.lock` | setup-toolchainの推移的依存を含めActionをlock。今回は直接使用する全Actionをworkflow内の完全な40桁SHAで固定 |
| その他 | Bunプロジェクトのbuild/test/publish、CLI拡張、actions.lock生成、自動承認・Private同期は含めない |

委譲先は公開GitHubのファイルを実際に取得して調査しました。aqua本体の `v2.66.1` は委譲先の設定に由来します。ローカルPATHには別途WinGet版aqua `2.56.7` がありましたが、最終インストール検証には採用バージョンを専用キャッシュへ導入して使用しました。

## 作成ファイル

- `aqua.yaml` / `aqua-checksums.json` / `aqua-policy.yaml`: 共通ツール設定。参考から内容を維持して配置。
- `.aqua-version`: aqua本体の固定値。Renovate custom regex managerで更新。
- `scripts/install-aqua.sh`: 固定コミットの公式installerに `.aqua-version` を渡す。
- `scripts/install-aqua.ps1`: Windowsの固定リリースを公開SHA-256と照合して配置。
- `.github/renovate.json`: Public側の更新対象と更新方針。
- `.github/workflows/toolchain.yml`: チェックサムの整合性・PR修正、3 OSのインストール、workflow静的検査。
- `.gitignore` / `.gitattributes`: 検証キャッシュの除外、シェル等の改行指定。
- `README.md`: セットアップ、Submodule、Public側・利用側Renovate、公開後の設定。
- `docs/verification.md`: 本記録。

実行用依存をpackage.json等へ追加していません。検証用に取得したRenovate・Ajvとツール本体、一時Gitリポジトリは、Git管理対象外の `.cache/` にあります。

## 検証結果

| 検証 | 結果 |
| --- | --- |
| aqua設定とポリシーの構文・仕様 | YAMLの重複キー検査、およびaqua `v2.66.1` に同梱された公式JSON SchemaをAjv 8で検証して成功 |
| チェックサムJSON | 53件のIDの一意性、SHA-256の形式、aquaでの読み込み成功 |
| 初期設定の維持 | 3つのaquaファイルすべて、参考ファイルとSHA-256一致 |
| チェックサム再生成 | `aqua update-checksum -c aqua.yaml --prune` 成功。再生成後も参考と完全一致 |
| PowerShellセットアップ | `.cache/aqua` に固定aqua `2.66.1` を取得・SHA-256検証・起動成功 |
| Bashセットアップ | Git Bashで `bash -n scripts/install-aqua.sh` と実インストール成功。公式installerによるSLSA検証も成功し、aqua `2.66.1` を確認 |
| ツールのインストール | Windows amd64で `aqua install -c aqua.yaml` 成功。attestation等の検証を無効化せず実行 |
| ツールのバージョン | 下表の9ツールすべて、`aqua exec -c aqua.yaml -- <tool> --version` で固定値と一致 |
| Renovate設定 | 公式 `renovate-config-validator` `44.264.1` で `--strict --no-global .github/renovate.json` 成功 |
| Renovate preset解決 | 公式 `resolveConfigPresets` で外部presetを取得・展開し、展開した設定もstrict検証成功 |
| 更新対象の抽出 | Renovate公式custom regex managerで、9ツール・registry・`.aqua-version` をすべて抽出。Bun/Codex用のprefix処理も確認 |
| README内の利用側Renovate例 | JSONを抽出し、公式validatorの `--strict --no-global` で成功 |
| Git Submodule | 一時source/consumerを作成。`submodule add -b main`、gitlinkの160000モード、`clone --recurse-submodules`、`submodule update --init --recursive` の成功を確認 |
| Submodule経由のツール利用 | 一時cloneのルートで `aqua policy allow toolchain/aqua-policy.yaml`、`aqua install -c toolchain/aqua.yaml`、`aqua exec -c toolchain/aqua.yaml -- node --version` 成功 |
| AQUA_GLOBAL_CONFIG | 一時cloneで絶対パスを指定し、aqua proxy経由の `bun --version` が `1.4.5` を返すことを確認 |
| Submodule依存の抽出 | 一時リポジトリのURLをHTTPS形式の例に変更し、Renovate公式git-submodules managerが `toolchain`・追跡先main・40桁の参照コミットを抽出することを確認。外部への問い合わせ・PR作成なし |
| GitHub Actionsの構文と静的検査 | actionlint `1.7.12`、ghalint `1.6.0`、zizmor `1.33.1 --offline` が成功。全usesをコミットSHA固定 |

| コマンド | 確認したバージョン |
| --- | --- |
| `node --version` | `v26.13.1` |
| `bun --version` | `1.4.5` |
| `gh --version` | `2.106.0` |
| `codex --version` | `0.172.0` |
| `actionlint --version` | `1.7.12` |
| `reviewdog --version` | `0.21.3` |
| `ghalint --version` | `1.6.0` |
| `zizmor --version` | `1.33.1` |
| `pinact --version` | `5.0.2` |

## 検証範囲の制限・公開後の作業

- WindowsのRenovateではnative RE2が利用できず、公式validatorがJavaScript RegExpへフォールバックする警告を出しました。設定検証は成功していますが、native RE2による実行は未検証です。独自正規表現は後方参照・lookaroundを使っていません。
- zizmorはoffline実行のため、オンラインのAction監査等は未検証です。公開後のCIは通常モードで実行します。
- Linux/macOS、Windows ARM64での実インストールはローカルでは未検証です。CIにはubuntu-latest / macos-latest / windows-latestのジョブを用意しましたが、GitHub上では未実行です。
- BashセットアップはWindows Git Bash上で検証しました。Linux/macOSでのセットアップスクリプト実行は未検証です。
- GitHub上のRenovate onboarding、更新PR作成、autofix.ciによる修正コミット、必須チェック後の自動マージ、利用側のSubmodule更新PRは未検証です。Renovateのリリース検索・更新PR作成までをdry-runしたものではありません。
- 現リポジトリにはremoteが設定されていません。実際のPublic URLでのSubmodule追加は公開・初回push後に確認してください。
- Public側でRenovate App・autofix.ci App、Actions、必須チェック、Allow auto-merge、必要なレビュー条件を設定してください。利用側でもRenovate App等の実行環境が必要です。
- 利用側には変更していません。READMEの設定例を利用側で適用する必要があります。Public側のmajor/minor区分は利用側のコミット更新には伝わらないため、利用側の例では自動マージを無効にしています。
- `scripts/install-aqua.sh` の公式installer SHAは意図的に固定しています。CIのaqua-installer Actionを更新したときは、このSHAの更新要否も確認してください。
- 外部へのpush、GitHub上の設定変更、Privateへの認証情報の取得は行っていません。

## GitHub Actionsによる更新・承認構成の追加検証（2026-12-07）

- 参考元のself-hosted実行と自動承認を調査し、`renovate.yml`、`renovate-auto-approve.yml`、実行基盤用 `renovate-global.json` を追加しました。更新対象は実行中のPublicリポジトリだけです。
- Botの同一性、全Toolchain CI成功と最新コミットの一致、3つのaquaファイルだけの変更、同一major内のバージョン変更だけを自動承認します。Actions・Renovateコンテナ・公式presetは手動レビューへ分離しました。
- Appトークンの権限と発行先を縮小し、管理設定はread-only、PR承認には別主体のGitHub Actionsトークンを使用します。default-branchの信頼した承認コードだけを実行します。
- `.github/branch-protection.json` に5つの必須チェック・GitHub Actions発行元・承認条件・管理者への適用などの具体的な設定を用意しました。実行前検査が設定不足時にRenovate起動を拒否します。Rulesetのみの構成は未対応です。
- 全ActionをコミットSHAで固定しました。Renovateコンテナ `44.264.1` のdigestはGHCRの公開manifestから実取得しました。
- Renovate公式validator `44.264.1` でリポジトリ設定を `--strict --no-global`、self-hosted設定を `--strict` で検証しました。WindowsでのRE2フォールバックの制限は初期検証と同じです。
- セキュリティテスト8件はNode標準test runnerですべて成功し、Bot偽装、fork、古いCI、major・ダウングレード、設定や取得元変更、workflow・script変更、検査中のhead/base変更などの拒否を確認しました。追加依存はありません。
- Renovate公式処理でpreset展開・コンテナdigestの抽出も確認しました。packageRulesの適用結果を確認し、ツールminor/aqua patchは自動マージ有効、major・Action minor・コンテナminor・preset minorは自動マージ無効となることを検証しました。
- actionlint `1.7.12`、ghalint `1.6.0`、zizmor `1.33.1 --offline` を実行しました。`workflow_run` の危険性警告のみ、信頼したコードだけの実行と変更検査を理由に行単位で例外を付けています。
- 自動更新・承認は `RENOVATE_ENABLED=true` が設定されるまで無効です。GitHubのApp資格情報・Environment・保護設定は未適用です。実際のPR作成・承認・マージはGitHubでの有効化後に検証が必要です。

## Publicリポジトリの作成とGitHub上での初回検証（2026-12-07）

- ユーザーの承認を受けて [watanabe-1/shared-toolchain](https://github.com/watanabe-1/shared-toolchain) をPublicとして新規作成し、originを設定してmainへ署名済みコミットをpushしました。
- [初回Toolchain CI](https://github.com/watanabe-1/shared-toolchain/actions/runs/47674605731) は全5ジョブ成功です。チェックサム整合性、Linux/macOS/Windowsでの9ツールのインストールとバージョン表示、Automation safetyのテスト、Linux上のactionlint/ghalint/zizmor通常モードを確認しました。これにより初期記録にあるLinux/macOSとzizmorオンライン検査の未検証範囲は解消しました。
- リポジトリのAllow auto-merge、squash merge、マージ済みブランチの削除、Actionsの既定read-only権限とPR承認許可を設定しました。
- Environment `renovate` を作成し、deployment branch policyをmainだけに限定しました。`RENOVATE_ENABLED=false` と参考元の `RENOVATE_BOT_LOGIN` を設定しました。
- 実際のPublic URLで一時リポジトリからSubmodule追加、再帰clone、gitlinkの固定、`aqua install -c toolchain/aqua.yaml`、固定Node.jsの実行に成功しました。公開前のローカルURLだけでの検証制限は解消しました。
- ブランチ保護APIの `required_status_checks` は `checks` と `contexts` の同時指定を拒否するため、発行元を固定できる `checks` だけを送る形式へ修正し、テストにも追加しました。
- 個人所有リポジトリ向けに、Organization専用の `bypass_pull_request_allowances` は送らず、bypass未設定のまま保護を適用する形式にしました。
- 現在のGitHub CLIのOAuth認証では、GitHub Appのインストール一覧を管理するAPIは403となります。保存済みSecretsの値も取得できないため、App接続とEnvironment secretsの登録はユーザーにGitHub画面での操作を依頼しています。秘密鍵はチャットやリポジトリに要求していません。
- App接続前のため、自動更新の有効化、Appトークン発行、実際の更新PR・チェックサム修正コミット・自動承認・マージは引き続き未検証です。

## 所有者限定ルールとApp接続の確認（2026-12-07）

- Environment secrets登録後の [Renovate実行](https://github.com/watanabe-1/shared-toolchain/actions/runs/47675900307) で、Appトークン発行・Bot名照合・main保護の検査・依存抽出が成功しました。Renovateによる更新ブランチのAPIコミットはGitHub上で署名有効です。
- 初回Renovateは更新ブランチ作成後に `repository-changed` として終了し、PR作成まで到達していません。設定PR取り込み後に再実行して確認します。ルール移行中は `RENOVATE_ENABLED=false` としています。
- 共同編集者は所有者だけ、保留招待とDeploy keyは0件でした。本人（User ID固定）と承認済み2 Appに全ブランチの書き込みを限定し、タグは本人だけに限定するRulesetを実際に有効化しました。
- mainの承認要件を独立したRulesetへ移し、本人だけにPR経由のレビュー例外を付与しました。classic側でPR・全5 CI・最新ブランチ・管理者への適用・force pushと削除の禁止を引き続き強制します。本人のPRでもCIを省略できません。
- 10件の安全性テストに、レビューRulesetを外した場合の起動拒否、本人のレビュー例外でCIが省略されないこと、ブランチ・タグの許可主体の検査を含めました。
- ユーザーの追加承認を受け、非公開の脆弱性報告を有効化しました。secret scanningとpush protectionは有効のまま維持し、外部forkのActions実行は全外部コントリビューターについて所有者承認を要求する設定へ強化しました。
- 設定PRの実行で、autofix.ci Actionにはworkflow名 `autofix.ci` が必要なことを確認しました。チェックサム修正を専用workflowへ分離し、Toolchainはコミット済みチェックサムの整合性検査に専念するよう修正しました。
- [設定PR #1](https://github.com/watanabe-1/shared-toolchain/pull/1) は全5必須CIとautofix workflow成功後、所有者のPR限定レビュー例外でsquash mergeしました。マージ後のコミットもGitHubで署名有効です。
- 新しいレビューRuleset下でもAppの実行前検査が成功しました。Renovateが内部ステータスを投稿する処理を使うため、Commit statusesはread-onlyからwriteへ戻しました。必須CIの発行元固定は維持し、ChecksとAdministrationはread-onlyのままです。self-hosted処理がエラーを成功扱いしないよう、`exitCodeForErrors` も有効にしました。

## Actions等のpatch/minor自動化（2026-12-07）

- ユーザーの指定により、参考元と同じpatch/minor自動化をActions・Renovate実行コンテナ・公式aqua presetにも適用しました。Renovateの更新ポリシーと自動承認スクリプトの両方を変更しています。
- 自動承認はバージョン置換だけに限定し、Action SHAは元と更新先の公式タグのコミット、コンテナdigestは元と更新先のGHCR manifestで検証します。設定・権限・取得元・実行コマンドの変更、major、ダウングレード、digestだけの変更は拒否します。
- 14件の安全性テストで、Action/preset/コンテナのpatch/minor受け入れ、不正なSHA/digest・取得元差し替え・権限変更の拒否、承認コミットの固定を確認しました。
- [設定PR #6](https://github.com/watanabe-1/shared-toolchain/pull/6) を全必須CI成功後に反映し、PR #3でRenovateによる最新化・ラベル付与・Bot自身のauto-merge予約・GitHub Actionsの最新コミットへの承認まで実地確認しました。
- CI・承認・リリース待機条件を満たしても書き込み主体Rulesetにより非同期auto-mergeが止まったため、そのRuleset内の既存Renovate Appだけを `always` から `exempt` に変更しました。許可主体、独立レビュー、classic CI保護は維持しています。[GitHub公式APIのbypass_mode仕様](https://docs.github.com/en/rest/repos/rules#create-a-repository-ruleset) を使用します。
