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
  <sub><a href="./README_ZH.md">简体中文</a> · <a href="./README_ZH_TW.md">繁體中文</a> · <strong>English</strong> · <a href="./README_KO.md">한국어</a> · <a href="./README_JA.md">日本語</a></sub>
</p>

<p align="center">
  <strong>Build software with multiple AI agents on one canvas.</strong><br />
  Ask an agent to map a call chain or set up a workflow. Jump from the diagram to the source, review the changes, and run your tests.
</p>

<h3 align="center">
  <a href="https://github.com/chen-985211/cleancode/releases/latest"><ins>Download CleanCode (macOS / Windows / Linux)</ins></a>
</h3>

<p align="center">
  <img src="./docs/assets/cleancode-workbench-zh.png" alt="Codex and Claude Code on the left of the CleanCode canvas, connected terminals in the center, and the project’s to-do list on the right" width="960" />
</p>

<p align="center"><sub>Work with Codex and Claude Code, run terminal workflows, and track project tasks in one workspace.</sub></p>

<p align="center"><strong>▶ Multi-Agent Collaboration Demo (0:39)</strong></p>

https://github.com/user-attachments/assets/9e157258-5604-4da6-83f9-65943c19efc5

<p align="center"><strong>▶ Full demo (2:33, with sound)</strong></p>

https://github.com/user-attachments/assets/cafe373f-97b7-4f8c-b4a4-dfbc88ab26c3

---

<a id="core-features"></a>

## ✨ Core Features

CleanCode is a desktop app that brings [coding agents like Codex and Claude Code](#supported-agents), local terminals, and Git workspaces together on one canvas.

### Follow the code from a diagram

Open this repository in CleanCode and ask an agent to explain how it interacts with the canvas.

> Draw a diagram of CleanCode’s native MCP architecture on the canvas. Trace the calls from agent startup through a single canvas operation. Link each module to the source for its key functions.

<p align="center">
  <a href="./docs/assets/cleancode-diagram-source.png"><img src="./docs/assets/cleancode-diagram-source.png" alt="In a diagram of CleanCode’s MCP architecture, the Agent session service is selected and the editor highlights the endpoint registration code in AgentSessionService.ts" width="960" /></a>
</p>

Select the agent session service (the highlighted node on the left), then click the filename at the bottom left. The editor on the right highlights `registerMcpEndpoint`. Choose **Explore** to see the steps inside the module, or **Ask Agent** to find out why it registers an endpoint at startup.

### Delegate work and review changes

Ask one agent to implement a feature and bring in a second agent to review the changes. In **Source control**, inspect staged and unstaged changes separately and browse the commit history and branch graph. To make a quick edit, open the source in **Files**. CleanCode saves your edits automatically.

### Start with a to-do or a GitHub issue

Keep requirements, links, and screenshots in your project’s to-do list. Drag an item onto an agent to fill in a draft, then review it before sending. You can also create a branch workspace directly from a to-do card.

If your team uses GitHub Issues, open **Tasks** to browse issues and create or open a linked workspace. This integration supports github.com and requires the GitHub CLI (`gh`) to be installed and signed in on your machine.

<p align="center">
  <a href="./docs/assets/cleancode-github-issues-zh.png"><img src="./docs/assets/cleancode-github-issues-zh.png" alt="GitHub issues in the Tasks panel, with search, assignee and label filters, and a column for linked workspaces" width="960" /></a>
</p>

### Work on several changes in parallel

When an urgent fix comes up mid-feature, create a separate workspace with a Git worktree. Each workspace has its own canvas, terminals, and agent sessions. Switching branches within the default workspace keeps the same canvas and sessions.

### Turn commands into a workflow

Ask an agent to build a workflow or connect terminals yourself. Each terminal can run a command, a script, or a non-interactive AI tool. For example, install dependencies, start the frontend and backend in parallel, then run end-to-end tests once both services are ready. Save the workflow as a template or add it to the quick execution bar to run it with a keyboard shortcut.

<details open>
<summary>More ways to use CleanCode · Canvas layout, screenshots, ports, and workspace settings</summary>

| Feature                 | How to use it                                                                                                                                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Organize the canvas     | Select agents, terminals, workflows, and groups to stack them or arrange them in a grid. Use **Organize canvas** to arrange everything at once.                                                                  |
| Annotate screenshots    | Paste a screenshot onto the canvas and double-click it to crop, draw, or outline an area.                                                                                                                        |
| Manage service ports    | Pick a fixed port, set a preferred port, or let CleanCode assign one. If the preferred port is busy, CleanCode finds an available one. The terminal shows the actual address.                                    |
| Set workspace defaults  | Choose the types and number of agents for each project and add terminal, workflow, or group templates. When you create a branch workspace, templates can run automatically or appear in the quick execution bar. |
| Keep a terminal running | Enable **Keep this session running after the app exits** in a regular terminal. Reopen CleanCode to reconnect if the session is still running. Workflows and agent sessions are excluded.                        |

</details>

<a id="quick-start"></a>

## 🚀 Quick Start

### Download and install

Get the package for your platform from [GitHub Releases](https://github.com/chen-985211/cleancode/releases/latest). You can install the app without Node.js or pnpm.

| Platform                        | Download                   |
| ------------------------------- | -------------------------- |
| macOS (Apple Silicon and Intel) | Universal `.dmg` or `.zip` |
| Windows (x64)                   | `.exe` installer           |
| Linux (x64)                     | `.AppImage` or `.deb`      |

> [!IMPORTANT]
> Download only from this repository’s GitHub Releases. Before installing, compare the package’s SHA-256 hash with its entry in `SHA256SUMS.txt` from the same release. See the release page for signing and installation notes.

<details open>
<summary>macOS can’t verify the developer on first launch</summary>

Drag `CleanCode.app` into Applications (`/Applications`) and double-click it. If macOS blocks an unsigned build because it can’t verify the developer, first confirm that the package came from this repository’s GitHub Releases and that its SHA-256 hash matches `SHA256SUMS.txt` from the same release.

Once you’ve verified both, open Terminal and run these commands in order.

```bash
xattr -dr com.apple.quarantine /Applications/CleanCode.app
open /Applications/CleanCode.app
```

The first command removes the download quarantine attribute from CleanCode, bypassing the initial Gatekeeper check for this app. The second opens the app. Keep the full `/Applications/CleanCode.app` path. Never run the first command on the entire Applications folder, your Downloads folder, or your home directory.

You can also follow [Apple’s instructions](https://support.apple.com/en-us/102445) and choose **Open Anyway** in **System Settings → Privacy & Security**.

</details>

### Create your first code diagram

First, install and configure the CLI for [Codex](https://developers.openai.com/codex/cli/), [Claude Code](https://docs.anthropic.com/claude/docs/claude-code), [OpenCode](https://opencode.ai/docs/cli/), or [Gemini](https://github.com/google-gemini/gemini-cli) on your machine.

1. Click **Add project** and select a local project folder.
2. Click the arrow next to **New Agent** and select the tool you installed. Make sure **CleanCode MCP** is on in the agent’s header.
3. Send the agent this prompt.

```text
Pick a key call chain in this project and draw it on the CleanCode canvas.
Show the main path in up to five steps. Link each step to the source file and the function that implements it.
```

Select a node and click the filename to see the implementation. To ask about a step, click **Ask Agent**, choose a recipient, then click **Fill draft**. Review or edit the question before you send it.

### Try two more tasks

**Ready to run the project?** Ask an agent to build your first workflow.

```text
Read the project docs and configuration to find the commands for installing dependencies, starting development services, and running tests.
Create terminals on the CleanCode canvas and connect them according to their dependencies. Set up the workflow without running any commands.
```

Review the commands, then click **Run workflow from here** in the first terminal’s title bar. The canvas shows which steps have finished and which are waiting. To run a command yourself, open a terminal with `⌘T` on macOS or `Ctrl+T` on Windows and Linux.

**Have local changes?** Get an independent review from a second agent.

```text
Create another agent to review the uncommitted changes in this workspace without editing any files.
Ask it to prioritize potential bugs and include file locations and steps to reproduce them. Summarize its findings for me.
```

If your agent can’t create another agent, check that **Enable CleanCode MCP for new Agents** and **Agent collaboration tools** are both on under **Settings → CleanCode MCP**. For more examples, see the [feature guide](./docs/product/feature-guide.md) (in Chinese).

<a id="supported-agents"></a>

## 🤖 Supported Agents

CleanCode detects the command-line tools installed on your machine. The features available depend on the tool.

| Feature                          | Supported agents                                 |
| -------------------------------- | ------------------------------------------------ |
| Launch a local CLI on the canvas | 33 tools, listed below                           |
| Resume a conversation            | Codex, Claude Code, OpenCode, Gemini, Pi, Hermes |
| Use CleanCode MCP                | Codex, Claude Code, OpenCode, Gemini             |

With [CleanCode MCP](./docs/contexts/agent/cleancode-mcp.md) enabled, agents can draw diagrams, build workflows, manage project to-dos, and delegate tasks to other agents. You decide when to run a workflow. You can turn tool categories on or off in Settings without restarting the conversation. If an agent asks to delete a terminal or merge to-dos, review and approve the request in that agent’s panel.

Some agents can notify you when a reply is complete, input is needed, or approval is pending. See [Agent and session lifecycle](./docs/contexts/agent/agent-session.md#provider-contribution) for the capabilities of each integration.

<details>
<summary>See all agents and links to their documentation</summary>

<!-- agent-provider-wall:start -->

CleanCode is built on terminals and includes launch configurations for **33 Coding Agents**, with automatic detection of tools installed on your machine so you can use them in the current workspace.

Other Agents that run from the command line can also run directly in a canvas terminal, using your familiar tools and configuration.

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

**Keep using the Agents you know and collaborate on one canvas.**

<!-- agent-provider-wall:end -->

</details>

## 🧭 Why a canvas?

CleanCode is a canvas-based Agentic Development Environment (ADE). An agent can find the right tools, work out the flags, and connect commands. The canvas lets you take over at any point. Once an agent sets up your frontend and backend, for example, you can change a port, check the dependencies, and save the working setup for next time.

## 🛠️ Local Development and Packaging

To build from source, you’ll need Git, Node.js 24 or later, and pnpm 10 or later.

### Run from source

```bash
git clone https://github.com/chen-985211/cleancode.git
cd cleancode
pnpm install
pnpm dev
```

### Common checks

Run `pnpm verify:quick` after making changes. On a clean checkout, pass a test file to run a specific check.

```bash
pnpm verify:quick tests/unit/support/check-max-lines.spec.ts
```

### Package the app

```bash
# Build an unpacked app for local testing
pnpm package

# Build a distribution package for the current platform
pnpm dist

# Or choose the target explicitly on the corresponding operating system
pnpm dist:mac
pnpm dist:win
pnpm dist:linux
```

Build artifacts go to `release/`.

## 📚 Documentation

- [Product Features and Quick Start](./docs/product/feature-guide.md)
- [Documentation Center](./docs/README.md)
- [Architecture Guide](./docs/engineering/architecture.md)
- [Context Map](./docs/engineering/context-map.md)
- [UI Contract](./docs/product/ui-contract.md)
- [Terminal Dependency Workflows](./docs/contexts/run/terminal-workflow.md)
- [Agent and Session Lifecycle](./docs/contexts/agent/agent-session.md)
- [Native CleanCode MCP](./docs/contexts/agent/cleancode-mcp.md)
- [Development Guidelines](./docs/engineering/development.md)

## 🤝 Contributing

Issues, discussions, and pull requests are welcome. Before you begin, read the [Contributing Guide](./CONTRIBUTING.md) and [Development Guidelines](./docs/engineering/development.md).

## 💬 Join the Community

Join us on [Discord](https://discord.gg/9FvjbrxsS5) or in our QQ group to share workflows, suggest features, and get help.

<p align="center">
  <img src="./docs/assets/cleancode-qq-group.png" alt="Scan to join the CleanCode QQ group (186885114)" width="320" />
</p>

<p align="center">
  <strong>QQ group 186885114</strong>
</p>
