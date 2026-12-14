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
  <sub><a href="./README_ZH.md">简体中文</a> · <a href="./README_ZH_TW.md">繁體中文</a> · <a href="./README.md">English</a> · <strong>한국어</strong> · <a href="./README_JA.md">日本語</a></sub>
</p>

<p align="center">
  <strong>하나의 캔버스에서 여러 AI 에이전트와 함께 개발하세요.</strong><br />
  에이전트에게 코드 호출 관계를 그리거나 워크플로를 구성해 달라고 요청하세요. 다이어그램에서 소스 코드로 바로 이동해 변경 사항을 확인하고 테스트를 실행할 수 있습니다.
</p>

<h3 align="center">
  <a href="https://github.com/chen-985211/cleancode/releases/latest"><ins>CleanCode 다운로드 (macOS / Windows / Linux)</ins></a>
</h3>

<p align="center">
  <img src="./docs/assets/cleancode-workbench-zh.png" alt="CleanCode 캔버스 왼쪽에 Codex와 Claude Code, 가운데에 연결된 터미널, 오른쪽에 펼쳐진 프로젝트 할 일 목록이 보이는 화면" width="960" />
</p>

<p align="center"><sub>같은 작업 공간에서 Codex와 Claude Code를 사용하고 터미널 워크플로를 실행하면서 프로젝트의 할 일을 확인할 수 있습니다.</sub></p>

<p align="center"><strong>▶ 다중 Agent 협업 데모 (0:39)</strong></p>

https://github.com/user-attachments/assets/9e157258-5604-4da6-83f9-65943c19efc5

<p align="center"><strong>▶ 전체 데모 (2:33, 소리 포함)</strong></p>

https://github.com/user-attachments/assets/cafe373f-97b7-4f8c-b4a4-dfbc88ab26c3

---

<a id="core-features"></a>

## ✨ 주요 기능

CleanCode는 내 컴퓨터에서 사용하는 [Codex, Claude Code 등의 코딩 에이전트](#지원하는-에이전트)와 터미널, Git 작업 공간을 하나의 캔버스에 모아 주는 데스크톱 앱입니다.

스크린샷은 중국어 간체 화면이며, 본문의 버튼 이름은 영어 UI를 기준으로 합니다.

### 다이어그램으로 코드 흐름 이해하기

CleanCode에서 이 저장소를 열고 에이전트에게 자신이 어떻게 캔버스를 조작하는지 설명해 달라고 해 보세요.

> CleanCode의 네이티브 MCP 아키텍처를 캔버스에 그려 줘. 에이전트를 시작한 뒤 캔버스 작업 하나를 실행하기까지 어떤 모듈을 거치는지 표시하고, 주요 함수의 소스 코드도 연결해 줘.

<p align="center">
  <a href="./docs/assets/cleancode-diagram-source.png"><img src="./docs/assets/cleancode-diagram-source.png" alt="CleanCode MCP 아키텍처에서 에이전트 세션 서비스를 선택하자 오른쪽 편집기에 AgentSessionService.ts의 엔드포인트 등록 코드가 강조된 화면" width="960" /></a>
</p>

다이어그램 왼쪽에서 에이전트 세션 서비스(화면의 ‘Agent 会话服务’)를 선택하고 왼쪽 아래의 파일 이름을 클릭하면 오른쪽에 `registerMcpEndpoint`의 구현 코드가 강조됩니다. **Explore**를 눌러 세부 단계를 살펴보거나 **Ask Agent**를 눌러 시작할 때 엔드포인트를 등록하는 이유를 물어보세요.

### 작업을 나누고 변경 사항 검토하기

한 에이전트에게 기능 구현을 맡긴 뒤, 다른 에이전트를 만들어 변경 사항을 검토하고 발견한 문제를 알려 달라고 요청하세요. **Source control**에서 스테이징한 변경 사항과 아직 스테이징하지 않은 변경 사항을 따로 확인하고 커밋 기록과 브랜치 그래프를 살펴볼 수 있습니다. 직접 수정하려면 **Files**에서 소스 코드를 여세요. 편집 내용은 자동으로 저장됩니다.

### 할 일이나 GitHub 이슈에서 시작하기

요구 사항, 링크, 스크린샷을 프로젝트 할 일 목록에 기록하세요. 할 일을 에이전트로 드래그하면 입력란에 내용이 채워집니다. 내용을 확인한 후 전송하세요. 할 일 카드에서 바로 브랜치 작업 공간을 만들 수도 있습니다.

GitHub Issues로 작업을 관리한다면 **Tasks**에서 이슈를 찾아 연결된 작업 공간을 만들거나 열 수 있습니다. 현재 github.com을 지원하며, 컴퓨터에 GitHub CLI(`gh`)를 설치하고 로그인해야 합니다.

<p align="center">
  <a href="./docs/assets/cleancode-github-issues-zh.png"><img src="./docs/assets/cleancode-github-issues-zh.png" alt="검색창과 담당자 및 레이블 필터, 연결된 작업 공간 열이 표시된 Tasks 패널의 GitHub 이슈 목록" width="960" /></a>
</p>

### 여러 작업을 동시에 진행하기

새 기능을 개발하다가 긴급한 수정 요청이 들어오면 Git worktree로 별도의 작업 공간을 만드세요. 작업 공간마다 캔버스와 터미널, 에이전트 세션이 독립적으로 유지됩니다. 기본 작업 공간 안에서 Git 브랜치만 전환할 때는 기존 캔버스와 세션이 그대로 유지됩니다.

### 자주 쓰는 명령을 워크플로로 연결하기

에이전트에게 워크플로 구성을 맡기거나 직접 터미널을 연결하세요. 각 터미널은 명령, 스크립트, 비대화형 AI 도구를 실행할 수 있습니다. 예를 들어 의존성 설치가 끝나면 프런트엔드와 백엔드를 동시에 시작하고, 두 서비스가 모두 준비되면 E2E 테스트를 실행하도록 구성할 수 있습니다. 실행을 확인한 워크플로는 템플릿으로 저장하거나 빠른 실행 모음에 추가해 다음에 단축키로 실행하세요.

<details open>
<summary>더 많은 활용법 · 캔버스 정리, 스크린샷에 표시하기, 포트 관리, 작업 공간 설정</summary>

| 기능                | 사용 방법                                                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 캔버스 정리         | 에이전트, 터미널, 워크플로, 그룹을 드래그해 범위로 선택한 뒤 겹쳐 놓거나 격자로 배치하세요. **Organize canvas**로 한 번에 정리할 수도 있습니다.                                         |
| 스크린샷에 표시하기 | 캔버스에 붙여 넣은 이미지를 더블 클릭하면 자르거나 펜으로 표시하고 사각형으로 특정 영역을 강조할 수 있습니다.                                                                           |
| 서비스 포트 관리    | 고정 포트, 선호 포트, 자동 할당 중에서 선택하세요. 선호 포트가 사용 중이면 빈 포트로 자동 전환되고 실제 주소가 터미널에 표시됩니다.                                                     |
| 작업 공간 기본 설정 | 프로젝트별로 에이전트 종류와 수를 지정하고 터미널, 워크플로, 그룹 템플릿을 추가하세요. 브랜치 작업 공간을 만들 때 템플릿을 자동 실행하거나 빠른 실행 모음에 추가할 수 있습니다.         |
| 터미널 세션 유지    | 일반 터미널에서 **Keep this session running after the app exits**를 켜면 앱을 다시 열 때 실행 중인 세션에 다시 연결할 수 있습니다. 워크플로와 에이전트에는 이 옵션이 적용되지 않습니다. |

</details>

<a id="quick-start"></a>

## 🚀 빠른 시작

### 다운로드 및 설치

[GitHub Releases](https://github.com/chen-985211/cleancode/releases/latest)에서 운영체제에 맞는 설치 파일을 받으세요. 설치 파일을 사용하는 경우 Node.js와 pnpm은 필요하지 않습니다.

| 플랫폼                        | 다운로드 파일               |
| ----------------------------- | --------------------------- |
| macOS(Apple Silicon 및 Intel) | 유니버설 `.dmg` 또는 `.zip` |
| Windows(x64)                  | `.exe` 설치 프로그램        |
| Linux(x64)                    | `.AppImage` 또는 `.deb`     |

> [!IMPORTANT]
> 이 저장소의 GitHub Releases에서만 다운로드하세요. 설치하기 전에 다운로드한 파일의 SHA-256 해시가 같은 릴리스의 `SHA256SUMS.txt`에 적힌 값과 일치하는지 확인하세요. 서명 여부와 설치 방법은 해당 릴리스 페이지에서 확인할 수 있습니다.

<details open>
<summary>macOS에서 처음 실행할 때 개발자를 확인할 수 없다는 메시지가 표시되는 경우</summary>

`CleanCode.app`을 응용 프로그램 폴더(`/Applications`)로 드래그한 뒤 더블 클릭하세요. 서명되지 않은 앱의 개발자를 확인할 수 없어 macOS가 실행을 차단한다면 이 저장소의 GitHub Releases에서 파일을 받았는지, SHA-256 해시가 같은 릴리스의 `SHA256SUMS.txt`와 일치하는지 먼저 확인하세요.

두 가지를 모두 확인한 뒤 터미널을 열고 다음 두 명령을 순서대로 실행하세요.

```bash
xattr -dr com.apple.quarantine /Applications/CleanCode.app
open /Applications/CleanCode.app
```

첫 번째 명령은 CleanCode의 다운로드 격리 속성을 제거해 이 앱에 대한 Gatekeeper의 최초 검사를 건너뜁니다. 두 번째 명령은 앱을 실행합니다. `/Applications/CleanCode.app` 경로를 그대로 사용하세요. 응용 프로그램 폴더 전체나 다운로드 폴더, 홈 폴더를 대상으로 첫 번째 명령을 실행하지 마세요.

[Apple 공식 안내](https://support.apple.com/ko-kr/102445)에 따라 **시스템 설정 → 개인정보 보호 및 보안**에서 **그래도 열기**를 선택할 수도 있습니다.

</details>

### 첫 코드 다이어그램 그리기

먼저 컴퓨터에 [Codex](https://developers.openai.com/codex/cli/), [Claude Code](https://docs.anthropic.com/claude/docs/claude-code), [OpenCode](https://opencode.ai/docs/cli/), [Gemini](https://github.com/google-gemini/gemini-cli) 중 하나를 설치하고 설정하세요.

1. **Add project**를 클릭하고 로컬 프로젝트 폴더를 선택하세요.
2. **New Agent** 옆 화살표를 클릭하고 설치한 도구를 선택하세요. 에이전트가 생성되면 상단의 **CleanCode MCP** 스위치가 켜져 있는지 확인하세요.
3. 에이전트에게 다음 메시지를 보내세요.

```text
이 프로젝트에서 핵심 호출 경로 하나를 찾아 CleanCode 캔버스에 실행 흐름을 그려 줘.
주요 경로만 다섯 단계 이내로 보여 주고, 각 단계를 실제 소스 파일과 핵심 함수에 연결해 줘.
```

다이어그램에서 노드를 선택하고 파일 이름을 클릭하면 구현 코드를 볼 수 있습니다. 특정 단계에 관해 더 알아보려면 **Ask Agent**를 클릭해 질문을 받을 에이전트를 선택하고 **Fill draft**를 누르세요. 질문 초안을 확인하거나 수정한 뒤 전송하세요.

### 두 가지 작업 더 해 보기

**프로젝트를 실행하고 싶으신가요?** 에이전트에게 첫 워크플로를 만들어 달라고 해 보세요.

```text
프로젝트 문서와 설정을 읽고 의존성 설치, 개발 서비스 시작, 테스트 실행에 필요한 명령을 찾아 줘.
CleanCode 캔버스에 터미널을 만들고 실제 의존 관계에 따라 연결해 줘. 명령은 실행하지 말고 워크플로만 만들어 줘.
```

명령을 검토한 뒤 시작 터미널의 제목 표시줄에서 **Run workflow from here**를 클릭하세요. 캔버스에서 어떤 단계가 완료됐고 어떤 단계가 대기 중인지 확인할 수 있습니다. macOS에서는 `⌘T`, Windows와 Linux에서는 `Ctrl+T`로 터미널을 열어 명령을 직접 실행할 수도 있습니다.

**로컬에 변경 사항이 있나요?** 다른 에이전트에게 독립적으로 검토해 달라고 해 보세요.

```text
새 에이전트를 만들어 현재 작업 공간에서 아직 커밋하지 않은 변경 사항을 읽기 전용으로 검토하게 해 줘.
변경으로 생길 수 있는 버그를 우선으로 보고, 파일 위치와 재현 조건을 함께 알려 달라고 해 줘. 검토 결과를 요약해서 알려 줘.
```

에이전트가 다른 에이전트를 만들 수 없다면 **Settings → CleanCode MCP**에서 **Enable CleanCode MCP for new Agents**와 **Agent collaboration tools**가 모두 켜져 있는지 확인하세요. 더 많은 예시는 [기능 안내서](./docs/product/feature-guide.md)(중국어)를 참고하세요.

<a id="지원하는-에이전트"></a>

## 🤖 지원하는 에이전트

CleanCode는 컴퓨터에 설치된 명령줄 도구를 자동으로 감지합니다. 사용할 수 있는 기능은 도구마다 다릅니다.

| 기능                     | 지원하는 에이전트                                |
| ------------------------ | ------------------------------------------------ |
| 캔버스에서 로컬 CLI 실행 | 아래 목록의 33종                                 |
| 이전 대화 이어가기       | Codex, Claude Code, OpenCode, Gemini, Pi, Hermes |
| CleanCode MCP 사용       | Codex, Claude Code, OpenCode, Gemini             |

[CleanCode MCP](./docs/contexts/agent/cleancode-mcp.md)를 켜면 에이전트가 다이어그램을 그리고 워크플로를 구성하며, 프로젝트의 할 일을 관리하고 다른 에이전트에게 작업을 맡길 수 있습니다. 워크플로는 사용자가 직접 시작합니다. 대화를 다시 시작하지 않고도 설정에서 도구를 종류별로 켜거나 끌 수 있습니다. 터미널 삭제나 할 일 병합을 요청하면 해당 에이전트에서 직접 승인해야 합니다.

일부 에이전트는 응답을 마쳤거나 입력 또는 승인이 필요할 때 알림을 보냅니다. 도구별 지원 범위는 [에이전트 및 세션 수명 주기](./docs/contexts/agent/agent-session.md#provider-contribution)에서 확인하세요.

<details>
<summary>전체 에이전트 목록 및 관련 링크 보기</summary>

CleanCode는 터미널을 기반으로 **33종의 Coding Agent** 실행 설정을 제공하며, 컴퓨터에 설치된 도구를 자동으로 감지해 현재 작업 공간에서 사용할 수 있게 합니다.

다른 명령줄 Agent도 익숙한 도구와 설정을 사용하여 캔버스 터미널에서 직접 실행할 수 있습니다.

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

**익숙한 Agent를 계속 사용하며 하나의 캔버스에서 협업하세요.**

</details>

## 🧭 설계 철학

CleanCode는 캔버스 기반 에이전트 개발 환경(Agentic Development Environment, ADE)입니다. 도구를 찾고 옵션을 조사하고 명령을 연결하는 일은 에이전트에게 맡기고, 필요할 때 언제든 직접 작업할 수 있도록 설계했습니다. 예를 들어 에이전트가 프런트엔드와 백엔드를 구성한 뒤 포트를 직접 바꾸고 서비스 간 의존 관계를 확인한 다음, 정상 작동하는 워크플로를 저장해 둘 수 있습니다.

## 🛠️ 로컬 개발 및 패키징

로컬 개발에는 Git, Node.js 24 이상, pnpm 10 이상이 필요합니다.

### 소스에서 실행하기

```bash
git clone https://github.com/chen-985211/cleancode.git
cd cleancode
pnpm install
pnpm dev
```

### 변경 사항 검사

수정 후에는 `pnpm verify:quick`을 실행하세요. 저장소를 막 복제해 로컬 변경 사항이 없어도 테스트 파일을 지정해 검증할 수 있습니다.

```bash
pnpm verify:quick tests/unit/support/check-max-lines.spec.ts
```

### 로컬 패키지 만들기

```bash
# 로컬 검증을 위해 설치 파일로 묶기 전의 앱 생성
pnpm package

# 현재 플랫폼용 배포 패키지 생성
pnpm dist

# 각 운영체제에서 대상 플랫폼을 직접 지정할 수도 있습니다
pnpm dist:mac
pnpm dist:win
pnpm dist:linux
```

빌드 결과물은 `release/`에 저장됩니다.

## 📚 문서

- [제품 기능 및 빠른 시작](./docs/product/feature-guide.md)
- [문서 센터](./docs/README.md)
- [아키텍처 가이드](./docs/engineering/architecture.md)
- [컨텍스트 맵](./docs/engineering/context-map.md)
- [UI 계약](./docs/product/ui-contract.md)
- [터미널 의존성 워크플로](./docs/contexts/run/terminal-workflow.md)
- [Agent 및 세션 생명주기](./docs/contexts/agent/agent-session.md)
- [CleanCode 네이티브 MCP](./docs/contexts/agent/cleancode-mcp.md)
- [개발 협업 지침](./docs/engineering/development.md)

## 🤝 기여하기

Issue, 토론과 Pull Request를 환영합니다. 시작하기 전에 [기여 가이드](./CONTRIBUTING.md)와 [개발 협업 지침](./docs/engineering/development.md)을 읽어 주세요.

## 💬 커뮤니티 참여

[Discord](https://discord.gg/9FvjbrxsS5) 또는 QQ 그룹에서 워크플로를 공유하고 기능을 제안하거나 사용 중 궁금한 점을 물어보세요.

<p align="center">
  <img src="./docs/assets/cleancode-qq-group.png" alt="CleanCode QQ 그룹(186885114) 참여용 QR 코드" width="320" />
</p>

<p align="center">
  <strong>QQ 그룹 번호 186885114</strong>
</p>
