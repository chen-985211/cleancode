<h1 align="center">
  <img src="./public/app-icon.png" alt="CleanCode" width="96" valign="middle" /> CleanCode
</h1>

<p align="center">
  <a href="https://github.com/chen-985211/cleancode/releases/latest"><img src="https://img.shields.io/github/v/release/chen-985211/cleancode?display_name=tag&amp;style=flat&amp;label=download&amp;labelColor=555555&amp;color=CB3837&amp;logo=github&amp;logoColor=white" alt="Download latest release" /></a>
  <a href="./docs/contexts/agent/cleancode-mcp.md"><img src="https://img.shields.io/badge/MCP-native%20tools-6366D8.svg?style=flat&amp;labelColor=555555" alt="Native CleanCode MCP tools" /></a>
  <a href="#核心特性"><img src="https://img.shields.io/badge/workflow-automation-238636.svg?style=flat&amp;labelColor=555555" alt="Workflow automation" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-F4C430.svg?style=flat&amp;labelColor=555555" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="#快速开始"><img src="https://img.shields.io/badge/macOS-000000?style=flat&amp;logo=apple&amp;logoColor=white" alt="macOS" /></a>
  <a href="#快速开始"><img src="https://img.shields.io/badge/Windows-0078D6?style=flat" alt="Windows" /></a>
  <a href="#快速开始"><img src="https://img.shields.io/badge/Linux-FCC624?style=flat&amp;logo=linux&amp;logoColor=black" alt="Linux" /></a>
  <a href="https://discord.gg/9FvjbrxsS5"><img src="https://img.shields.io/badge/Discord-5865F2.svg?style=flat&amp;logo=discord&amp;logoColor=white&amp;labelColor=5865F2" alt="Discord" /></a>
</p>

<p align="center">
  <sub><strong>简体中文</strong> · <a href="./README_ZH_TW.md">繁體中文</a> · <a href="./README.md">English</a> · <a href="./README_KO.md">한국어</a> · <a href="./README_JA.md">日本語</a></sub>
</p>

<p align="center">
  <strong>在一张画布上，与多个 AI Agent 一起开发。</strong><br />
  让 Agent 画出代码的调用关系、搭建工作流。你可以从图中跳到源码，检查改动，再运行测试。
</p>

<h3 align="center">
  <a href="https://github.com/chen-985211/cleancode/releases/latest"><ins>下载 CleanCode（macOS / Windows / Linux）</ins></a>
</h3>

<p align="center">
  <img src="./docs/assets/cleancode-workbench-zh.png" alt="CleanCode 画布左侧是 Codex 和 Claude Code，中间是相互连接的终端，右侧展开了项目待办清单" width="960" />
</p>

<p align="center"><sub>在同一个工作区使用 Codex 和 Claude Code，运行终端工作流，查看项目待办。</sub></p>

<p align="center"><strong>▶ 多 Agent 协作演示（0:39）</strong></p>

https://github.com/user-attachments/assets/9e157258-5604-4da6-83f9-65943c19efc5

<p align="center"><strong>▶ 完整演示（2:33，含声音）</strong></p>

https://github.com/user-attachments/assets/cafe373f-97b7-4f8c-b4a4-dfbc88ab26c3

---

<a id="核心特性"></a>

## ✨ 核心特性

CleanCode 是一款桌面开发工具，把你在本机使用的 [Codex、Claude Code 等编程 Agent](#支持的-agent)、终端和 Git 工作区放在同一张画布上。

### 从一张图读懂代码

在 CleanCode 里打开这个仓库，试着让 Agent 解释它自己是怎么操作画布的。

> 请在画布上画出 CleanCode 原生 MCP 的架构图。从启动 Agent 到执行一次画布操作，标出调用经过的模块，并关联关键函数的源码。

<p align="center">
  <a href="./docs/assets/cleancode-diagram-source.png"><img src="./docs/assets/cleancode-diagram-source.png" alt="CleanCode 原生 MCP 架构图中选中了「Agent 会话服务」，右侧编辑器高亮显示 AgentSessionService.ts 中注册 MCP 端点的代码" width="960" /></a>
</p>

在画布上选中「Agent 会话服务」，点击左下角的文件名，右侧就会高亮显示 `registerMcpEndpoint` 的实现。点「展开」可以查看内部步骤，也可以点「追问」，问问 Agent 为什么要在启动时注册端点。

### 分配任务，检查改动

让一个 Agent 实现功能，再请它创建另一个 Agent 审查改动、反馈问题。你可以在「源代码管理」里分别查看已暂存和未暂存的改动，浏览提交历史和分支图。想亲手改几行？从「文件」面板打开源码，编辑后会自动保存。

### 从待办或 GitHub Issue 开始

把需求、链接和截图记在项目待办里。将待办拖到 Agent 上，内容会填入输入框，确认后再发送。你也可以从待办卡片直接创建分支工作区。

如果项目用 GitHub Issues 管理需求，在「任务」面板里就能浏览 Issue，创建或打开关联的工作区。此功能目前支持 github.com，需要在本机安装并登录 GitHub CLI（`gh`）。

<p align="center">
  <a href="./docs/assets/cleancode-github-issues-zh.png"><img src="./docs/assets/cleancode-github-issues-zh.png" alt="CleanCode「任务」面板中的 GitHub Issues 列表，可搜索问题、按负责人和标签筛选，并查看关联的工作区" width="960" /></a>
</p>

### 同时开发多个需求

开发新功能时遇到紧急修复，可以用 Git worktree 单独开一个工作区。两个工作区各有自己的画布、终端和 Agent 会话。在默认工作区内切换 Git 分支时，仍会保留原来的画布和会话。

### 把常用命令连成工作流

让 Agent 搭好流程，或自己在终端之间连线。每个终端都可以运行命令、脚本或非交互式 AI 工具。比如，安装依赖成功后并行启动前端和后端，等两个服务都就绪再跑端到端测试。跑通后，把流程收藏为模板，或加入快捷执行栏，下次用快捷键启动。

<details open>
<summary>更多用法 · 画布整理、图片标注、端口管理与工作区设置</summary>

| 功能           | 用法                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 整理画布       | 框选 Agent、终端、流程和组合，堆叠或按网格排列。也可以用「整理画布」一次排好。                                           |
| 标注截图       | 把截图粘贴到画布，双击即可裁剪、用画笔标注或画框圈出问题。                                                               |
| 管理服务端口   | 选择固定端口、首选端口或自动分配。首选端口被占用时会自动换用其他端口，终端会显示实际地址。                               |
| 工作区默认内容 | 为项目选好 Agent 类型和数量，添加终端、流程或组合模板。新建分支工作区时，可让模板自动运行或加入快捷执行栏。              |
| 保留终端会话   | 为普通终端开启「应用退出后继续运行此会话」，下次打开 CleanCode 时可继续使用仍在运行的会话。工作流和 Agent 不支持此选项。 |

</details>

<a id="快速开始"></a>

## 🚀 快速开始

### 下载并安装

从 [GitHub Releases](https://github.com/chen-985211/cleancode/releases/latest) 下载适合你系统的安装包。使用安装包无需安装 Node.js 或 pnpm。

| 平台                            | 下载文件                |
| ------------------------------- | ----------------------- |
| macOS（Apple Silicon 和 Intel） | 通用版 `.dmg` 或 `.zip` |
| Windows（x64）                  | `.exe` 安装程序         |
| Linux（x64）                    | `.AppImage` 或 `.deb`   |

> [!IMPORTANT]
> 请只从本仓库的 GitHub Releases 下载。安装前，用同一版本的 `SHA256SUMS.txt` 核对安装包的 SHA-256 校验值。签名情况和安装说明请查看对应的发布页。

<details open>
<summary>macOS 首次打开时提示无法验证开发者</summary>

把 `CleanCode.app` 拖入「应用程序」文件夹（`/Applications`），双击打开。如果 macOS 因无法验证开发者而阻止未签名版本首次启动，请先确认安装包来自本仓库的 GitHub Releases，且 SHA-256 校验值与同一版本的 `SHA256SUMS.txt` 一致。

确认无误后，打开「终端」，依次运行以下两行命令。

```bash
xattr -dr com.apple.quarantine /Applications/CleanCode.app
open /Applications/CleanCode.app
```

第一行移除 CleanCode 的下载隔离标记，跳过该应用的首次 Gatekeeper 检查。第二行启动应用。请保留完整的 `/Applications/CleanCode.app` 路径，切勿对整个「应用程序」文件夹、下载目录或个人主目录运行第一条命令。

也可以按照 [Apple 官方说明](https://support.apple.com/zh-cn/102445)，在「系统设置 → 隐私与安全性」中选择「仍要打开」。

</details>

### 画出第一张代码图解

先在本机安装并配置好 [Codex](https://developers.openai.com/codex/cli/)、[Claude Code](https://docs.anthropic.com/claude/docs/claude-code)、[OpenCode](https://opencode.ai/docs/cli/) 或 [Gemini](https://github.com/google-gemini/gemini-cli) 中的任意一种。

1. 点击「添加项目」，选择一个本地项目目录。
2. 点击「新建 Agent」旁的箭头，选择已安装的工具。创建后，确认 Agent 顶部的「CleanCode MCP」开关已打开。
3. 把下面这段话发给 Agent。

```text
请在这个项目里找一条核心调用链，在 CleanCode 画布上画出它的执行过程。
只画主路径，最多五步。为每一步关联实际的源码文件和关键函数。
```

图解出现后，选中一个节点，点击文件名查看实现。想深入了解某一步，点「追问」，选择接收问题的 Agent，再点「填入草稿」。检查或修改问题后发送。

### 再试两个任务

**想把项目跑起来？** 让 Agent 搭建第一条工作流。

```text
请阅读项目文档和配置，找出安装依赖、启动开发服务和运行测试的命令。
在 CleanCode 画布上创建相应的终端，按实际依赖连线。只搭建流程，不执行命令。
```

检查命令后，点击起点终端标题栏上的「从此处运行流程」。画布会显示哪些步骤已完成，哪些还在等待。你也可以按 `⌘T`（macOS）或 `Ctrl+T`（Windows、Linux）新建终端，手动运行命令。

**已有本地改动？** 试试让另一个 Agent 做一次独立审查。

```text
请创建一个新的 Agent，让它只读审查当前工作区中尚未提交的改动。
请它优先找出可能引入的缺陷，附上文件位置和复现条件，再把结果汇总给我。
```

如果 Agent 无法创建协作者，请在「设置 → CleanCode MCP」中检查「新 Agent 默认启用 CleanCode MCP」和「Agent 协作工具」是否已开启。更多示例见[产品功能与快速上手](./docs/product/feature-guide.md)。

<a id="支持的-agent"></a>

## 🤖 支持的 Agent

CleanCode 会检测你在本机安装的命令行工具。不同工具支持的功能有所区别。

| 功能                 | 支持的 Agent                                     |
| -------------------- | ------------------------------------------------ |
| 在画布上启动本机 CLI | 33 种，完整列表见下方                            |
| 恢复已有对话         | Codex、Claude Code、OpenCode、Gemini、Pi、Hermes |
| 使用 CleanCode MCP   | Codex、Claude Code、OpenCode、Gemini             |

开启 [CleanCode MCP](./docs/contexts/agent/cleancode-mcp.md) 后，Agent 可以绘制图解、搭建工作流、管理项目待办，以及给其他 Agent 分派任务。工作流由你启动。你可以在设置里随时启用或停用各类工具，无需重开对话。Agent 请求删除终端或合并待办时，需要你在发起请求的 Agent 内确认。

部分 Agent 还会在回复完成、等待输入或需要授权时发送通知。各工具的具体能力见 [Agent 与会话生命周期](./docs/contexts/agent/agent-session.md#provider-contribution)。

<details>
<summary>查看完整 Agent 列表与相关链接</summary>

<!-- agent-provider-wall:start -->

CleanCode 以终端为基础，内置 **33 种 Coding Agent** 的启动配置，可自动检测本机已安装的工具，方便在当前工作区使用。

其他可通过命令行启动的 Agent，也可以直接在画布终端中运行，继续使用你熟悉的工具和配置。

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

**继续使用你熟悉的 Agent，在同一张画布上协同工作。**

<!-- agent-provider-wall:end -->

</details>

## 🧭 设计理念

CleanCode 是一个画布式智能体开发环境（Agentic Development Environment，ADE）。我们希望把查找工具、研究参数、串联命令的工作交给 Agent，同时让你能随时接手。比如，Agent 搭好前后端服务后，你可以直接改一个端口，检查服务间的依赖，再把跑通的流程保存下来。

## 🛠️ 本地开发与打包

本地开发需要 Git、Node.js 24 或更高版本，以及 pnpm 10 或更高版本。

### 从源码运行

```bash
git clone https://github.com/chen-985211/cleancode.git
cd cleancode
pnpm install
pnpm dev
```

### 常用检查

日常改动完成后运行 `pnpm verify:quick`。刚克隆项目、还没有本地改动时，可以指定一个测试文件进行验证。

```bash
pnpm verify:quick tests/unit/support/check-max-lines.spec.ts
```

### 本地打包

```bash
# 生成未封装为安装包的应用，用于本地验证
pnpm package

# 当前平台的发行安装包
pnpm dist

# 也可以在对应操作系统上显式选择平台
pnpm dist:mac
pnpm dist:win
pnpm dist:linux
```

打包产物输出到 `release/`。

## 📚 文档

- [产品功能与快速上手](./docs/product/feature-guide.md)
- [文档中心](./docs/README.md)
- [架构文档](./docs/engineering/architecture.md)
- [上下文地图](./docs/engineering/context-map.md)
- [UI 契约](./docs/product/ui-contract.md)
- [终端依赖工作流](./docs/contexts/run/terminal-workflow.md)
- [Agent 与会话生命周期](./docs/contexts/agent/agent-session.md)
- [CleanCode 原生 MCP](./docs/contexts/agent/cleancode-mcp.md)
- [开发协作规范](./docs/engineering/development.md)

## 🤝 参与贡献

欢迎提交 Issue、讨论和 Pull Request。开始前请阅读 [贡献指南](./CONTRIBUTING.md) 与 [开发协作规范](./docs/engineering/development.md)。

## 💬 加入社区

欢迎在 [Discord](https://discord.gg/9FvjbrxsS5) 或 QQ 群分享你的工作流、提出建议，或交流使用中遇到的问题。

<p align="center">
  <img src="./docs/assets/cleancode-qq-group.png" alt="扫码加入 CleanCode 社区（群号：186885114）" width="320" />
</p>

<p align="center">
  <strong>QQ 群号：186885114</strong>
</p>
