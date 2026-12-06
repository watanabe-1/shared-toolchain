# GitHub Actionsによる更新・承認・マージのセットアップ

対象Publicリポジトリは [watanabe-1/shared-toolchain](https://github.com/watanabe-1/shared-toolchain) です。2026-12-07に承認を受けて新規作成し、署名済みの初期コミットをmainへpushしました。以下は設定手順と運用時の確認項目です。GitHub Appの接続・Environment secretsは管理者による登録が必要です。

## 動作の流れ

1. 毎日11:00 JST、mainの対象設定更新、または手動実行でRenovateを起動します。
2. Environment `renovate` の資格情報から、このリポジトリだけに有効な短命Appトークンを生成します。
3. 実行前検査がmainの保護・必須チェック・レビュー条件・Actions権限・Botの一致を確認します。不足時は停止します。
4. 固定digestのRenovateコンテナが `.github/renovate.json` を読み、更新PRを作ります。APIコミットによりGitHub署名を利用します。
5. 専用 `autofix.ci` workflowがチェックサムを再生成し、autofix.ci Appが差分を同じPRへ反映します。Toolchain CIは整合性を検査し、更新コミットで再実行します。autofix.ciのセキュリティ要件により、修正workflowの名前は `autofix.ci` に固定します。
6. 全Toolchain CIが成功した最新headについて、既定ブランチの承認処理が変更内容を検証します。ツール・registry・aqua本体・Actions・Renovate実行コンテナ・公式aqua presetのpatch/minorを自動承認します。ActionのSHAとバージョンは公式GitHubタグ、コンテナdigestとバージョンはGHCRで照合します。
7. 自動承認成功後の別ジョブが、既存のRenovate Appで同じSHAへの承認・全必須CI・コミットステータスを再確認し、SHA指定のマージAPIを実行します。GitHubの非同期auto-mergeと書き込み主体制限の干渉を避けつつ、既存のCI・レビュー・最新化条件はGitHub側でも強制します。major、digestだけの変更、実行コマンド・権限・取得元などの変更は人が確認します。

GitHubホスト版Renovate Appを同じPublicリポジトリで同時に動かす必要はありません。既に有効なら対象から外し、同じ `renovate/` ブランチを複数の実行環境で管理しないでください。利用側のRenovate Appはそのまま独立して使えます。

## GitHub Appと資格情報

参考元の自分のAppを再利用する場合も、このリポジトリを選択してインストールします。workflowのトークン発行先は実行中のリポジトリ1つに絞っているため、Privateリポジトリへの同期・認証情報の登録は不要です。

| Repository permission | 権限 | 用途 |
| --- | --- | --- |
| Metadata | Read | Appに必須のリポジトリ情報 |
| Administration | Read | mainの保護、Actionsの既定権限の検査 |
| Checks | Read | 必須チェックの参照 |
| Commit statuses | Read and write | CIステータス参照とRenovate自身の内部チェックの記録 |
| Contents | Read and write | ブランチ・更新コミット・マージ |
| Pull requests | Read and write | 更新PRとauto-mergeの設定 |
| Issues | Read and write | Dependency Dashboardとラベル |
| Workflows | Read and write | 手動レビュー対象となるActionのSHA更新 |

Organization Members、Administration write、Privateリポジトリへのアクセス、保護ルールbypassは付与しません。Checksはread-onlyに縮小しています。Commit statusesのwriteはRenovate自身の内部チェックに必要なため許可しますが、mainの必須CIはGitHub Actions発行元へ固定し、Renovateが同名ステータスを投稿しても代用できないようにしています。

Environment `renovate` を作成し、deployment branchesを**mainだけ**に制限します。定期処理のためEnvironmentのrequired reviewerは設定せず、変更レビューはmainのPR保護で行います。

| 種別 | 名前 | 内容 |
| --- | --- | --- |
| Environment secret | `RENOVATE_APP_ID` | GitHub Appの **Client ID**。参照元と同じ名前だが、`client-id` 入力へ渡す値 |
| Environment secret | `RENOVATE_PRIVATE_KEY` | 上記AppのPEM秘密鍵 |
| Repository variable | `RENOVATE_BOT_LOGIN` | App slugに `[bot]` を付けた正確なログイン名 |
| Repository variable | `RENOVATE_ENABLED` | 全設定と初回CIを確認してから `true` にする |

秘密鍵をチャットやGitへ貼り付けないでください。GitHubのSecrets画面またはローカルの `gh secret set --env renovate` から登録します。資格情報はCIの外で手動準備が必要です。このリポジトリに鍵を保存する処理はありません。

autofix.ci AppをこのPublicリポジトリで有効にしてください。チェックサムの差分だけをCIから送り、Appが修正をpushします。無効の場合はチェックサムを手動で同じPRにコミットする必要があります。

## mainとActionsの保護

最初にmainへpushし、`Toolchain` を一度実行します。更新処理は未有効のままで問題ありません。

mainにclassic branch protectionを設定します。API適用用の完全なテンプレートは [.github/branch-protection.json](../.github/branch-protection.json) です。**PUTは既存ルールを置き換えるため、既存設定がある場合は先に取得・比較してから適用します。**

先に [レビューRuleset](../.github/review-ruleset.json) を有効にし、その後にclassic保護を反映してください。classic側の承認数0は所有者1人での運用を可能にするためのもので、レビューRulesetと必ず併用します。[ブランチ書き込み制限](../.github/branch-writers-ruleset.json) と [タグ制限](../.github/tag-ruleset.json) も適用します。

- `Checksum consistency`、`Install (ubuntu-latest)`、`Install (macos-latest)`、`Install (windows-latest)`、`Automation safety` を必須チェックにする。
- すべての必須チェックの発行元をGitHub Actions（App ID `15368`）へ固定する。
- mainへの承認要件は [review-ruleset.json](../.github/review-ruleset.json) に分離し、承認1件以上、古い承認の取り消し、最後のpush者以外からの承認を要求する。所有者本人だけにPR経由のレビュー例外を付与する。
- ブランチの最新化と会話の解決を必須にする。
- 管理者にも適用し、レビューbypass、force push、ブランチ削除を許可しない。
- linear historyを必須にし、squash mergeを有効にする。

ActionsのWorkflow permissionsは既定read-onlyとし、`Allow GitHub Actions to create and approve pull requests` を許可します。write権限は承認workflowの `pull-requests: write` に限定しています。Organization側で禁止されている場合は、Organization管理者の設定が必要です。

リポジトリのAllow auto-mergeを有効にします。AppはPR作成主体なので、自分のPRを自分で承認させず、`github-actions[bot]` が検証後に承認します。AppにレビューやCIのbypassを付与しません。所有者のPRはレビュー専用Rulesetだけを免除し、classic保護の必須CIとPR経由は維持します。詳細は [アクセス制御](access-control.md) を参照してください。

保護ルールのテンプレートには署名必須を含めていません。RenovateのAPIコミットは署名を利用しますが、署名必須を追加する場合は、autofix.ciの修正コミットを含め全経路の署名をGitHub上で確認してから設定してください。

## 有効化と確認

1. remote・Public設定・mainのCI結果・Appのインストール・Environmentのmain制限を確認する。
2. mainの保護、Actions権限、auto-mergeを設定する。
3. `RENOVATE_BOT_LOGIN` を設定する。実行時にもApp slugとの一致を検査する。
4. 最後に `RENOVATE_ENABLED=true` を設定する。
5. main上で `Renovate` を手動実行し、実行前検査が成功することを確認する。
6. 実際の更新PRで、チェックサム修正→CI成功→同じコミットへの承認→マージを確認する。更新候補がない場合はPRが作成されないこともある。

停止する場合は `RENOVATE_ENABLED=false` にします。新たなRenovate実行・自動承認は止まりますが、既にGitHubで予約されたauto-mergeは取り消されません。停止時には対象PRのauto-mergeも解除してください。

## 安全性の検証と制限

権限を持つ処理の境界は `node --test tests/renovate-security.test.cjs` で検証します。Bot偽装、fork、CIと異なるhead、major/ダウングレード、パッケージ取得元変更、workflowやスクリプト変更、承認直前の更新を拒否するテストがあります。

`workflow_run` は権限が強いイベントのため、zizmorにはその箇所だけ理由付きで例外を指定しています。承認側は既定ブランチの確定したコミットだけをcheckoutし、PR由来のartifact・スクリプトを実行せず、対象PRのファイルをGitHub APIでデータとして確認します。

初回の [Toolchain CI](https://github.com/watanabe-1/shared-toolchain/actions/runs/47674605731) は全5ジョブが成功し、Linux/macOS/Windowsでのインストールと、オンラインのworkflow静的検査を確認しました。実行前検査はclassic保護とレビューRulesetの組み合わせに対応しています。RulesetだけでCIも保護する構成は未対応です。

## 公式資料

- [Renovate GitHub Actionの設定・App認証・署名](https://github.com/renovatebot/github-action/tree/v48.0.0)
- [RenovateのGitHub権限](https://docs.renovatebot.com/modules/platform/github/)
- [GitHub Actionsのトークン権限](https://docs.github.com/en/actions/concepts/security/github_token)
- [GitHub Actionsの権限設定API](https://docs.github.com/en/rest/actions/permissions)
