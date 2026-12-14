<h1 align="center">
  <img src="./public/app-icon.png" alt="CleanCode" width="96" valign="middle" /> CleanCode
</h1>

<p align="center">
  <a href="https://github.com/chen-985211/cleancode/releases/latest"><img src="https://img.shields.io/github/v/release/chen-985211/cleancode?display_name=tag&amp;style=flat&amp;label=download&amp;labelColor=555555&amp;color=CB3837&amp;logo=github&amp;logoColor=white" alt="Download latest release" /></a>
  <a href="./docs/contexts/agent/cleancode-mcp.md"><img src="https://img.shields.io/badge/MCP-native%20tools-6366D8.svg?style=flat&amp;labelColor=555555" alt="Native CleanCode MCP tools" /></a>
  <a href="#core-features"><img src="https://img.shields.io/badge/workflow-automation-238636.svg?style=flat&amp;labelColor=555555" alt="Workflow automation" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-F4C430.svg?style=flat&amp;labelColor=555555" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/macOS-000000?style=flat&amp;logo=apple&amp;logoColor=white" alt="macOS" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Windows-0078D6?style=flat" alt="Windows" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Linux-FCC624?style=flat&amp;logo=linux&amp;logoColor=black" alt="Linux" /></a>
  <a href="https://discord.gg/9FvjbrxsS5"><img src="https://img.shields.io/badge/Discord-5865F2.svg?style=flat&amp;logo=discord&amp;logoColor=white&amp;labelColor=5865F2" alt="Discord" /></a>
</p>

<p align="center">
  <sub><a href="./README_ZH.md">简体中文</a> · <a href="./README_ZH_TW.md">繁體中文</a> · <a href="./README.md">English</a> · <a href="./README_KO.md">한국어</a> · <strong>日本語</strong></sub>
</p>

<p align="center">
  <strong>ひとつのキャンバスで、複数の AI エージェントと一緒に開発。</strong><br />
  コードの呼び出し関係を図にしたり、ワークフローを組んだりする作業をエージェントに任せられます。図からソースに移動して変更を確認し、その場でテストを実行できます。
</p>

<h3 align="center">
  <a href="https://github.com/chen-985211/cleancode/releases/latest"><ins>CleanCode をダウンロード（macOS / Windows / Linux）</ins></a>
</h3>

<p align="center">
  <img src="./docs/assets/cleancode-workbench-zh.png" alt="CleanCode のキャンバス。左に Codex と Claude Code、中央に接続されたターミナル、右にプロジェクトの ToDo リストを表示" width="960" />
</p>

<p align="center"><sub>同じワークスペースで Codex と Claude Code を使いながら、ターミナルのワークフローを実行し、プロジェクトの ToDo を確認できます。</sub></p>

<p align="center"><strong>▶ マルチ Agent 協働デモ（0:39）</strong></p>

https://github.com/user-attachments/assets/9e157258-5604-4da6-83f9-65943c19efc5

<p align="center"><strong>▶ 完全版デモ（2:33、音声あり）</strong></p>

https://github.com/user-attachments/assets/cafe373f-97b7-4f8c-b4a4-dfbc88ab26c3

---

<a id="core-features"></a>

## ✨ 主な機能

CleanCode は、手元のマシンで使っている [Codex や Claude Code などのコーディングエージェント](#対応エージェント)、ターミナル、Git ワークスペースをひとつのキャンバスにまとめるデスクトップアプリです。

画面例は中国語（簡体字）です。本文では英語版のボタン名を使います。

### 図からコードを読み解く

このリポジトリを CleanCode で開き、エージェント自身がどうやってキャンバスを操作しているのか、説明を頼んでみましょう。

> CleanCode のネイティブ MCP の構成図をキャンバスに描いてください。エージェントの起動からキャンバスでの操作が実行されるまでの呼び出し経路を示し、各モジュールから主要な関数のソースにリンクしてください。

<p align="center">
  <a href="./docs/assets/cleancode-diagram-source.png"><img src="./docs/assets/cleancode-diagram-source.png" alt="CleanCode の MCP 構成図でエージェントのセッションサービスを選択し、右のエディターで AgentSessionService.ts のエンドポイント登録処理を強調表示した画面" width="960" /></a>
</p>

図の左端にあるセッションサービス（画面例では「Agent 会话服务」）を選択し、左下のファイル名をクリックすると、右側に `registerMcpEndpoint` の実装がハイライトされます。**Explore** で内部の処理をたどったり、**Ask Agent** で起動時にエンドポイントを登録する理由を尋ねたりできます。

### 作業を分担して変更を確認する

あるエージェントに機能の実装を任せ、レビュー用に別のエージェントを作って気づいた点を報告するよう頼めます。**Source control** では、ステージ済みと未ステージの変更を分けて確認でき、コミット履歴やブランチのグラフも表示できます。自分で修正するときは **Files** からソースを開きます。編集内容は自動保存されます。

### ToDo や GitHub Issue から作業を始める

プロジェクトの ToDo に要件やリンク、スクリーンショットをまとめておきます。項目をエージェントにドラッグすると、内容が入力欄に入るので、確認してから送信できます。ToDo カードから直接、ブランチ用のワークスペースを作ることもできます。

GitHub Issues を使っている場合は、**Tasks** で Issue を探して、紐づくワークスペースを作成したり開いたりできます。現在の対応先は github.com です。あらかじめローカルに GitHub CLI（`gh`）をインストールし、ログインしてください。

<p align="center">
  <a href="./docs/assets/cleancode-github-issues-zh.png"><img src="./docs/assets/cleancode-github-issues-zh.png" alt="Tasks パネルの GitHub Issues 一覧。キーワード検索、担当者やラベルによる絞り込み、関連するワークスペースの確認ができる" width="960" /></a>
</p>

### 複数の作業を並行して進める

新機能の開発中に急ぎの修正が入ったら、Git worktree を使って別のワークスペースを作成できます。それぞれに専用のキャンバス、ターミナル、エージェントのセッションがあります。デフォルトのワークスペース内で Git ブランチを切り替えた場合は、同じキャンバスとセッションを引き続き使えます。

### よく使うコマンドをワークフローにまとめる

エージェントにワークフローを組んでもらうことも、自分でターミナル同士をつなぐこともできます。各ターミナルではコマンド、スクリプト、非対話型の AI ツールを実行できます。たとえば、依存パッケージのインストール後にフロントエンドとバックエンドを並行して起動し、両方の準備が整ってから E2E テストを実行できます。動作を確認したら、テンプレートに保存するか、クイック実行バーに追加して次回からショートカットで起動できます。

<details open>
<summary>その他の使い方 · キャンバスの整理、画像への書き込み、ポート管理、ワークスペースの設定</summary>

| 機能                           | 使い方                                                                                                                                                                                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| キャンバスの整理               | エージェント、ターミナル、ワークフロー、グループを範囲選択して、重ねたりグリッド状に並べたりできます。**Organize canvas** で全体を一度に整理できます。                                                                       |
| スクリーンショットへの書き込み | キャンバスに貼り付けた画像をダブルクリックすると、切り抜き、ペンでの書き込み、枠での強調ができます。                                                                                                                         |
| サービスポートの管理           | 固定、優先、自動割り当てから選べます。優先ポートが使用中なら空きポートに切り替わり、ターミナルに実際のアドレスが表示されます。                                                                                               |
| ワークスペースの初期設定       | プロジェクトごとにエージェントの種類と数を指定し、ターミナル、ワークフロー、グループのテンプレートを追加できます。ブランチ用のワークスペースを作るときにテンプレートを自動実行したり、クイック実行バーに追加したりできます。 |
| ターミナルのセッションを維持   | 通常のターミナルで **Keep this session running after the app exits** を有効にすると、次回アプリを開いたときに実行中のセッションに再接続できます。ワークフローとエージェントは対象外です。                                    |

</details>

<a id="quick-start"></a>

## 🚀 クイックスタート

### ダウンロードとインストール

[GitHub Releases](https://github.com/chen-985211/cleancode/releases/latest) からお使いの OS に合ったファイルをダウンロードしてください。配布パッケージの利用に Node.js や pnpm は不要です。

| プラットフォーム                | ダウンロードするファイル              |
| ------------------------------- | ------------------------------------- |
| macOS（Apple Silicon と Intel） | ユニバーサル版の `.dmg` または `.zip` |
| Windows（x64）                  | `.exe` インストーラー                 |
| Linux（x64）                    | `.AppImage` または `.deb`             |

> [!IMPORTANT]
> ダウンロード元はこのリポジトリの GitHub Releases に限定してください。インストール前に、ファイルの SHA-256 ハッシュが同じリリースの `SHA256SUMS.txt` に記載された値と一致することを確認してください。署名の有無とインストール手順については、各リリースの説明をご覧ください。

<details open>
<summary>macOS で初回起動時に開発元を確認できないと表示された場合</summary>

`CleanCode.app` を「アプリケーション」フォルダ（`/Applications`）にドラッグし、ダブルクリックして開きます。未署名のアプリで開発元を確認できず、macOS が起動をブロックした場合は、このリポジトリの GitHub Releases からダウンロードしたことと、SHA-256 ハッシュが同じリリースの `SHA256SUMS.txt` と一致することを確認してください。

両方を確認したら、「ターミナル」を開いて次の 2 行を順に実行します。

```bash
xattr -dr com.apple.quarantine /Applications/CleanCode.app
open /Applications/CleanCode.app
```

1 行目は CleanCode のダウンロード時の隔離属性を削除し、このアプリに対する Gatekeeper の初回チェックを省略します。2 行目はアプリを起動します。パスは必ず `/Applications/CleanCode.app` のままにしてください。「アプリケーション」フォルダ全体、「ダウンロード」フォルダ、ホームフォルダを対象に 1 行目を実行しないでください。

[Apple の手順](https://support.apple.com/ja-jp/102445)に従って「システム設定 → プライバシーとセキュリティ」で「このまま開く」を選ぶ方法もあります。

</details>

### コードの流れを図にする

まず、[Codex](https://developers.openai.com/codex/cli/)、[Claude Code](https://docs.anthropic.com/claude/docs/claude-code)、[OpenCode](https://opencode.ai/docs/cli/)、[Gemini](https://github.com/google-gemini/gemini-cli) のいずれかの CLI を手元のマシンにインストールし、設定を済ませてください。

1. **Add project** をクリックし、ローカルのプロジェクトフォルダを選びます。
2. **New Agent** の横の矢印をクリックし、インストールしたツールを選びます。エージェントが作成されたら、上部の **CleanCode MCP** がオンになっていることを確認します。
3. エージェントに次のメッセージを送ります。

```text
このプロジェクトの主要な処理を一つ選び、関数の呼び出し順を CleanCode のキャンバスに描いてください。
主要な経路だけを 5 ステップ以内にまとめ、各ステップから実際のソースファイルと該当する関数にリンクしてください。
```

図が表示されたら、ノードを選んでファイル名をクリックすると実装を確認できます。詳しく知りたい箇所では **Ask Agent** をクリックし、質問先のエージェントを選んで **Fill draft** をクリックします。質問の下書きを確認し、必要に応じて編集してから送信してください。

### 次に試せる 2 つのタスク

**プロジェクトを動かしてみましょう。** エージェントに最初のワークフローを組んでもらいます。

```text
プロジェクトのドキュメントと設定を読み、依存パッケージのインストール、開発用サービスの起動、テストに使うコマンドを調べてください。
CleanCode のキャンバスに各ターミナルを作り、実際の依存関係に沿ってつないでください。ワークフローの作成だけを行い、コマンドは実行しないでください。
```

コマンドを確認してから、起点のターミナルのタイトルバーで **Run workflow from here** をクリックします。各ステップが完了したか、待機中かをキャンバスで確認できます。`⌘T`（macOS）または `Ctrl+T`（Windows、Linux）でターミナルを開いて手動で実行することもできます。

**手元に未コミットの変更がありますか？** 別のエージェントにレビューを頼んでみましょう。

```text
新しいエージェントを作成し、このワークスペースの未コミットの変更を読み取り専用でレビューしてもらってください。
変更によって生じそうな不具合を優先し、該当ファイルの位置と再現条件を添えて報告するよう依頼し、結果をまとめてください。
```

別のエージェントを作成できない場合は、**Settings → CleanCode MCP** で **Enable CleanCode MCP for new Agents** と **Agent collaboration tools** が両方ともオンになっているか確認してください。ほかの例は[機能ガイド](./docs/product/feature-guide.md)（中国語）をご覧ください。

<a id="対応エージェント"></a>

## 🤖 対応エージェント

CleanCode はローカルにインストールされたコマンドラインツールを自動検出します。利用できる機能はツールによって異なります。

| 機能                                | 対応エージェント                                 |
| ----------------------------------- | ------------------------------------------------ |
| キャンバス上でローカルの CLI を起動 | 下記の 33 種類                                   |
| 以前の会話を再開                    | Codex、Claude Code、OpenCode、Gemini、Pi、Hermes |
| CleanCode MCP を利用                | Codex、Claude Code、OpenCode、Gemini             |

[CleanCode MCP](./docs/contexts/agent/cleancode-mcp.md) を有効にすると、エージェントは図の作成、ワークフローの構築、プロジェクトの ToDo 管理、ほかのエージェントへの作業の割り当てを行えます。ワークフローはユーザーが起動します。会話を続けたまま、設定でツールの種類ごとに利用の可否を切り替えられます。ターミナルの削除や ToDo の統合を求められた場合は、依頼元のエージェントで承認が必要です。

一部のエージェントは、応答の完了、入力待ち、承認待ちを通知できます。ツール別の対応状況は[エージェントとセッションのライフサイクル](./docs/contexts/agent/agent-session.md#provider-contribution)をご覧ください。

<details>
<summary>対応エージェントの一覧と関連リンク</summary>

CleanCode はターミナルを基盤とし、**33 種類の Coding Agent** の起動設定を内蔵しています。マシンにインストールされたツールを自動検出し、現在のワークスペースで利用できます。

ほかのコマンドライン Agent も、使い慣れたツールや設定のままキャンバスのターミナルで直接実行できます。

<p>
  <a href="https://docs.anthropic.com/claude/docs/claude-code"><img src="./docs/assets/agent-providers/badge-claude-code.svg" height="30" alt="Claude Code" /></a>
  <a href="https://developers.openai.com/codex/cli/"><img src="./docs/assets/agent-providers/badge-codex.svg" height="30" alt="Codex" /></a>
  <a href="https://opencode.ai/docs/cli/"><img src="./docs/assets/agent-providers/badge-opencode.svg" height="30" alt="OpenCode" /></a>
  <a href="https://github.com/google-gemini/gemini-cli"><img src="./docs/assets/agent-providers/badge-gemini.svg" height="30" alt="Gemini" /></a>
  <a href="https://cursor.com/cli"><img src="./docs/assets/agent-providers/badge-cursor.svg" height="30" alt="Cursor" /></a>
  <a href="https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli"><img src="./docs/assets/agent-providers/badge-copilot.svg" height="30" alt="GitHub Copilot" /></a>
  <a href="https://github.com/openclaw/openclaw"><img src="./docs/assets/agent-providers/badge-openclaw.svg" height="30" alt="OpenClaw" /></a>
  <a href="https://hermes-agent.nousresearch.com/docs/"><img src="./docs/assets/agent-providers/badge-hermes.svg" height="30" alt="Hermes" /></a>
  <a href="https://pi.dev"><img src="./docs/assets/agent-providers/badge-pi.svg" height="30" alt="Pi" /></a>
  <a href="https://docs.cline.bot/cline-cli/overview"><img src="./docs/assets/agent-providers/badge-cline.svg" height="30" alt="Cline" /></a>
  <a href="https://block.github.io/goose/docs/quickstart/"><img src="./docs/assets/agent-providers/badge-goose.svg" height="30" alt="Goose" /></a>
  <a href="https://aider.chat/docs/"><img src="./docs/assets/agent-providers/badge-aider.svg" height="30" alt="Aider" /></a>
  <a href="https://docs.continue.dev/guides/cli"><img src="./docs/assets/agent-providers/badge-continue.svg" height="30" alt="Continue" /></a>
  <a href="https://github.com/charmbracelet/crush"><img src="./docs/assets/agent-providers/badge-crush.svg" height="30" alt="Charm" /></a>
  <a href="https://kilo.ai/docs/cli"><img src="./docs/assets/agent-providers/badge-kilo.svg" height="30" alt="Kilocode" /></a>
  <a href="https://github.com/QwenLM/qwen-code"><img src="./docs/assets/agent-providers/badge-qwen-code.svg" height="30" alt="Qwen Code" /></a>
  <a href="https://www.kimi.com/code/docs/en/kimi-code-cli/getting-started.html"><img src="./docs/assets/agent-providers/badge-kimi.svg" height="30" alt="Kimi" /></a>
  <a href="https://ampcode.com/manual#install"><img src="./docs/assets/agent-providers/badge-amp.svg" height="30" alt="Amp" /></a>
  <a href="https://x.ai/cli"><img src="./docs/assets/agent-providers/badge-grok.svg" height="30" alt="Grok" /></a>
  <a href="https://docs.factory.ai/cli/getting-started/quickstart"><img src="./docs/assets/agent-providers/badge-droid.svg" height="30" alt="Droid" /></a>
  <a href="https://antigravity.google/docs/cli-overview"><img src="./docs/assets/agent-providers/badge-antigravity.svg" height="30" alt="Antigravity" /></a>
  <a href="https://kiro.dev/docs/cli/"><img src="./docs/assets/agent-providers/badge-kiro.svg" height="30" alt="Kiro" /></a>
  <a href="https://github.com/mistralai/mistral-vibe"><img src="./docs/assets/agent-providers/badge-mistral-vibe.svg" height="30" alt="Mistral Vibe" /></a>
  <a href="https://mimo.xiaomi.com/coder"><img src="./docs/assets/agent-providers/badge-mimo-code.svg" height="30" alt="MiMo Code" /></a>
  <a href="https://openclaude.gitlawb.com/"><img src="./docs/assets/agent-providers/badge-openclaude.svg" height="30" alt="OpenClaude" /></a>
  <a href="https://omp.sh"><img src="./docs/assets/agent-providers/badge-omp.svg" height="30" alt="OMP" /></a>
  <a href="https://devin.ai/cli"><img src="./docs/assets/agent-providers/badge-devin.svg" height="30" alt="Devin" /></a>
  <a href="https://docs.augmentcode.com/cli/overview"><img src="./docs/assets/agent-providers/badge-aug.svg" height="30" alt="Auggie" /></a>
  <a href="https://www.codebuff.com/docs/help/quick-start"><img src="./docs/assets/agent-providers/badge-codebuff.svg" height="30" alt="Codebuff" /></a>
  <a href="https://github.com/autohandai/code-cli"><img src="./docs/assets/agent-providers/badge-autohand.svg" height="30" alt="Autohand Code" /></a>
  <a href="https://commandcode.ai/docs/quickstart"><img src="./docs/assets/agent-providers/badge-command-code.svg" height="30" alt="Command Code" /></a>
  <a href="https://github.com/AntigmaLabs/ante-preview"><img src="./docs/assets/agent-providers/badge-ante.svg" height="30" alt="Ante" /></a>
  <a href="https://support.atlassian.com/rovo/docs/install-and-run-rovo-dev-cli-on-your-device/"><img src="./docs/assets/agent-providers/badge-rovo.svg" height="30" alt="Rovo Dev" /></a>
  <img src="./docs/assets/agent-providers/badge-any-cli-agent.svg" height="30" alt="Any CLI Agent" />
</p>

**使い慣れた Agent をそのまま使い、ひとつのキャンバスで協働できます。**

</details>

## 🧭 設計の考え方

CleanCode はキャンバス型のエージェント開発環境（Agentic Development Environment、ADE）です。ツールを探し、引数を調べ、コマンドを組み合わせる作業をエージェントに任せながら、必要なときに自分で手を加えられるようにしました。たとえば、エージェントがフロントエンドとバックエンドを設定した後で、ポートを変更し、サービス間の依存関係を確認して、動作した構成を保存できます。

## 🛠️ ローカルでの開発とパッケージ作成

開発には Git、Node.js 24 以上、pnpm 10 以上が必要です。

### ソースから実行

```bash
git clone https://github.com/chen-985211/cleancode.git
cd cleancode
pnpm install
pnpm dev
```

### 変更の確認

変更後は `pnpm verify:quick` を実行します。クローン直後でローカルに変更がない場合も、テストファイルを指定すれば検証できます。

```bash
pnpm verify:quick tests/unit/support/check-max-lines.spec.ts
```

### 配布パッケージの作成

```bash
# 動作確認用にインストーラーにまとめる前のアプリを生成
pnpm package

# 現在のプラットフォーム向けの配布パッケージを作成
pnpm dist

# 各 OS 上で対象を明示的に指定することもできます
pnpm dist:mac
pnpm dist:win
pnpm dist:linux
```

生成したファイルは `release/` に出力されます。

## 📚 ドキュメント

- [製品機能とクイックスタート](./docs/product/feature-guide.md)
- [ドキュメントセンター](./docs/README.md)
- [アーキテクチャガイド](./docs/engineering/architecture.md)
- [コンテキストマップ](./docs/engineering/context-map.md)
- [UI 契約](./docs/product/ui-contract.md)
- [ターミナルの依存ワークフロー](./docs/contexts/run/terminal-workflow.md)
- [Agent とセッションのライフサイクル](./docs/contexts/agent/agent-session.md)
- [CleanCode ネイティブ MCP](./docs/contexts/agent/cleancode-mcp.md)
- [開発協働ガイドライン](./docs/engineering/development.md)

## 🤝 コントリビュート

Issue、ディスカッション、Pull Request を歓迎します。始める前に[コントリビューションガイド](./CONTRIBUTING.md)と[開発協働ガイドライン](./docs/engineering/development.md)をお読みください。

## 💬 コミュニティに参加

[Discord](https://discord.gg/9FvjbrxsS5) や QQ グループで、ワークフローの紹介、機能の提案、使い方に関する質問をお待ちしています。

<p align="center">
  <img src="./docs/assets/cleancode-qq-group.png" alt="CleanCode の QQ グループに参加するための QR コード（グループ番号 186885114）" width="320" />
</p>

<p align="center">
  <strong>QQ グループ番号 186885114</strong>
</p>
