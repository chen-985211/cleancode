# 原生 Agent 协作兼容性与验证

[原生 MCP](cleancode-mcp.md)定义协作协议与消息状态。这里记录厂商 CLI 的接口条件、平台限制和复现方法。上游发布某个接口只能说明该接口存在。完整协作还取决于实际启动的 CLI、模型、平台和权限。

## 真实 CLI 验证范围

| 工具        | macOS                                                                                                                                 | Linux  | Windows                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------- |
| Codex       | 0.153.4 双向协作和手动空闲收发通过。0.149.0 配合 `gpt-5.5` 通过新建及恢复后的空闲收发，忙碌场景未完整通过。0.162.1 只验证启动和清理。 | 未实测 | 未实测，含真实 AF_UNIX |
| Claude Code | 2.1.261 双向协作通过。2.1.139 观察到唤醒、领取和确认，未完成关联回复。2.1.263 只验证部分启动、MCP 和身份上报。                        | 未实测 | 未实测                 |
| OpenCode    | 1.18.21 新建及恢复后的空闲收发通过，含手动创建。忙碌场景未完整通过。                                                                  | 未实测 | 未实测                 |

- 2026-09-06 在 macOS 验证**双向协作**。使用 Codex 0.153.4 和 Claude Code 2.1.261 验证发现、发送、等待与关联回复，未向 PTY 注入协作消息。
- macOS 26.5.2 arm64 的**单端空闲测试**使用真实 CLI、PTY、生产 MCP 和受控同伴，检查确认后没有重复调用。完整 Electron 操作和模型主动调用 `create_agent` 需单独验证。Codex 0.149.0 使用 `gpt-6-astra` 时被服务端拒绝。Claude Code 2.1.139 的回复问题尚未定位，需在模型服务可用时复测。
- macOS arm64 上的 Codex 0.162.1 仅做**启动验证**，覆盖独立 socket 目录、正式 proxy 握手、TUI `--help` 退出与清理。模型回合、Windows 10 和真实 0.160.0 仍待验证。

未实测的组合保留为待验证。升级或适配变化后按场景更新证据，不能从其他版本、系统或模拟 CLI 推断通过或不支持。

## 上游版本与 CleanCode 实现边界

| 工具        | 上游接口                                                                                                  | CleanCode 使用条件                                                                                                                         |
| ----------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Codex       | `queue` 在 0.149.0 发布，同版含 remote TUI、Unix listener、proxy、thread queue 和 Windows UDS 实现。      | 按能力启用。探测 queue 的 thread/message/remote、app-server listen/unix、TUI remote 与 proxy sock，验证 WebSocket 握手和正式 thread 身份。 |
| Claude Code | FileChanged 在 2.1.83 发布，Hook exec-form args 在 2.1.139 发布。该版已有 asyncRewake，其首发版本未核实。 | Hook 依赖参数数组。低于 2.1.139 返回 `upgrade_required`。版本未知时不直接禁用，通过 SessionStart 和认证 Hook 检查。                        |
| OpenCode    | 从 1.0.110 到 1.0.111 新增 `prompt_async` 路由。1.0.111 的真实启动和恢复仍待验证。                        | 按能力启用。原生插件检查 get、messages、status 和 promptAsync，缺失时报告 `pull_only`。                                                    |

### 上游依据

- Codex [0.149.0 发布记录](https://github.com/openai/codex/releases/tag/rust-v0.149.0)、[queue 实现](https://github.com/openai/codex/blob/rust-v0.149.0/codex-rs/tui/src/session_queue_commands.rs)、[CLI remote/proxy 参数](https://github.com/openai/codex/blob/rust-v0.149.0/codex-rs/cli/src/main.rs)、[Unix WebSocket listener](https://github.com/openai/codex/blob/rust-v0.149.0/codex-rs/app-server-transport/src/transport/unix_socket.rs)、[Windows uds_windows bind/connect](https://github.com/openai/codex/blob/rust-v0.149.0/codex-rs/uds/src/lib.rs)。本次核对 tag 对应 commit `758ef40f50c1a458425c7cfbf1eb12cbc07af0b0`。
- Claude [官方 CHANGELOG](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md)的 2.1.83、2.1.139 章节；[Hook 文档](https://code.claude.com/docs/en/hooks)的 exec form、FileChanged、asyncRewake。官方 2.1.139 发行包的 Hook schema/描述包含 asyncRewake；其发布平台包含 Darwin、Linux、Windows。仅有平台发行包不证明 Hook 场景已实测。
- OpenCode [1.0.110 server](https://github.com/anomalyco/opencode/blob/v1.0.110/packages/opencode/src/server/server.ts)、[1.0.111 server](https://github.com/anomalyco/opencode/blob/v1.0.111/packages/opencode/src/server/server.ts)、[引入 prompt_async 的提交](https://github.com/anomalyco/opencode/commit/b1aaa8570eabbec4ad0aafd988ebdd0b33f26f26)、[正式插件 API](https://opencode.ai/docs/plugins/)。本次运行版本 1.18.21 的源码 commit 为 `826d9ad46a22bef0294998e08daa3c4904fea28f`。

## 适配行为与剩余限制

### Codex

在原 PTY 环境探测 CLI。TUI、专属 app-server 和 queue 共用配置与环境，不接管用户 daemon。POSIX 后台进程独立分组，清理包含包装进程的后代。Windows 通过官方 proxy 使用 AF_UNIX。验证就绪时向 proxy 发送 HTTP upgrade 并核对 `Sec-WebSocket-Accept`，不能用路径连接或 JSONL 代替。

- 为满足**目录权限**要求，让 Codex 在启动临时目录下自行创建独立 socket 子目录。0.153.4 未严格检查 Windows DACL，0.154.0 和 0.160.0 要求已有目录的继承 ACL 受保护且只允许当前用户，见 [Windows control socket 加固](https://github.com/openai/codex/pull/42326)。不改用户目录 ACL，不用 `chmod` 替代 DACL。
- 完整 socket 路径达到 104 字节、已有 remote、profile、OSS 或无法安全传递参数时，保留普通启动，通知**降级**为 `pull_only`。专属服务启动失败或超时，先清理自有进程，再保留原参数、首次提示与恢复引用启动 TUI。终端仅保留有界且脱敏的错误输出。主动取消、关闭和已连接后服务退出不重放任务。按消息 ID 去重，上游已接受的队列项无法保证撤回，允许一次无提示的空读取。
- **恢复会话**时，[0.162.1 的恢复逻辑](https://github.com/openai/codex/blob/rust-v0.162.1/codex-rs/tui/src/app/startup.rs#L573)拒绝 remote 与显式权限覆盖同时使用。检查 baseArgs、启动配置和 TOML 顶层键。显式指定 sandbox、审批、额外可写目录、权限或无法安全解析时，保留普通 resume 命令、thread ID、权限、提示和 MCP 配置，仅降级通知。用户默认配置不算显式覆盖。新建、确认引用不存在后新建或无显式覆盖的恢复可以尝试原生通知。
- **Windows 命令**按 [PowerShell 查找规则](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_command_precedence)从 PTY 的 PATH 解析，裸命令不隐式搜索当前目录，优先配套 `.ps1`。原生 `.exe` 和 `.com` 可直接启动。仅当 npm `.cmd` 和已有配套 `.ps1` 完整匹配 [标准模板](https://github.com/npm/cmd-shim/blob/main/lib/index.js)且包入口一致，消息 launcher 才使用包装选定的 Node 运行[官方入口](https://github.com/openai/codex/blob/rust-v0.149.0/codex-cli/bin/codex.js)。其他包装保留 PowerShell 与逐项 Base64 私有参数文件。普通启动和自定义脚本仍需核对 cmd 的 8191 字符限制及 [PowerShell 引号转发](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_parsing?view=powershell-7.5#passing-arguments-that-contain-quote-characters)，必要时选原生 exe。
- **Windows 进程**缺失交互 stdin 时从绝对控制台设备路径恢复输入。临时配置用真实路径，对短暂共享锁有界重试。按键退出超时先通过 IPC 关闭 relay，再停止 PTY，以 `taskkill /T` 清理自有进程树。

### Claude Code

私有信号文件只写一次，认证 FileChanged Hook 只领取一次；同步 matcher 仅建立监听，不能抢走 asyncRewake Hook 的通知。保留用户 hooks/settings、动态 watchPaths 和权限。SessionStart 的正式握手决定运行期资源就绪，不能把另一 executable 的已验证版本充当当前 CLI 的事实。

用户禁用 Hook 或平台拦截文件监听会导致通知失败。保留收件箱中的消息，允许后续主动领取。

### OpenCode

launch 插件持有原生 SDK，通过带随机 token 的 loopback HTTP 接收固定提醒。早期版本（已核对 1.0.111、1.0.120、1.0.160、1.1.20、1.2.0）对 OPENCODE_CONFIG_CONTENT 直接 JSON.parse，无法展开认证 Header 的环境变量；插件使用正式 config Hook，只替换 CleanCode 的固定占位 Header，并捕获本次 launch 的凭据，不跟随之后的环境变更。依据：[1.0.111 config](https://github.com/anomalyco/opencode/blob/v1.0.111/packages/opencode/src/config/config.ts)、[插件 config 初始化顺序](https://github.com/anomalyco/opencode/blob/v1.0.111/packages/opencode/src/plugin/index.ts)、[SDK 方法](https://github.com/anomalyco/opencode/blob/v1.0.111/packages/sdk/js/src/gen/sdk.gen.ts)。它复核当前顶层会话与 busy 状态，保持上一次已提交用户消息的 agent/model/variant；不读取消息 parts，不将历史正文导出 CleanCode，不覆盖 tools、权限或系统提示。尚未提交的 TUI 本地模型/Agent 选择不属于 v1 插件可观察的会话元数据，这是当前边界。

新建手动 Agent 尚无原生 session 时，通过正式 --prompt 提交一次固定的收件箱提示，建立和 MCP 创建相同的原生会话；恢复则用 --session，并在插件初始化返回后异步调用 get 确认身份，避免插件初始化等待自身服务路由。相同通知的并发/重试共享同一个原生提交；会话切换后旧目标不会被替换成新 session。退出时关闭/撤销 listener，launch 凭据不跟随下一次启动。

## 验证与复现

按[测试规范](../../testing/testing.md)执行自动化回归。单元测试覆盖通知合并、忙碌、确认、重试和旧实例隔离。契约与集成测试验证真实 MCP HTTP 收发、关联回复、取消、零 PTY 消息注入，以及各适配器的握手、版本门槛和清理。Electron E2E 使用模拟 CLI，OpenCode 插件测试使用模拟 SDK，Windows 的 socket 标记只模拟 proxy。

Windows 另用原生 PowerShell 和 ConPTY 验证 PATH 优先级、标准与自定义包装、超过 8191 字符的参数、Unicode、内嵌引号、换行、空参数、即时按键、Ctrl+C 和探测中关闭。检查自定义包装确实执行、参数逐项保留、子进程已退出。

### 真实 CLI 复现

1. 在目标系统记录 CLI 版本、架构、模型与授权条件。选择独立可执行路径和已信任的测试目录，覆盖空格、中文与特殊字符。Windows 分别测试 exe 与 npm 包装，不改用户全局配置。
2. 在同一工作区手动创建 A 和 B，核对原生身份与 MCP。让 A 用 `list_agents` 发现 B，发送唯一 `messageId` 的任务。观察空闲的 B 自行领取、确认并用相同的 `replyToMessageId` 回复，不向终端注入提醒。
3. 在 B 忙碌和等待审批时分别连发两条不同消息，确认未中断原任务、均可领取、重复确认不再唤醒。等待正式回合结束再退出，检查恢复时无写锁冲突。
4. 改用 `create_agent` 创建 B 并重复。退出、重开和恢复后核对身份。切换会话或执行 `/new`、`/clear` 后确认新会话不会收到旧通知。
5. 检查自有进程、socket、监听器和 Hook 文件已清理，旧凭据与端点已失效。分别记录入箱、通知、领取、确认、关联回复及恢复结果。未结束的回合和缺失的回复不能算通过。诊断片段须脱敏，不自动上传。
