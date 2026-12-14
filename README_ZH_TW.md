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
  <sub><a href="./README_ZH.md">简体中文</a> · <strong>繁體中文</strong> · <a href="./README.md">English</a> · <a href="./README_KO.md">한국어</a> · <a href="./README_JA.md">日本語</a></sub>
</p>

<p align="center">
  <strong>在同一張畫布上，與多個 AI Agent 一起開發。</strong><br />
  讓 Agent 畫出程式的呼叫關係、建立工作流程。你可以從圖中跳到原始碼，檢視變更，再執行測試。
</p>

<h3 align="center">
  <a href="https://github.com/chen-985211/cleancode/releases/latest"><ins>下載 CleanCode（macOS / Windows / Linux）</ins></a>
</h3>

<p align="center">
  <img src="./docs/assets/cleancode-workbench-zh.png" alt="CleanCode 畫布左側是 Codex 和 Claude Code，中間是相互連接的終端機，右側展開了專案待辦清單" width="960" />
</p>

<p align="center"><sub>在同一個工作區使用 Codex 和 Claude Code、執行終端機工作流程，並查看專案待辦事項。</sub></p>

<p align="center"><strong>▶ 多 Agent 協作示範（0:39）</strong></p>

https://github.com/user-attachments/assets/9e157258-5604-4da6-83f9-65943c19efc5

<p align="center"><strong>▶ 完整示範（2:33，含聲音）</strong></p>

https://github.com/user-attachments/assets/cafe373f-97b7-4f8c-b4a4-dfbc88ab26c3

---

<a id="core-features"></a>

## ✨ 核心功能

CleanCode 是一款桌面開發工具，把你在本機使用的 [Codex、Claude Code 等程式開發 Agent](#支援的-agent)、終端機和 Git 工作區整合在同一張畫布上。

畫面範例使用簡體中文，本文將介面上的操作名稱譯為繁體中文。

### 從一張圖看懂程式碼

用 CleanCode 開啟這個儲存庫，試著請 Agent 解釋它是怎麼操作畫布的。

> 請在畫布上畫出 CleanCode 原生 MCP 的架構圖。從啟動 Agent 到執行一次畫布操作，標出呼叫經過的模組，並連結到關鍵函式的原始碼。

<p align="center">
  <a href="./docs/assets/cleancode-diagram-source.png"><img src="./docs/assets/cleancode-diagram-source.png" alt="在 CleanCode 原生 MCP 架構圖中選取「Agent 工作階段服務」，右側編輯器醒目標示 AgentSessionService.ts 中註冊 MCP 端點的程式碼" width="960" /></a>
</p>

在畫布上選取「Agent 工作階段服務」，按一下左下角的檔名，右側就會醒目標示 `registerMcpEndpoint` 的實作。按「展開」查看內部步驟，或按「追問」，請 Agent 解釋為什麼要在啟動時註冊端點。

### 分派任務，檢視變更

讓一個 Agent 實作功能，再請它建立另一個 Agent 來審查變更、回報問題。你可以在「原始檔控制」中分別檢視已暫存和未暫存的變更，瀏覽提交記錄與分支圖。想自己改幾行？從「檔案」面板開啟原始碼，編輯後就會自動儲存。

### 從待辦事項或 GitHub Issue 開始

把需求、連結和螢幕截圖記在專案待辦清單裡。將待辦事項拖曳到 Agent 上，內容就會填入輸入框，確認後再送出。你也可以從待辦卡片直接建立分支工作區。

如果專案使用 GitHub Issues 管理需求，可以在「任務」面板中瀏覽 Issue，並建立或開啟關聯的工作區。此功能目前支援 github.com，需在本機安裝並登入 GitHub CLI（`gh`）。

<p align="center">
  <a href="./docs/assets/cleancode-github-issues-zh.png"><img src="./docs/assets/cleancode-github-issues-zh.png" alt="CleanCode「任務」面板中的 GitHub Issues 清單，可搜尋問題、依負責人和標籤篩選，並查看關聯的工作區" width="960" /></a>
</p>

### 同時開發多項功能

開發新功能時臨時要修正錯誤，可以用 Git worktree 另開一個工作區。兩個工作區各自保有畫布、終端機和 Agent 工作階段。在預設工作區內切換 Git 分支時，原本的畫布和工作階段都會保留。

### 把常用指令串成工作流程

讓 Agent 建立工作流程，或自己在終端機之間連線。每個終端機都能執行指令、指令碼或非互動式 AI 工具。舉例來說，安裝相依套件後同時啟動前端和後端，等兩個服務都就緒再執行端對端測試。確認流程可用後，可以存成範本，或加入快速執行列，下次用快捷鍵啟動。

<details open>
<summary>更多用法 · 整理畫布、標註截圖、管理連接埠與設定工作區</summary>

| 功能               | 用法                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 整理畫布           | 框選 Agent、終端機、工作流程和群組，將它們堆疊或排成格狀。也可以用「整理畫布」一次排好。                                                 |
| 標註截圖           | 把截圖貼到畫布上，按兩下即可裁切、用畫筆標註或畫框圈出問題。                                                                             |
| 管理服務連接埠     | 可以固定連接埠、指定偏好的連接埠，或讓系統自動分配。偏好的連接埠被占用時，系統會自動改用其他可用的連接埠。終端機會顯示實際位址。         |
| 工作區預設內容     | 為專案選好 Agent 類型和數量，加入終端機、工作流程或群組範本。建立分支工作區時，可讓範本自動執行或加入快速執行列。                        |
| 保留終端機工作階段 | 在一般終端機啟用「結束應用程式後繼續執行此工作階段」，下次開啟 CleanCode 時就能接回仍在執行的工作階段。工作流程和 Agent 不支援這個選項。 |

</details>

<a id="quick-start"></a>

## 🚀 快速開始

### 下載與安裝

從 [GitHub Releases](https://github.com/chen-985211/cleancode/releases/latest) 下載適合你作業系統的安裝檔。透過安裝檔使用 CleanCode，無須先安裝 Node.js 或 pnpm。

| 平台                            | 下載檔案                |
| ------------------------------- | ----------------------- |
| macOS（Apple Silicon 和 Intel） | 通用版 `.dmg` 或 `.zip` |
| Windows（x64）                  | `.exe` 安裝程式         |
| Linux（x64）                    | `.AppImage` 或 `.deb`   |

> [!IMPORTANT]
> 請只從本儲存庫的 GitHub Releases 下載。安裝前，請用同一版本的 `SHA256SUMS.txt` 核對安裝檔的 SHA-256 雜湊值。簽署狀態與安裝說明請參閱該版本的發布頁面。

<details open>
<summary>macOS 首次開啟時提示無法驗證開發者</summary>

把 `CleanCode.app` 拖到「應用程式」資料夾（`/Applications`），按兩下開啟。如果 macOS 因無法驗證開發者而阻擋未簽署的版本首次啟動，請先確認安裝檔來自本儲存庫的 GitHub Releases，且 SHA-256 雜湊值與同一版本的 `SHA256SUMS.txt` 一致。

確認無誤後，打開「終端機」，依序執行以下兩行指令。

```bash
xattr -dr com.apple.quarantine /Applications/CleanCode.app
open /Applications/CleanCode.app
```

第一行會移除 CleanCode 的下載隔離標記，略過 Gatekeeper 對這個 App 的首次檢查。第二行會啟動 App。請保留完整路徑 `/Applications/CleanCode.app`，切勿對整個「應用程式」資料夾、「下載項目」或個人專屬目錄執行第一行指令。

也可以依照 [Apple 官方說明](https://support.apple.com/zh-tw/102445)，在「系統設定 → 隱私權與安全性」中選擇「強制打開」。

</details>

### 畫出第一張程式碼圖解

先在本機安裝並設定好 [Codex](https://developers.openai.com/codex/cli/)、[Claude Code](https://docs.anthropic.com/claude/docs/claude-code)、[OpenCode](https://opencode.ai/docs/cli/) 或 [Gemini](https://github.com/google-gemini/gemini-cli) 其中一種工具。

1. 按一下「新增專案」，選擇本機的專案資料夾。
2. 按一下「新增 Agent」旁的箭頭，選擇已安裝的工具。建立後，確認 Agent 頂端的「CleanCode MCP」開關已開啟。
3. 將以下訊息送給 Agent。

```text
請在這個專案中找出一條核心呼叫鏈，在 CleanCode 畫布上畫出它的執行過程。
只畫主要路徑，最多五個步驟。每個步驟都要連結到實際的原始碼檔案和關鍵函式。
```

圖解出現後，選取一個節點，按一下檔名查看實作。想深入了解某個步驟，可以按「追問」，選擇接收問題的 Agent，再按「填入草稿」。確認或修改問題後送出。

### 再試兩個任務

**想把專案跑起來？** 請 Agent 建立第一個工作流程。

```text
請閱讀專案文件和設定，找出安裝相依套件、啟動開發服務及執行測試的指令。
在 CleanCode 畫布上建立對應的終端機，依實際相依關係連線。只建立流程，不執行指令。
```

檢查指令後，按一下起點終端機標題列上的「從這裡執行流程」。畫布會顯示哪些步驟已完成、哪些還在等待。你也可以按 `⌘T`（macOS）或 `Ctrl+T`（Windows、Linux）開啟終端機，手動執行指令。

**本機已有變更？** 請另一個 Agent 獨立審查。

```text
請建立一個新的 Agent，以唯讀方式審查目前工作區中尚未提交的變更。
請它優先找出這些變更可能引入的錯誤，附上檔案位置和重現步驟，再把結果彙整給我。
```

如果 Agent 無法建立協作者，請在「設定 → CleanCode MCP」中確認「新 Agent 預設啟用 CleanCode MCP」和「Agent 協作工具」都已開啟。更多範例請參閱[產品功能與快速上手](./docs/product/feature-guide.md)。

<a id="支援的-agent"></a>

## 🤖 支援的 Agent

CleanCode 會偵測本機安裝的命令列工具。各工具支援的功能有所不同。

| 功能                 | 支援的 Agent                                     |
| -------------------- | ------------------------------------------------ |
| 在畫布上啟動本機 CLI | 共 33 種，完整清單見下方                         |
| 接續先前的對話       | Codex、Claude Code、OpenCode、Gemini、Pi、Hermes |
| 使用 CleanCode MCP   | Codex、Claude Code、OpenCode、Gemini             |

啟用 [CleanCode MCP](./docs/contexts/agent/cleancode-mcp.md) 後，Agent 可以繪製圖解、建立工作流程、管理專案待辦事項，並將任務分派給其他 Agent。工作流程由你啟動。你可以隨時在設定中啟用或停用各類工具，無須重新開始對話。Agent 要求刪除終端機或合併待辦事項時，需要你在提出要求的 Agent 中確認。

部分 Agent 會在回覆完成、等待輸入或需要授權時發出通知。各工具支援的功能詳見 [Agent 與工作階段生命週期](./docs/contexts/agent/agent-session.md#provider-contribution)。

<details>
<summary>查看完整 Agent 清單與相關連結</summary>

CleanCode 以終端為基礎，內建 **33 種 Coding Agent** 的啟動設定，並自動偵測本機已安裝的工具，讓你在目前工作區中使用。

其他命令列 Agent 也可以直接在畫布終端中執行，繼續使用熟悉的工具與設定。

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

**繼續使用熟悉的 Agent，在同一張畫布上協作。**

</details>

## 🧭 設計理念

CleanCode 是一個畫布式智慧代理開發環境（Agentic Development Environment，ADE）。我們希望讓 Agent 負責尋找工具、研究參數和串接指令，同時讓你能隨時接手。舉例來說，Agent 設定好前後端服務後，你可以直接修改連接埠，檢查服務間的相依關係，再把驗證過的流程儲存下來。

## 🛠️ 本機開發與封裝

本機開發需要 Git、Node.js 24 以上版本和 pnpm 10 以上版本。

### 從原始碼執行

```bash
git clone https://github.com/chen-985211/cleancode.git
cd cleancode
pnpm install
pnpm dev
```

### 常用檢查

完成日常修改後，請執行 `pnpm verify:quick`。剛複製儲存庫、還沒有本機變更時，可以指定一個測試檔案進行驗證。

```bash
pnpm verify:quick tests/unit/support/check-max-lines.spec.ts
```

### 在本機封裝應用程式

```bash
# 產生尚未封裝成安裝檔的應用程式，供本機驗證
pnpm package

# 建立目前平台的安裝套件
pnpm dist

# 也可以在對應的作業系統上指定目標平台
pnpm dist:mac
pnpm dist:win
pnpm dist:linux
```

封裝結果會輸出到 `release/`。

## 📚 文件

- [產品功能與快速上手](./docs/product/feature-guide.md)
- [文件中心](./docs/README.md)
- [架構指南](./docs/engineering/architecture.md)
- [上下文地圖](./docs/engineering/context-map.md)
- [UI 契約](./docs/product/ui-contract.md)
- [終端依賴工作流程](./docs/contexts/run/terminal-workflow.md)
- [Agent 與工作階段生命週期](./docs/contexts/agent/agent-session.md)
- [CleanCode 原生 MCP](./docs/contexts/agent/cleancode-mcp.md)
- [開發協作規範](./docs/engineering/development.md)

## 🤝 參與貢獻

歡迎提交 Issue、參與討論及提交 Pull Request。開始前請閱讀[貢獻指南](./CONTRIBUTING.md)與[開發協作規範](./docs/engineering/development.md)。

## 💬 加入社群

歡迎在 [Discord](https://discord.gg/9FvjbrxsS5) 或 QQ 群組分享你的工作流程、提出建議，或交流使用時遇到的問題。

<p align="center">
  <img src="./docs/assets/cleancode-qq-group.png" alt="掃描 QR Code 加入 CleanCode QQ 群組（群組號碼 186885114）" width="320" />
</p>

<p align="center">
  <strong>QQ 群組號碼 186885114</strong>
</p>
