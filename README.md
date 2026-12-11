# shared-toolchain

Publicリポジトリ: https://github.com/watanabe-1/shared-toolchain

複数のPrivate/Publicリポジトリで、開発ツールとバージョンをGit Submodule経由で共有します。ツールの定義・registry・チェックサム・aqua本体のバージョンを、このPublicリポジトリで管理します。利用側への同期処理やPrivateリポジトリ用の認証情報は不要です。

## 構成と初期バージョン

```text
shared-toolchain/             # 利用側では toolchain/ に配置
├── .aqua-version             # aqua本体の唯一のバージョン定義
├── aqua.yaml                 # registry・パッケージ・チェックサム設定
├── aqua-checksums.json        # 全対応環境のチェックサム
├── aqua-policy.yaml          # standard registryを許可するポリシー
├── scripts/install-aqua.*    # 固定バージョンのセットアップ
└── .github/                 # Public側でのみ動く更新・検証設定
```

初期設定は `rpc4next` の設定から採用しました。**現在のバージョンの正本は `.aqua-version` と `aqua.yaml`** です。以下は初期導入時の一覧で、自動更新後のバージョンは正本を参照してください。

| 対象 | 初期固定バージョン |
| --- | --- |
| aqua本体 | `v2.66.1` |
| aqua-registry | `v4.596.0` |
| Node.js (`nodejs/node`) | `v26.13.1` |
| Bun (`oven-sh/bun`) | `bun-v1.4.5` |
| GitHub CLI (`cli/cli`) | `v2.106.0` |
| Codex CLI (`openai/codex`) | `rust-v0.172.0` |
| actionlint (`rhysd/actionlint`) | `v1.7.12` |
| reviewdog (`reviewdog/reviewdog`) | `v0.21.3` |
| ghalint (`suzuki-shunsuke/ghalint`) | `v1.6.0` |
| zizmor (`zizmorcore/zizmor`) | `v1.33.1` |
| pinact (`suzuki-shunsuke/pinact`) | `v5.0.2` |

ツールの追加は `aqua.yaml` の `packages` に `owner/repo@固定バージョン` を追加し、チェックサムも同じPRで更新します。公式Renovate presetがBunの `bun-`、Codexの `rust-` を含むバージョンを処理します。独自のタグ形式のツールを追加する場合は、presetの対応も確認してください。

## Git Submoduleとして利用する

利用側のルートで実行します。公開済みのこのリポジトリを `toolchain/` に取り込みます。

```sh
git submodule add -b main https://github.com/watanabe-1/shared-toolchain.git toolchain
git add .gitmodules toolchain
git commit -m "chore: add shared toolchain submodule"
```

`main` 以外を既定ブランチにする場合は、上の `-b main` とPublic側workflowのpush対象を変更します。`.gitmodules` の `branch = main` は更新の追跡先です。実際の利用バージョンは親リポジトリのgitlinkに記録したコミットで固定されます。

```text
consumer-project/
├── .gitmodules
├── toolchain/
│   ├── .aqua-version
│   ├── aqua.yaml
│   └── aqua-checksums.json
└── src/
```

新規クローン、または既存クローンでの取得:

```sh
git clone --recurse-submodules https://github.com/OWNER/consumer-project.git
# 既存クローンのルートでは次を実行
git submodule update --init --recursive
```

親リポジトリのブランチ切替やSubmodule更新PRの取り込み後にも `git submodule update --init --recursive` を実行します。通常の再現には `--remote` を付けません。

## aquaのセットアップ

以下は利用側リポジトリのルートで実行します。共通リポジトリ単独で使う場合は、`toolchain/` を省略してください。

Linux / macOS / WindowsのGit Bash（bash・curlが必要）:

```sh
bash toolchain/scripts/install-aqua.sh
export PATH="${AQUA_ROOT_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/aquaproj-aqua}/bin:$PATH"
# WindowsのGit Bashでは上のexportの代わりに:
# export PATH="${AQUA_ROOT_DIR:-$HOME/AppData/Local/aquaproj-aqua}/bin:$PATH"
aqua --version
```

スクリプトはコミットSHAで固定した公式aqua-installerを使い、`.aqua-version` のaquaをインストールします。公式installer側の固定SHAは初期CI Actionと同じ `v4.0.4` です。installer更新時はスクリプト内のSHAも明示的に見直してください。

WindowsのPowerShell（64bit Windows / PowerShell 5.1以上）:

```powershell
& ./toolchain/scripts/install-aqua.ps1
$aquaRoot = if ($env:AQUA_ROOT_DIR) { $env:AQUA_ROOT_DIR } else { Join-Path $env:LOCALAPPDATA 'aquaproj-aqua' }
$env:PATH = "$(Join-Path $aquaRoot 'bin');$env:PATH"
aqua --version
```

PowerShell版は固定リリースのZIPを取得し、同リリースの公開SHA-256と照合してから配置します。これらのPATH設定は現在のシェルに対して有効です。継続利用する場合はシェル設定にも追加してください。既存aquaより先にPATHに配置し、`aqua --version` が `.aqua-version` と一致することを確認します。Submodule更新でaqua本体のバージョンが変わった場合は再セットアップします。aqua自身が `.aqua-version` を自動認識して切り替える機能には依存していません。

任意で `AQUA_ROOT_DIR` に専用インストール先を指定できます。ツール本体もその配下に入ります。設定ファイルとSubmodule内にはツール本体を配置しません。

## ツールのインストールと実行

取得したコミットとポリシーの内容を確認し、初回およびポリシー変更後に承認します。

```sh
aqua policy allow toolchain/aqua-policy.yaml
aqua install -c toolchain/aqua.yaml
aqua exec -c toolchain/aqua.yaml -- node --version
aqua exec -c toolchain/aqua.yaml -- bun --version
aqua exec -c toolchain/aqua.yaml -- gh --version
```

`-c` はインストール対象の指定です。利用側ルートや `src/` から `node` などを直接実行しても、兄弟ディレクトリの `toolchain/aqua.yaml` は自動探索されません。明示的な `aqua exec -c ... -- ...` を使うか、次の環境変数を設定します。

```sh
export AQUA_GLOBAL_CONFIG="$PWD/toolchain/aqua.yaml"
node --version
bun --version
```

```powershell
$env:AQUA_GLOBAL_CONFIG = (Resolve-Path ./toolchain/aqua.yaml).Path
node --version
bun --version
```

ツールを直接起動するときも、aquaのbinディレクトリをPATHの先頭に置いてください。利用側に同名ツールのaqua定義がある場合は、ローカル設定が優先されることがあるため、確実な指定には `aqua exec -c` を使います。

チェックサムは設定ファイルと同じ場所の `toolchain/aqua-checksums.json` から読み込まれます。`require_checksum: true` のため、チェックサム不足時はインストールが失敗します。`supported_envs: [all]` は各パッケージが対応する環境のチェックサムを収集する指定で、全ツールが全OS・CPUに対応するという意味ではありません。

## Public側のRenovateとチェックサム更新

`.github/renovate.json` は、参考リポジトリの更新方針を基に、公式 `aquaproj/aqua-renovate-config` をバージョン固定で直接継承しています。Public側では `.github/workflows/renovate.yml` がGitHub App認証でself-hosted Renovateを毎日02:00 UTC（11:00 JST）、mainの対象ファイル更新時、手動実行時に起動し、更新PRを作成します。プロジェクト固有のGitHub CLI拡張更新・Bun依存関係・公開処理は含めません。

| 更新 | 方針 |
| --- | --- |
| ツール・registry・aqua本体・Actions・Renovate実行コンテナ・公式presetのpatch / minor | リリース後7日待機し、非major更新をグループ化。全CI成功後に対象コミットへ自動承認し、GitHubの保護条件を満たして自動マージ |
| major | リリース後7日待機し、個別PRで人がレビュー・マージ |
| バージョンが変わらないSHA / digest更新、pin追加 | 人がレビュー・マージ |

ベースブランチより遅れたPRをrebaseし、PR作成は最大5件/時です。実行基盤の更新はツール更新と別のグループに分けます。全ActionをコミットSHA、Renovate実行コンテナを完全バージョンとSHA-256 digestで固定しています。self-hosted設定は `.github/renovate-global.json` に分離し、対象を実行中のリポジトリ1つに限定します。GitHub APIによる署名付きコミットを有効にしています。

チェックサムはRenovate presetだけでは更新されません。PRの専用 `autofix.ci` workflowが固定aquaで `aqua update-checksum -c aqua.yaml --prune` を実行し、差分をautofix.ci Appが同じPRへコミットします。`Toolchain` workflowはコミット済みチェックサムの整合性を検査し、修正コミットで再実行されます。Public側のCIでのみ動作し、利用側へのpushはありません。

手動更新時も、共通リポジトリのルートで以下を実行し、バージョンとチェックサムを同じコミットに含めます。

```sh
aqua update-checksum -c aqua.yaml --prune
aqua install -c aqua.yaml
git diff -- aqua.yaml aqua-checksums.json
```

チェックサムを手書きしたり、検証を無効化したりしないでください。registry更新だけでもチェックサム再生成が必要です。aquaポリシーはstandard registry `>= 3.0.0` とその全パッケージを許可する、参考と同じ信頼範囲です。チェックサムとバージョンの差分をレビューしてください。

Dependency Dashboard は更新状況を表示するためのIssueです。`dependencyDashboardApproval: false` のため、通常の更新にチェック操作は不要です。7日間のリリース待機後、定期実行が更新PRを作成・更新します。チェックサムを更新する `autofix.ci` のコミット作者だけを `gitIgnoredAuthors` に登録し、自動修正が「手動編集」と判定されてRenovateのrebase・更新が停止することを防ぎます。人による追加コミットは引き続き手動編集として扱います。

Windows CIでは、`unzip` を含まないrunnerにも対応する `aqua-installer` を使用します。必須CIの失敗・キャンセル時はマージを停止します。原因を修正するか該当CIを再実行して、全必須CIが成功すると自動承認へ進みます。

macOSの必須チェック `Install (macos-latest)` は、ARM runnerの割り当て不足によるキャンセルを避けるため、`macos-26-intel` 上で実行します。チェック名はブランチ保護との互換性のため維持しています。macOSでのインストール実行検証はIntel版が対象です。

### 自動承認と権限の境界

`renovate-auto-approve.yml` は `Toolchain` の成功後に、既定ブランチ上の承認スクリプトを実行します。PR内のスクリプト・artifactは読み込みません。設定したBotの同一リポジトリPR、`renovate/` ブランチ、`renovate-automerge` ラベル、最新headとCIの一致を確認します。aqua設定に加え、workflow内の既存ActionとRenovate実行コンテナ、`.github/renovate.json` の公式aqua presetのpatch/minor更新を許可します。ActionのSHAは公式タグのコミット、コンテナのdigestはGHCR上のバージョンと照合します。パッケージ追加・削除・取得元変更・権限や実行コマンドの変更・major更新・ダウングレード・digestだけの変更は自動承認しません。承認をCI成功コミットに紐付け、承認直前にもPRを再確認します。

AppトークンはこのPublicリポジトリだけに発行し、管理設定は読み取りのみです。PR承認は別の主体である `github-actions[bot]` が行います。Renovate App自身にブランチ保護のbypassを付けません。保護設定が不足している場合は、実行前検査が失敗してRenovateを起動しません。

書き込み主体を限定するRulesetとGitHubの非同期auto-mergeが干渉する場合にも対応するため、自動承認成功後は別ジョブが既存のRenovate AppでマージAPIを実行します。承認したSHA・Bot・PR・全必須CI・コミットステータスを再確認し、SHAを固定してsquash mergeします。管理者による強制マージは使わず、GitHubが既存のレビュー・CI・最新化条件を引き続き検査します。

### 公開後に必要な設定

セットアップ手順と変更する権限の詳細は [docs/github-actions-setup.md](docs/github-actions-setup.md) に記載しています。

1. Publicリポジトリを作成または選定し、mainへ初回pushします。`RENOVATE_ENABLED` 未設定では更新・自動承認は起動しません。まず `Toolchain` のCI成功を確認します。
2. 自分で管理するRenovate用GitHub AppをこのPublicリポジトリへインストールし、Environment `renovate` にAppのClient IDと秘密鍵を登録します。GitHubホスト版Renovate AppはPublic側で併用しません。[autofix.ci App](https://autofix.ci) も有効にします。
3. [レビューRuleset](.github/review-ruleset.json) を先に有効にしてから、mainのclassic branch protectionを [.github/branch-protection.json](.github/branch-protection.json) に沿って設定します。[アクセス制御](docs/access-control.md) のブランチ・タグの書き込み制限も適用します。5つのCIをGitHub Actions発行元に限定して必須化し、最新ブランチ・管理者への適用・force push禁止等を有効にします。
4. Actionsの既定トークンをread-onlyとし、ActionsによるPR承認を許可します。Allow auto-mergeとsquash mergeを有効にします。
5. Repository variable `RENOVATE_BOT_LOGIN` をAppのBot名に設定し、最後に `RENOVATE_ENABLED=true` を設定します。Renovateを手動実行し、PR・チェックサム修正・CI・承認・マージを確認します。

所有者1人で運用できるよう、PRとCIを必須にするclassic保護に、独立したレビューRulesetを組み合わせています。人の書き込みは所有者だけ、ブランチへの自動書き込みはRenovateとautofix.ciだけに制限し、タグ管理も所有者限定です。詳しくは [アクセス制御](docs/access-control.md) を参照してください。**保護設定を済ませる前に自動更新を有効にしないでください。**

## 利用側RenovateでSubmoduleを更新する

利用側の既存Renovate設定に以下をマージします。ここにある設定は利用側には自動反映されません。

```json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "git-submodules": { "enabled": true },
  "packageRules": [
    {
      "matchManagers": ["git-submodules"],
      "automerge": false
    }
  ]
}
```

既存設定で `enabledManagers` を指定している場合は、その配列にも `"git-submodules"` を追加してください。`.gitmodules` の `branch = main` とgitlinkから更新を検知し、親リポジトリ内のSubmodule参照コミットを進めるPRが作成されます。Public側のmajor/minor区分はSubmoduleコミット更新PRには伝わらないため、利用側の自動マージは無効にする例です。

利用側でGitHub Actionsを実行しなくても、**Renovate GitHub App等の外部実行環境**が利用側リポジトリで有効なら更新PRを作成できます。JSONの配置だけではRenovateは実行されません。Privateの利用側では、その利用側管理者がAppのアクセスを許可します。このPublicリポジトリにPrivateへの認証情報を渡す必要はありません。

Submodule配下の `.github/workflows` は利用側のworkflowとして実行されません。利用側がCIでもaquaを使う場合は、その利用側でSubmoduleを取得し、`.aqua-version` を読んでaquaをセットアップする処理を用意してください。

## 検証と公式資料

今回の調査・検証記録は [docs/verification.md](docs/verification.md) を参照してください。

- [aquaのRenovate連携とチェックサム更新](https://aquaproj.github.io/docs/guides/renovate/)
- [aquaチェックサムの仕様](https://aquaproj.github.io/docs/reference/config/checksum/)
- [aqua公式Renovate preset](https://github.com/aquaproj/aqua-renovate-config/tree/2.13.0)
- [Renovate git-submodules manager](https://docs.renovatebot.com/modules/manager/git-submodules/)
- [Renovate設定の検証](https://docs.renovatebot.com/config-validation/)

脆弱性の非公開報告については [SECURITY.md](SECURITY.md) を参照してください。
