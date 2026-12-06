# アクセス制御と所有者1人での運用

対象: [watanabe-1/shared-toolchain](https://github.com/watanabe-1/shared-toolchain)。2026-12-07に設定しました。

## 書き込みを許可する主体

| 主体 | 許可 |
| --- | --- |
| `watanabe-1`（User ID `96782802`） | 作業ブランチへpush、PR経由でmainへマージ、タグの管理 |
| `watanabe-1-renovate-bot`（App ID `3032436`） | 更新ブランチ・PRの作成と、保護条件を満たすマージ |
| `autofix-ci`（App ID `243519`） | PRブランチのチェックサム修正 |
| GitHub Actions | CIと限定されたPR承認。ブランチ書き込みの例外は付与しない |
| その他 | リポジトリへのブランチ・タグ書き込みを許可しない |

人の共同編集者は所有者1人だけで、保留中の招待とDeploy keyはありません。全ブランチの作成・更新・削除もRulesetで上記の所有者と2 Appに制限しています。将来共同編集者や別Appを追加しても、このRulesetの例外を変更しない限り書き込みは許可しません。

Publicなので閲覧・clone・fork・PRの提案はできます。それによってこのリポジトリの書き込み権限が付くことはありません。コミットのauthor名は書き込み権限の証拠にはならないため、認証されたpush主体と署名の検証を確認してください。

## Rulesetとmain保護の分担

| 設定 | 内容 |
| --- | --- |
| [branch-writers-ruleset.json](../.github/branch-writers-ruleset.json) | 全ブランチの作成・更新・削除を所有者と承認済み2 Appに限定。例外はこの書き込み主体ルールにだけ適用 |
| [tag-ruleset.json](../.github/tag-ruleset.json) | 全タグの作成・更新・削除を所有者だけに限定 |
| [review-ruleset.json](../.github/review-ruleset.json) | mainへのPRに承認1件、最新pushへの別主体の承認、古い承認の取り消し、会話解決を要求。所有者だけにPR経由のレビュー例外を付与 |
| [branch-protection.json](../.github/branch-protection.json) | 所有者も含めPR必須、5つのCI必須、最新ブランチ、linear history、会話解決、force push・main削除禁止。管理者にも適用 |

承認1件をclassic保護だけで要求すると、自分のPRに自分で承認できないため、所有者1人では通常の変更をマージできません。そのため承認要件を独立したRulesetに分け、所有者本人のPRマージにだけ例外を設けています。

この例外で必須CI、PR経由、force push禁止を回避することはできません。Renovateとautofix.ciにはレビュー例外を付与していません。ツール・registry・aqua本体に加え、Actions・Renovate実行コンテナ・公式aqua presetのpatch/minorも、別主体のGitHub Actionsによる安全性検査と承認を経て自動マージできます。Action SHAとコンテナdigestは公式のバージョンとの一致を検証します。major、バージョンを変えないdigest変更、workflowの実行内容・権限・取得元の変更は所有者が確認します。

書き込み主体を限定するRuleset内では、Renovateだけを `exempt` として登録します。`always` のbypass扱いでは、CI・承認を満たしていてもGitHubの非同期auto-mergeが書き込み制限で止まるためです。これは既に許可したAppの評価方式だけの調整で、許可するUser/Appは増やしません。レビューRulesetとclassic保護にはこの例外を付けず、CIと承認は引き続き強制します。

通常の変更はmainから作業ブランチを作り、署名付きコミットをpushしてPRを作成し、全CI成功後に所有者がsquash mergeします。mainへ直接pushしません。

## セキュリティ機能

- GitHubのsecret scanningとpush protectionは有効です。
- 非公開の脆弱性報告を有効化しました。報告先は [SECURITY.md](../SECURITY.md) を参照してください。
- Actionsの既定トークンはread-onlyです。書き込み権限は承認ジョブのPR承認に限定します。
- 外部fork由来のActions実行は、すべての外部コントリビューターについて所有者の承認を要求します。
- Renovate用秘密鍵はmainだけが利用できるEnvironmentに保存し、発行するトークンはこのPublicリポジトリだけに限定します。
- ローカルから作成するコミットはGPG署名し、RenovateはGitHub APIの署名付きコミットを使用します。

## 変更時の注意

GitHubの設定はJSONをコミットするだけでは反映されません。所有者が既存設定を取得・比較したうえでAPIまたはSettings画面から反映してください。アクセス主体の追加は、Appや共同編集者の追加とは別に書き込みRulesetの例外を変更する操作です。

Renovate起動前の検査はclassic保護と、mainに適用される有効なレビューRulesetを組み合わせて確認します。review Rulesetを無効化すると、classicの承認数が0でも検査に失敗して自動更新を起動しません。

Appのインストール権限や本人のトークン・秘密鍵が漏れた場合、許可された主体として操作される可能性があります。不要なApp・トークンを追加せず、鍵の失効・再発行とEnvironment secretsの更新を行ってください。
