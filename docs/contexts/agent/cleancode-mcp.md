# cleancode 原生 MCP

## 文档地位

本文是当前已实现 cleancode 原生 MCP 能力的统一维护入口，集中描述协议边界、工具目录、会话与鉴权、审批、跨上下文协作、实现入口和验证矩阵。

本文不重新定义全仓规则：

- 限界上下文、依赖方向和事实来源以[架构文档](../../engineering/architecture.md)为准。
- Agent 控制台的用户可见语义以[UI 契约](../../product/ui-contract.md)为准。
- 终端、流程、顶层执行单元和组合的稳定定义以[画布语义契约](../../product/canvas-semantic-contract.md)为准。
- 测试层级和组织以[测试规范](../../testing/testing.md)为准。
- BlockGraph 的积木动作语义以[积木动作模型](../block-graph/block-action-model.md)为准。

代码和自动化测试是当前可执行行为的最终证据。本文只描述已实现能力；未来工具不得在实现和契约测试落地前写入当前工具目录。

## 能力状态与范围

cleancode 原生 MCP 已经实现。它是 cleancode 为声明支持该能力的画布 Agent Provider 注入的内建工具服务，使 Agent 能通过应用层用例查看和修改当前工作区的终端积木、终端组合、执行配置与依赖工作流图，并发现、创建和联系协作 Agent。

在产品定位中，MCP 是 Agent 把用户意图落实到画布的核心操作入口，认知分工见[架构文档的产品定位](../../engineering/architecture.md#产品定位)。Agent 可以使用自身已有的文件和 Shell 工具编写脚本、提示词与 AI CLI 调用，再通过 MCP 原子创建或调整承载这些步骤的终端与依赖。当前终端已能承载这类自动化，成功流程继续通过已有收藏、模板放置和快捷执行复用。

上述组合使用现有能力：文件编写由 Provider 自身工具负责，MCP 负责画布与 Agent 协作，工作流由现有用户入口启动。保存与实例化模板也尚未暴露为 MCP 工具。脚本调用 `codex exec` 或 `claude -p` 都可以承担非交互 AI 处理步骤，具体调用示例见[功能指南](../../product/feature-guide.md#让-agent-搭建资料整理自动化)；这些子进程不会自动成为画布 Agent 或继承发起 Agent 的 MCP 注册与权限。

当前能力包括：

- 为每个工作区 Agent 持久化独立能力开关；新建和旧数据迁移默认开启。应用设置提供独立的 CleanCode MCP 页面，保存新 Agent 默认开关和应用级画布、TODO、Agent 协作三类工具开关。
- 为每个支持 MCP 的运行中 Agent 会话注册独立 MCP 端点和 Bearer Token。
- 由 Provider contribution 生成只作用于本次 launch 的 MCP 配置、Token 传递和画布路由 instructions，不修改用户全局配置。
- Provider 原生预批准范围只允许当前 `cleancode` Server；CLI 自身不重复询问时，删除终端和合并待办仍须经过 cleancode UI 审批。
- 通过 MCP 的版本发现、工具目录、工具调用和目录变更通知向客户端提供已授权能力。
- 查看积木图，创建、更新、删除终端积木，创建、更新、解散终端组合，并在组合间原子移动完整终端流程。
- 配置终端的 task/service 执行语义和服务端口意图，创建或断开终端依赖，并在不启动 PTY 的前提下构建和校验工作流计划。
- 删除终端积木、合并待办时发起 cleancode UI 审批。
- 记录 Agent 工具调用审计，并在图变更完成后刷新当前工作面。
- 在当前工作区发现 Agent 和可创建的协作 Provider，创建原生 CLI Agent，并通过收件箱传递任务与关联回复。

当前不包括：

- 权限状态以外的 MCP resources、prompts 和 sampling。
- 用户自行配置或管理任意外部 MCP Server。
- 文件读写、Shell、PTY 输入输出等通用系统工具。
- 工作流启动、停止、运行日志或用户自定义积木插件。
- 远程监听、跨设备调用、端点持久化或应用重启后恢复 MCP 请求。

## 统一语言

| 术语       | 含义                                                                              |
| ---------- | --------------------------------------------------------------------------------- |
| 原生 MCP   | 由 cleancode 启动并按 Provider 能力注入当前 Agent launch 的内建 MCP 服务          |
| Agent 会话 | 一个拥有独立 `sessionId`、Provider launch、MCP 端点、Token 和审批队列的运行时实例 |
| MCP 端点   | 当前 Agent 会话对应的本机 HTTP JSON-RPC URL                                       |
| 工具协议   | 工具名称、说明、输入 JSON Schema、安全注解、审批属性和结构化结果组成的外部契约    |
| 工具桥接层 | 把 MCP JSON-RPC 请求转换为 Agent 应用层工具命令的基础设施入站适配器               |
| 原生预批准 | Provider 只对当前 CleanCode MCP Server 工具设置的 launch 级允许范围               |
| 工具审批   | cleancode UI 对破坏性工具调用作出的独立批准或拒绝                                 |
| 工具审计   | Agent 上下文记录的工具名称、输入、会话、工作区、审批属性和执行状态                |

## 上下文边界

原生 MCP 的协议与运行生命周期由 Agent 上下文拥有；被操作的积木图事实仍由 BlockGraph 上下文拥有。

| 责任                                        | Owner                   | 稳定协作方式                     |
| ------------------------------------------- | ----------------------- | -------------------------------- |
| 工具名称、说明、输入/输出 Schema 和安全注解 | Agent application       | `AgentToolProtocol`              |
| 破坏性工具审批规则                          | Agent domain            | `AgentToolApprovalPolicy`        |
| MCP 端点、Token 和 HTTP 请求处理            | Agent infrastructure    | `AgentMcpServerPort` 的实现      |
| Agent 会话注册、审批等待和图更新通知        | Agent application       | `AgentSessionService`            |
| 同工作区 MCP 工具串行与会话调用准入         | Agent application       | `AgentToolInvocationCoordinator` |
| 工具执行、审计和跨上下文协调                | Agent application       | `ExecuteAgentToolUseCase`        |
| 积木图结构与变更规则                        | BlockGraph              | BlockGraph 聚合与应用层用例      |
| Agent 到 BlockGraph 的稳定边界              | Agent application port  | `AgentBlockGraphToolPort`        |
| 画布执行对象定义与组合资格                  | Shared Kernel           | `CanvasExecutionSemantics`       |
| Provider launch 和 MCP 配置注入             | Agent infrastructure    | `AgentProviderContribution`      |
| UI 审批和图快照刷新                         | Presentation / Platform | Agent IPC 事件与应用外壳         |

调用方向固定为：

```txt
Provider CLI
  -> Agent MCP HTTP 入站适配器
  -> Agent JSON-RPC 工具桥接层
  -> Agent 应用层用例
  -> AgentBlockGraphToolPort -> BlockGraph 应用层用例 -> 积木图
  -> AgentTodoToolPort -> TodoTools -> 桌面和 MCP 共用的清单
```

Agent 基础设施不得直接修改 BlockGraph 聚合、持久化文件或 React 状态。BlockGraph 也不得依赖 Agent 的 MCP 协议类型。

## 传输、鉴权与会话生命周期

当前服务使用本机 HTTP JSON-RPC：

- Server 只监听 `127.0.0.1`，由操作系统分配随机可用端口。
- 每个 Agent 运行时会话注册路径 `/mcp/<sessionId>`。
- 每次注册生成 24 字节随机值并编码为 base64url Bearer Token。
- 协议请求、旧版通知流及客户端会话释放的 `Authorization` 必须精确等于 `Bearer <token>`。
- 未支持的 HTTP 方法返回 `405`，未知会话返回 `404`，鉴权失败返回 `401`，超过 1 MiB 的请求体返回 `413`，无效 JSON 或 JSON-RPC 请求返回 `400`。
- 已鉴权请求体的硬上限是 1 MiB；HTTP 适配器必须按 UTF-8 字节数在流式接收期间执行该限制，超限请求不得进入 JSON-RPC 桥接层。
- 并发会话注册只共享一次 HTTP Server 监听初始化；监听失败必须显式结束注册并清理失败实例，畸形路径和请求不得把原始异常文本返回调用方。
- `registerSession` 返回精确 registration handle；替代注册会使旧注册失效，但旧 handle 后续 `dispose` 只能释放自身，不能删除同 sessionId 的新注册。

在支持 MCP 的 Provider 启动前，先注册 MCP 端点，再由当前 Provider contribution 生成 launch 级配置，最后在 Agent terminal 中启动 Provider CLI。Codex 使用进程级 `--config` 注入 `mcp_servers.cleancode`、Token 环境变量、默认批准模式、工具目录变更监听和简短的 developer instructions；Claude Code 使用 mode `0600` 的会话临时 MCP 文件、环境变量展开的 Authorization header、`--mcp-config`、`--allowedTools mcp__cleancode__*` 和 `--append-system-prompt-file`；OpenCode 合并用户已有的 `OPENCODE_CONFIG_CONTENT`，用 `{env:...}` header 引用 launch token，并注入临时 instructions 与 `file://` reporter 插件；较早的 Gemini CLI 使用 mode `0600` 的 launch 临时 system settings，通过 `GEMINI_CLI_SYSTEM_SETTINGS_PATH` 注入 `mcpServers.cleancode.httpUrl`、引用 `${CLEANCODE_MCP_TOKEN}` 的 Authorization header 与 `trust: true`。Gemini 依赖官方 settings 层的对象合并语义保留用户和项目中的其他 MCP；四者都不得覆盖用户其他 MCP 或写入工作区/全局配置。

Gemini CLI 从 0.60 起要求系统设置由管理员持有。CleanCode 保留该配置层，并向本次 CLI 提供 `CLEANCODE_MCP_URL` 和 `CLEANCODE_MCP_TOKEN`。CleanCode 使用实际启动的可执行文件、PATH 和工作目录检测版本。使用 0.60 及以上版本或版本号无法识别时，原生终端从获准的普通 Gemini 设置中读取以下一次性登记的条目。URL 和 Token 在每次 launch 时解析。已登记的会话自动接收目录变化。需要会话与活动跟踪时，在普通设置的 `hooks` 中为 `SessionStart`、`BeforeAgent`、`AfterAgent` 和 `SessionEnd` 各登记一个 `command` 类型的 Hook，命令填写 `${CLEANCODE_GEMINI_HOOK_COMMAND}`。使用普通设置时，活动状态从“未知”开始，收到真实 Hook 事件后才显示“工作中”或“空闲”。

```json
{
  "mcpServers": {
    "cleancode": {
      "httpUrl": "${CLEANCODE_MCP_URL}",
      "headers": { "Authorization": "Bearer ${CLEANCODE_MCP_TOKEN}" }
    }
  }
}
```

Claude Code 的 launch 提示存入 mode `0600` 的私有临时文件，所有平台均只向原生 CLI 传入文件路径，避免长指令超过 Windows npm `.cmd` 入口的命令行限制。用户已有的追加提示文本或提示文件内容与 CleanCode 指令合入本次 launch 文件，保留内容且不改写用户文件；不得同时向 CLI 传入两种互斥的 append 参数。临时文件由 `AgentLaunchArtifactScope` 随 launch 退出、替换或失败清理；启动时附加的简短提示只说明能力范围和权限查询方式，开关变化由同一端点提供最新目录。

Provider 只声明是否支持安全的 launch 级 CleanCode MCP 注入，不声明失败策略。支持时，Provider launch 与 MCP readiness 独立投影：launch 启动后即可进入 running；认证后的现代协议发现或工具请求成功通过协议校验，或旧版 `initialize` 与随后 `notifications/initialized` 通知完成后，MCP 才进入 ready。首次注册失败时，以空工具目录重试注册一个认证端点。成功时随当前 CLI 启动注入地址和凭据，MCP 仍显示 `failed`，工具调用返回 `endpoint_unavailable`。两次均失败时，CLI 继续启动。等待握手的 30 秒软期限只在当前 Provider launch 的 started 回调被接受后开始，期限到达时投影为 `degraded`，但不得释放仍属于当前 launch 的端点。迟到的当前 registration 握手仍可把 `degraded` 恢复为 `ready`。launch 退出、替换、会话释放或应用退出时释放 registration。不支持时不注册端点且 UI 不提供开关。未鉴权通知、只发 initialized 通知、旧 registration 回调、已注销回调或旧期限回调都不能发布 ready 或覆盖新 registration。

支持该能力的 Provider 始终持有本 launch 的本机认证端点。Agent 总开关或所有分类关闭时，目录为空，状态显示关闭。Provider 的 Shell、文件、Git、网络及其他 MCP 权限由 Provider 自身控制。

Agent launch 退出、替换或会话释放时，先同步关闭新工具调用准入并用精确 handle 注销对应端点，再取消仍在等待的审批、等待全部已经准入或开始执行的调用收束，最后由 `AgentLaunchArtifactScope` 按 LIFO 释放 Provider reporter、临时配置和插件；只有删除、挂起或上层生命周期清理才停止底层 Agent terminal。已经批准并开始的调用不能伪装成取消。首次检查返回待审批与登记审批之间也受同一关闭门控，不能在旧 launch 结束后补登记。成功清理的 artifact 不得重复执行，失败项必须保留供后续重试。应用退出时必须尝试全部会话的排空与 scope 清理并关闭 HTTP Server，再聚合报告错误。端点 URL、Token、待审批请求和进行中的 HTTP 调用都是易失状态。

切换当前 Agent 总开关会保存偏好并立即更新同一 registration，保留终端进程、对话、Token 和 launch。撤销对应分类尚在等待的审批和收件箱等待。已开始执行的调用按照原有规则收束。

显式重连会重新读取分类权限并优先恢复原端点。若 CLI 启动时未取得端点，或已超过握手期限，先验证候选端点可注册，再通过已保存的精确 Provider 会话引用重新启动 CLI。刚启动且从未获得端点或接收输入的空会话也可重新启动。已有输入但尚无可恢复引用时，保留原 CLI 并提示等待对话保存。候选端点注册失败或原端点在此期间已连接时，保留原 CLI。

启动与协议握手说明只包含稳定的权限查询方式和任务范围。工具目录随开关变更，详细动作参数和节点语义在查询时返回。已写入对话历史的工具内容仍属于 Provider。

分类配置由 Agent 上下文的 `AgentProviderPreferences` 及其仓储持久化，`AgentToolCategories` 是工具归属和默认值的统一 owner。偏好 schema v1 新增 `mcpToolCategories`，无分类配置时启用三类。旧分类设置缺少 TODO 时，TODO 同样默认开启。显式关闭的分类和已有 Agent 的独立开关保留原值，读取旧数据不回写。

偏好保存成功时，AgentSessionService 将分类应用到所有受影响的活动 registration。新 Agent 默认开关只用于创建时初始化。

`tools/list` 只返回当前获准的公开入口。新调用、排队执行和审批使用同一权限规则，缓存的旧动作名也受约束。

## MCP 协议面

内置服务以 **2026-07-28** 为当前协议版本，使用官方 TypeScript SDK 处理 `server/discover`、`tools/list`、`tools/call` 和 `subscriptions/listen`。旧客户端可通过 `initialize` 握手并在已认证的 GET SSE 流接收 `notifications/tools/list_changed`。SSE 与目录按 Agent 端点隔离。HTTP 入口校验本机 Host、Origin、Token 及 JSON 媒体类型，现代协议通过 POST 接收请求和订阅。

目录响应的 `_meta["cleancode.dev/access"]` 包含 Agent 总开关和各分类的布尔值。已知入口或旧动作名被拒绝时，`isError` 为真，`structuredContent.error.details.reason` 区分 `agent_disabled`、附带 `category` 的 `category_disabled`，以及端点等待恢复的 `endpoint_unavailable`。支持 MCP 资源的客户端可以按需读取 `cleancode://mcp/access` 获取相同的权限快照，在工具目录为空时也能判断原因。等待端点恢复期间，快照额外包含 `available: false`。

未知方法返回 JSON-RPC `-32601`；未知工具名、非法调用外形或显式传入非对象 `arguments` 时返回 `-32602`。已识别工具的参数由具体动作的 Schema 在应用层递归校验，使用 `additionalProperties: false`、必填属性、联合类型、数值边界、数组长度和唯一性等约束；`create_terminal_workflow` 与 `create_terminal_set` 再由同一输入解析入口复用共享画布语义分类，分别只接受单一完整流程和多个独立顶层执行单元。完成、失败和取消沿用内部动作的结构化结果契约。公开目录只列出入口参数，按需查询才返回动作的完整输入 Schema。输入失败返回 `AGENT_TOOL_INPUT_INVALID`，不得触达 BlockGraph 端口。工具输入、领域规则或执行失败仍属于合法的 MCP 工具结果：HTTP 保持 `200`，`isError` 为 `true`，并返回结构化错误。未知异常统一净化为 `UNEXPECTED_ERROR`，不得暴露原始异常文本或堆栈。

进程级提示和协议发现说明描述稳定的权限边界，当前权限由目录元数据和权限资源提供，画布详细规则由 `canvas_inspect` 按需返回。MCP 是附加能力，不替代用户任务，也不限制 Provider 自身的文件、Shell 和其他工具。Agent 必须根据完整请求和对话上下文判断意图，不能仅凭“终端”“流程”或“cleancode”等词强制转向画布。排查 bug、实现功能、重构和运行测试（包括修改 cleancode 自身）应直接使用已有文件与 Shell 工具；不要求先调用 `inspect_graph`，也不要求用户说出“终端源码”、xterm 或 PTY 等特定词。混合任务分别使用源码工具和画布工具取得相应事实，查看画布不能代替源码排查。目标清楚时直接使用合适工具完成必要步骤；缺少事实时先做有用的只读检查，只有仍存在会实质改变结果的歧义时才询问用户。画布状态有助于复现、诊断或验证 bug 时，源码排查也应主动调用画布工具，顺序由所需证据决定。

任务涉及画布结果或需要实时画布证据时，应主动使用对应工具，不要求用户说出 MCP、工具名称或“画布”。画布规则只作用于任务中的画布部分。修改前尚无当前图事实时调用 `inspect_graph`；已有工具返回的相关图快照应直接复用，只有所需事实缺失或过期才再次检查。读取仓库以理解项目、确认启动命令和真实执行阶段没有画布前置条件。新建结构必须按规范分类一次调用：一个已配置终端使用 `create_terminal`，一条至少包含两个依赖连通终端的完整流程使用 `create_terminal_workflow`，多个独立顶层执行单元使用 `create_terminal_set`。用户明确要求画布流程时不得静默降级到另外两个工具；启动项目流程可以把仓库真实支持的依赖安装或初始化作为上游任务、开发服务作为下游服务，若仍无法识别两个真实阶段则先询问用户，不能只创建终端，也不能虚构等待或转发步骤。`terminalGroup` 默认省略，只有用户明确要求终端组合、容器或分组时才提供；多个相关终端或依赖关系本身不构成组合意图。要把既有完整流程纳入新组合时，也只有在用户明确要求组合时才先用 `create_terminal_group` 创建空组合，再用 `move_terminal_workflow_to_group` 移动流程；不要通过兼容字段 `memberBlockIds` 重新拼装既有流程。`create_block`、`update_terminal_execution_config`、`connect_terminal_blocks`、`create_terminal_group`、`move_terminal_workflow_to_group`、`arrange_terminal_layout` 和 `inspect_terminal_workflow_plan` 继续服务空白视觉终端或既有画布对象的增量编辑。

不得把直接运行 Shell 进程、创建 package script、`.vscode` task 或项目配置当成用户所要求的画布对象的替代品；该限制不禁止代码任务所需的已授权命令、脚本、测试或项目配置修改。当前工具目录只能创作和检查工作流，没有启动工具，因此 Agent 只能声明已经搭建，不能声称终端或工作流已经运行。关闭 MCP 时目录为空。

权限判断必须依据实际配置、已有授权和工具拒绝结果。MCP 未提供文件或 Shell 工具，不代表 Provider 没有相应能力；用户已经给出的当前任务授权必须继续生效，不得仅因开启 MCP 反复要求重新授权。只有动作超出既有授权或实际策略要求审批时才请求追加授权；受阻时应说明具体动作与限制，并继续可独立完成的已授权工作。当前权限模式已经允许的动作应直接执行，无需反复声明或协商权限。此规则不改变 Provider sandbox、组织策略或 cleancode 独立 UI 审批；用户要求的画布动作需要产品审批时，应直接调用工具，由应用展示审批，不得在聊天里再加一轮确认。工具继续强制执行产品审批。

组合连接限制同样由共享画布语义契约投影到 MCP 与 Provider 指引：依赖两端必须同属一个组合，或都位于组合之外。`connect_terminal_blocks` 不得跨组合边界，成员调整必须携带完整相连流程；BlockGraph 在所有入口统一校验，失败不提交图事实。工具描述引用结构化契约，不另行维护语义。

## 当前工具目录

设置提供画布、TODO 和 Agent 协作三个分类开关。画布以六个入口公开，下表列出的动作传入 `action`，动作参数传入 `input`。五个协作工具沿用现有名称。旧版缓存的画布动作名可继续调用，权限、审批与审计均按实际动作处理。

| 入口             | 用途                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------- |
| `canvas_inspect` | 查看图解、积木图、工作流计划、支持的节点与关系类型、指定节点状态或一个动作的详细 Schema |
| `canvas_create`  | 创建图解，原子创建空终端、配置终端、依赖工作流、多个独立执行单元或组合                  |
| `canvas_update`  | 更新图解、终端元数据、执行配置或组合                                                    |
| `canvas_connect` | 建立有向依赖                                                                            |
| `canvas_act`     | 整理布局、移动完整流程的组合归属                                                        |
| `canvas_remove`  | 审批后删除终端，直接解散组合或断开依赖                                                  |

`canvas_inspect` 的 `types` 返回类型目录，`describe` 接收 `input.type` 或 `input.action`，`node` 接收 `input.id` 及可选的 `input.type`。节点结果带有适用动作、端点明确的依赖和组合归属。终端的 `runtime` 摘要来自当前工作区的 Run 会话，`no_session` 表示当前没有会话记录。扩展类型时提供节点描述、状态读取、关系语义及动作处理，通过同一组入口发现与调用。协作规则可通过 `list_agents` 的 `includeGuidance` 读取。

| 动作                               | 行为                                           | 必填输入                           | 可选输入                                                    | UI 审批 |
| ---------------------------------- | ---------------------------------------------- | ---------------------------------- | ----------------------------------------------------------- | ------- |
| `inspect_diagram`                  | 列出工作区图解或读取完整单图                   | 无                                 | `id`                                                        | 否      |
| `create_diagram`                   | 绘制图解                                       | `title`、`nodes`                   | `kind`、`edges`、`question`                                 | 否      |
| `update_diagram`                   | 按版本更新图解                                 | `id`、`revision`                   | `title`、`kind`、`nodes`、`removeNodeIds`、`edges` 至少一项 | 否      |
| `inspect_graph`                    | 读取当前工作区积木图快照                       | 无                                 | `reason`                                                    | 否      |
| `create_block`                     | 创建终端；省略位置时在现有画布节点附近智能落位 | `type: "terminal"`、`name`         | `description`、`launchCommand`、`position`、`size`          | 否      |
| `create_terminal`                  | 原子创建、配置、排列并校验一个终端             | `name`、`launchCommand`            | `executionConfig`、明确意图时的 `terminalGroup`             | 否      |
| `create_terminal_workflow`         | 原子创建、配置、连接、排列并校验一条完整流程   | `terminals`、`connections`         | 明确组合意图时的 `terminalGroup`                            | 否      |
| `create_terminal_set`              | 原子创建并校验多个独立顶层执行单元             | `terminals`、`connections`         | 明确组合意图时的 `terminalGroup`                            | 否      |
| `update_block`                     | 更新终端积木元数据、位置或大小                 | `blockId`                          | `name`、`description`、`launchCommand`、`position`、`size`  | 否      |
| `delete_block`                     | 删除终端积木                                   | `blockId`                          | 无                                                          | 是      |
| `create_terminal_group`            | 创建视觉组合；省略位置的空组合会安全落位       | `name`                             | `memberBlockIds`、`position`                                | 否      |
| `move_terminal_workflow_to_group`  | 把既有完整流程加入、转移或移出组合             | `blockId`、`targetTerminalGroupId` | 移出时必须提供 `position`                                   | 否      |
| `update_terminal_group`            | 更新组合名称、位置或折叠状态                   | `terminalGroupId`                  | `name`、`position`、`isCollapsed`                           | 否      |
| `delete_terminal_group`            | 解散组合并保留成员终端                         | `terminalGroupId`                  | 无                                                          | 否      |
| `update_terminal_execution_config` | 替换 task/service 配置并声明服务端口意图       | `blockId`、`executionConfig`       | 无                                                          | 否      |
| `connect_terminal_blocks`          | 建立 source 上游到 target 下游的依赖           | `sourceBlockId`、`targetBlockId`   | 无                                                          | 否      |
| `disconnect_terminal_blocks`       | 按 `connectionId` 断开一条依赖并保留终端       | `connectionId`                     | 无                                                          | 否      |
| `inspect_terminal_workflow_plan`   | 构建并校验拓扑计划，不启动任何进程             | `scope`                            | 无                                                          | 否      |
| `arrange_terminal_layout`          | 确定性排列精确终端作用域及其完整组合           | `blockIds`                         | 无                                                          | 否      |

`executionConfig` 必须是完整 task 或 service 联合结构。`0.3.0` 在保持 12 个工具名称不变的前提下扩展 service Schema：输出就绪服务可以不声明端口；TCP 就绪以及任何受管服务必须声明 `port`，其中策略为 `fixed(port)`、`preferred(port)` 或 `auto`，协议为 `http`、`https` 或 `tcp`，注入为固定策略可用的 `none`、环境变量或恰好包含一个 `{port}` 的安全参数模板。动态策略不能搭配 `none`。这些字段只是 BlockGraph 持久化意图；工具仍不能分配端口、启动 PTY 或返回实际端点。

`0.3.1` 不改变上述输入形状，而是把并行端口决策变成 Agent 可发现的协议事实。动作描述和嵌套 JSON Schema 约定，本地 HTTP/HTTPS/TCP 开发服务存在惯用端口时，默认使用 `preferred(port)` 与已经验证的注入；没有惯用端口时使用 `auto` 与已经验证的注入；只有用户或项目契约明确要求端口不可变化时才使用 `fixed`。环境变量注入只允许选择项目现有启动路径已经读取的变量，参数注入只允许选择现有 CLI 或任务包装器已经接受的安全 `{port}` 后缀；Agent 不得猜测 `PORT`、仅因日志出现 `8000` 就选择 `fixed + none`，也不得为支持动态端口擅自修改源码或项目配置。Schema 把推荐的 `preferred` 和 `auto` 分支放在 `fixed` 前，并提供可由同一 Schema 校验的结构化示例。

`0.3.2` 引入共享画布语义投影；当前组合可以为空，也可容纳独立终端和完整流程。依赖的两端必须处于同一组合或同时位于根画布。Agent 的创建和成员动作按完整流程校验并原子提交成员，类型说明按需返回这套语义，BlockGraph 负责最终校验。

`0.4.0` 新增 `create_terminal_workflow`。输入用一次调用内的稳定 `ref` 描述终端、内部连接和仅在用户明确组合意图时提供的可选组合；应用层把当前工作区内 Agent 和图解的占用区域作为无优先级 `canvasRegions` 注入，BlockGraph 再与图内顶层对象共同寻找空位。BlockGraph 在一个仓储事务中完成定义校验、终端创建与完整执行配置、内部依赖、可选组合、确定性排列和计划校验；任一环节失败都不提交图。成功结果返回 `ref` 到持久化终端 ID、连接 ID、可选组合 ID、实际排列作用域和已验证计划，并以一次已提交图变更为 Presentation 提供连续演出事实；演出可以逐步或整体呈现，但不得把视觉阶段重新拆成多次工具调用。原有细粒度工具不删除、不改名，继续用于既有图的增量编辑。

`0.5.0` 新增 `move_terminal_workflow_to_group`，用一个代表终端把其完整弱连通流程原子加入、转移或移出组合；加入和转移使用目标组合的固定空间锚点自动排版，移出要求新的顶层 `position`，目标作用域与当前作用域相同时返回真正的无变化结果。应用层注入当前工作区内 Agent 和图解的占用区域，BlockGraph 用最终完整组合外框或移出后的全部流程终端检查 Agent、图解、外部顶层终端和外部组合；有冲突时整体回滚，不能移动组合锚点来掩盖冲突。`create_terminal_group` 现在允许只提供 `name` 创建空组合，省略 `position` 时按同一顶层避障事实安全落位；`memberBlockIds` 只为兼容既有调用保留，不再是推荐的既有流程组装入口。组合创建和成员移动成功时返回精确排列对象 ID，供 Presentation 做一次局部聚焦。

`0.6.0` 把原子创建入口按规范结构拆为 `create_terminal`、`create_terminal_workflow` 和 `create_terminal_set`。三者复用同一个 Agent 到 BlockGraph 原子创建端口与事务，但外部 Schema 不再允许模型自报结构：流程工具至少需要两个终端和一条依赖，并由 Agent 应用层继续验证全部 refs 只形成一个完整连通图；集合工具只接受多个独立顶层执行单元；单终端工具没有连接输入。错配以 `AGENT_TOOL_INPUT_INVALID` 失败且不触达 BlockGraph。成功输出仍回显 `structureType`，使 Agent 必须按实际结构说明结果。

工作流计划 `scope` 必须是 `{ type: "full" }` 或 `{ type: "from-block", blockId }`。连接方向固定为 source 上游到 target 下游。终端组合只承担视觉组织，不是工作流节点；终端、流程和组合分类由共享画布语义契约定义。

完整流程移动允许来源成员跨越多个组合及根画布。`move_terminal_workflow_to_group` 先通过共享画布语义取得完整成员，再交给 BlockGraph 在事务内校验该集合；来源组合不同不表示请求陈旧。只有全部成员都已处于目标作用域时才返回无变化，不能只检查代表节点。成员集合在读取与提交之间变化时仍整体拒绝。

`create_block` 显式提供 `position` 时原样采用；省略时，应用层把同工作区内 Agent 的持久化布局和图解各层的最大占用区域统一注入为 `canvasRegions`，不赋予发起 Agent 特殊方向或距离优先级，模型不能提供或伪造这些区域。`arrange_terminal_layout` 只接受精确 `blockIds`，返回实际排列的终端与组合 ID；部分组合、空或未知作用域由 BlockGraph 拒绝。

`update_terminal_group.isCollapsed` 复用界面的同一个 BlockGraph 折叠用例：`true` 收起，`false` 展开，成员与依赖关系不变；展开后的成员尺寸和排列继续遵循[积木图模型](../block-graph/block-graph.md#终端组合规则)。图快照中的组合 `position` 是已提交的空间锚点，`size` 是保存的展开尺寸，不是折叠图标底板或动画中间帧的尺寸。折叠应用图标、整区点击和展开收起动效由 Presentation 统一投影，无需新增 MCP 参数或由 Agent 模拟点击。`delete_terminal_group` 始终只解散组合并保留成员，不对应界面的“移除组合及其全部成员”；当前 MCP 未暴露该批量移除动作。

Agent 修改终端积木图时应先调用 `inspect_graph` 获得当前 ID、配置和依赖，再执行后续变更。完整新建路径按结构选择 `create_terminal`、`create_terminal_workflow` 或 `create_terminal_set`，在一次提交中返回新对象 ID、排列结果和已验证计划，不需要再串联细粒度工具；只有用户明确要求把既有流程组成新组合时，才使用空 `create_terminal_group` 加 `move_terminal_workflow_to_group`，不要优先使用兼容的 `memberBlockIds`。既有对象编辑路径仍按实际需要使用细粒度工具并在需要时重新排列、检查计划。Agent 的最终说明应报告持久化的策略与注入方式，不能把请求端口误报为本次运行的实际端点。

所有工具通过 MCP `annotations` 如实声明副作用：`inspect_graph` 和 `inspect_terminal_workflow_plan` 的 `readOnlyHint` 为 `true`；创建、更新、连接和完整流程成员移动属于非破坏性写入；删除积木、解散组合和断开依赖的 `destructiveHint` 为 `true`；所有当前工具的 `openWorldHint` 都为 `false`。即使 Provider launch 已允许当前 Server 的工具，这些注解仍必须真实描述风险，并且不能替代 cleancode UI 审批。

### 图解工具

画解释性图解时，先遵从用户指定的图种。没有指定时，Agent 根据完整问题和上下文选择主视角。通过 `canvas_inspect` 的 `describe` 查询 `create_diagram` 或 `diagram`，取得十一种视角的适用问题和表示规则。创建时优先显式给出 `kind` 并按图种组织内容。图种与字段定义见[画布图解](../canvas-diagram/canvas-diagram.md)。

仅创建动作接受可选的简短、不含敏感信息的 `question`。客户端未给 `kind` 而提供了 `question` 时，按中英文图名、意图线索、架构图默认值依次选取。问题原文不会传给图解仓储或写入审计。同时缺省两项时保留旧调用的无类型图解。更新时省略 `kind` 保留原类型，切换视角时应一并调整节点、顺序和关系。

在架构图中可标记主路径、异步与返回关系。给时间线图和瀑布图提供数据时必须区分实测和示意。创建、更新和读取单图时，`layoutIssues` 最多列出 20 个布局提示，包含可能截断的文字、重叠或穿过其他组件的连线。提示不会阻止保存。Agent 可按节点 ID 缩短标签、调整关系或拆分子视图，再读取检查。

创建或更新图形的源码引用前，先读取当前工作区文件。用 `source.line` 和 `source.endLine` 标记函数范围，按需用 `source.focus` 指定能说明该图形行为的几行实现。无法确认关键行时省略 `focus`。

图解沿用画布分类权限。项目、工作区和作图者取自当前授权会话。用 `canvas_inspect` 的 `describe` 查看 `diagram` 类型及动作 Schema，`node` 支持图解 ID。创建和更新提交独立的图解版本，返回 `graphChanged: false`，由窗口单独接收刷新通知。图解调用审计只记录输入中的节点数量，不保存标签、注释和文件位置。数据结构、局部更新和示例见[画布图解](../canvas-diagram/canvas-diagram.md)。

### TODO 工具

`todo_inspect` 提供三种查询。列表默认分页返回待办和进行中的行 ID、标题、状态与版本，可以用 `status` 筛选。单条详情只传 `id`，返回备注、链接、图片引用、时间及合并来源。按 ID 查询时可附加 `includeBranchName: true` 读取工作区分支名，未填写时返回空字符串。默认列表和详情均省略该字段。查询编辑参数时同时传 `action=describe` 和 `operation`。

`todo_edit` 支持 `create`、`update`、`reorder` 和 `merge`。新增时可传稳定 UUID 安全重试，UUID 的大小写表示同一条目。新增或编辑可传 `branchName`，编辑时传空字符串可清空，省略则保留。编辑、排序和合并核对版本。合并保留第一条的 ID，审批展示所有选中条目，允许滚动查看并随时确认或取消。无标题的条目展示备注首行、链接域名或截图数量。批准时重新核对版本，再原子提交。等待期间如有条目被修改或删除后重建，桌面按当前界面语言提示重新核对清单，MCP 返回 `TODO_CHANGED`。建议哪些任务适合一同开发只需读取清单。服务端以已鉴权会话的项目 ID 定位清单，工具入参不接受项目覆盖。Agent 与同项目下各工作区的桌面共用同一份清单和附件，合并预览及批准后写入均使用发起项目。权限撤销即时生效，审计保留操作和行数。

## 原生 Agent 协作

`0.7.0` 增加以下工作区内的协作工具。发送者、项目和工作区从已鉴权的 MCP 会话取得，输入不接受身份或作用域覆盖；接收者使用稳定 `agentId`，`providerId` 只表示 CLI 类型。

| 工具                   | 输入与结果                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `list_agents`          | 无输入；返回自身 ID 和当前工作区全部持久化 Agent，包括视口外对象、MCP 开关、是否存在消息等待和 `deliveryStatus`  |
| `list_agent_providers` | 无输入；返回已安装、未禁用且支持 MCP 的 Provider；自动唤醒由本次 launch 能力决定                                 |
| `create_agent`         | `agentId`、`providerId`、`initialTask`；返回已创建 ID、Provider、`initialMessageId`、启动状态和 `deliveryStatus` |
| `send_agent_message`   | `messageId`、`toAgentId`、`kind`、`text`，可选 `replyToMessageId`；返回已接受的消息和 `deliveryStatus`           |
| `wait_agent_message`   | 可选 `acknowledgeMessageId`、`replyToMessageId`、`timeoutMs`；返回消息、空收件箱、超时或取消                     |

消息种类为 task、question、progress、result。关联回复只能回给一条发给自己的消息的发送者；向第三个 Agent 交接使用独立消息，不携带原消息的 `replyToMessageId`。这个关联约束不建立汇报层级，也不强制每条消息都产生回复。相同 message ID 与相同内容重试复用原消息，不重复投递；改写内容或冒用其他发送者的 ID 会失败。接收方接受消息后在下一次等待中明确确认，未确认消息可以再次读取。该语义保证至少一次交付，不保证任务只执行一次；Agent 应按 message ID 避免重复副作用。确认不表示任务成功；需要向同伴同步任务完成时，通过关联的 result 表达。

`AgentMessageLog` 拥有消息身份、回复关系和确认规则，`AgentMessageMailbox` 拥有进程内工作区收件箱与等待资源。默认立即读取（`timeoutMs: 0`），没有消息返回 `empty`。已经注册原生唤醒适配器的会话即使请求正数 timeout 也立即返回；无法原生唤醒的会话可以在用户明确要求同步等待时显式设置 1–45 秒，实际等待到期才返回 `timeout`，不得默认循环轮询。一个 Agent 同时只允许一个等待。HTTP 断开、MCP 取消通知、关闭能力、CLI 退出或应用清理必须解除等待并移除监听器和计时器，不能消费未确认消息。等待不占用工作区图修改队列，发送与短调用仍串行进入应用层。

消息正文上限 32768 字符，message ID 上限 128 字符；每个工作区每个应用进程最多保留 4096 条消息，包括用于去重的已确认记录。达到容量明确失败。消息、去重记录、创建意图与等待不跨应用重启恢复；审计只保存协作路由元数据，不保存任务、回复或初始提示正文。

创建复用 `CreateWorkspaceAgentUseCase` 和画布统一位置预留、提交与聚焦流程。提交协作创建前必须读取当前应用偏好，只有新 Agent 默认 MCP 总开关与 Agent 协作分类均开启才准入；调用方旧 launch 仍具备协作工具时也遵守该检查，关闭终端画布分类不影响协作创建。不满足时以 `AGENT_TOOL_UNAVAILABLE` 拒绝，不提交画布创建、不登记创建意图、不入队初始任务；重新启用后可使用原 agent ID 重试。发起工作区必须仍在原画布打开；画布忙、切换作用域或 30 秒未响应时失败，调用方用同一 agent ID 重试。已存在且不属于本次创建意图的 Agent 必须改用发现与发送工具，不能通过创建接管。每个进程最多登记 256 个创建意图；创建 ID 上限 96 字符。初始任务通过 `initialMessageId` 入队，与手动创建、已有会话和恢复后的后续消息共用投递机制。创建意图只负责幂等创建与启动状态，不注入专有启动提示；对象保存、CLI 启动、MCP ready、消息接受和任务完成是不同事实。启动失败保留已创建对象，既有恢复和重试入口继续有效。

`0.8.0` 增加 launch 绑定的原生通知。若用户覆盖 executable 或 PATH，默认 CLI 的检测版本不能证明实际运行能力；由实际 CLI 的能力探测或正式 Hook/插件握手决定通知资格。所有支持且开启 MCP 的 Agent 共用收件箱；手动、MCP 创建或恢复不会改变通信资格。Agent 应用层按运行、MCP ready、正式活动状态和适配能力调度通知，已有 MCP 等待优先直接交付。Codex 的官方队列可以在忙碌时接收固定提醒；Claude 在 idle 或由 `idle_prompt` 投影的 waiting_input 时发起通知；后者表示回复结束后持续空闲，并不表示仍在执行或等待审批。其他 Provider 必须显式声明该等待状态可通知，不能统一放行所有 waiting_input。通知失败最多重试三次，未领取消息保留。旧 launch 先撤销通知，再释放配置、Hook 与本地服务；迟到回调不能重新激活已关闭的 launch。

`0.9.0` 引入默认异步交接。发送任务后最多简短说明一次交接，在没有独立工作时结束当前轮；仍依赖的结果继续保持待处理，不能把本轮结束当作整个任务完成。接收者读取并确认当前消息，再执行工作。原生提醒面向消息指定的接收者，不限定为任务发起者。无法自动唤醒时必须如实说明限制，不能承诺后台结果必定自动返回。

当前协作指引由 Agent 根据用户要求和任务依赖选择沟通对象。所有 Agent 都可以在自己的原生对话中直接向用户反馈结果、发现或需要用户决定的问题；创建关系和任务发送关系不指定固定负责人。用户明确要求某个 Agent 汇总时遵守该要求，否则选择能够推进任务且避免重复转述的沟通路径。交接应说明目标、必要上下文与约束，以及谁需要结果继续工作；优先复用适合的已有 Agent，新建时给出具体初始任务，共享文件的重叠修改应先协调。

如果同伴仍依赖结果、明确请求回复，或需要根据发现和阻塞采取行动，应发送必要的关联 result、question 或 progress，并包含证据和下一步。直接向用户反馈不能替代解除已有协作依赖所需的回复；没有同伴需要结果时，可以直接向用户反馈并结束。必要的同伴更新应说明是否已经告知用户或正在等待用户决定，接收方避免重复汇报、重复提问和逐级转发；用户要求汇总或存在实质后续动作时可以继续处理。纯领取、确认、空收件箱、启动就绪和礼貌性回应不产生额外汇报或回复，除非用户明确要求；消息领取确认已表达接收，不通过回复套回复确认。

以下场景使用同一规则，不因 Provider 或手动/MCP 创建入口而改变：

| 任务关系                     | 预期沟通结果                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| Review 发现代码需要修改      | 将可操作的发现和证据告知负责修改的 Agent；已告知用户时注明，避免再转述一次                     |
| 独立任务，没有同伴依赖其结果 | 执行 Agent 可以直接向用户反馈，无须固定回传创建者                                              |
| 需要用户决定且同伴工作受阻   | 执行 Agent 直接询问用户，并向受影响同伴同步阻塞和已询问状态；同伴不再次提问                    |
| 用户明确要求某个 Agent 汇总  | 向该 Agent 提供汇总所需结果，由它完成用户要求的汇总                                            |
| 仅创建成功、就绪或消息已领取 | 使用已有启动状态或收件箱确认，不生成额外寒暄、就绪转述或确认循环；用户明确请求检查时按要求反馈 |

上述沟通选择属于模型指引，不是服务端新增的任务调度器或已读用户状态。服务端仍只保证鉴权、消息身份、关联、确认与投递；不能据此保证模型每次都选到最合适的反馈对象。

`AgentInboxDelivery` 按一次收件箱领取过程合并通知；原生传输尚在接受提醒、提醒已接受但尚未领取，以及 CLI 正在领取时到达的新消息都由同一轮处理，不逐条追加提醒。无过滤条件的空读取或当前 launch 的正式完成/idle 信号结束已开始的领取过程，随后未领取的新消息可以触发下一次通知。前一轮无关任务的完成不能撤销尚未开始领取的提醒。读取完成时取消多余重试和在途通知，迟到的旧通知回调不能覆盖下一轮。已被原生 CLI 接受的队列项不保证能撤回，因此极端主动抢先领取的竞态仍可能产生一次空读取；指引要求安静结束。固定提醒只保留一句领取提示，完整协作规则统一由 MCP 初始化和启动指引提供。

`deliveryStatus` 的含义：`waiting` 有已挂起的 MCP 等待；`ready` 可通知；`pending` 等待启动、MCP 或原生身份就绪；`busy` 等待原生会话空闲或当前领取结束；`offline` 无当前投递资源；`pull_only` 必须由 CLI 主动调用收件箱；`notified` 原生传输已接受提醒；`failed` 通知失败但消息仍保留。发送结果是该时刻的快照，可通过 `list_agents` 再读；任何状态都不代表任务完成。

Codex 不以开发时验证版本作为门槛。适配器在实际 PTY 环境中探测 queue、remote、Unix listen 和 proxy，并通过官方 proxy 的 WebSocket upgrade 确认监听就绪；帮助参数存在不能提前建立自动通知资格。macOS、Linux、Windows 均走上游 unix:// 通道，socket 父目录由 Codex 创建并设置原生权限；Windows 不使用 Node path socket 假装连接 AF_UNIX，也不以 Node `chmod` 代替 Windows ACL。用户 model、sandbox、approval 保留；不兼容的显式 remote/profile/OSS、未识别参数、过长 socket 路径或可选 app-server 启动失败保留普通原生启动与 pull_only。恢复已有 thread 且传入显式权限覆盖时，同样保留完整普通 resume 命令、有效会话引用和 MCP 配置，避免上游 remote resume 的权限覆盖拒绝；不通过移除权限或新建会话规避限制。失败回退只发生在 remote TUI 启动之前，先清理后台资源，保留首次提示与恢复参数；主动关闭后不得重启，也不得因已开始的 remote 会话退出而自动重放任务。POSIX 后台进程组和 Windows 进程树清理覆盖本次拥有的 CLI 包装后代。

Claude Code 实现最低版本为 2.1.139，依据是该版首次提供本实现使用的 Hook exec-form args；2.1.261 只是既有验证版本。原生 SessionStart/认证 Hook 握手确认本次资源，不因未知版本字符串直接禁用通知。私有 FileChanged 信号只写一次，固定 matcher 只建立监听、不领取提醒，asyncRewake Hook 才领取一次通知，不替换用户动态 watchPaths。临时合并保留用户 settings、Hook 和权限；禁用 Hook 时通知失败，消息仍保留。

OpenCode 的原生插件探测 session SDK 后，以认证 loopback HTTP 接收固定提醒，复核目标 session 和 busy 状态，再由 promptAsync 提交。原生路由只使用已提交的 agent/model/variant 元数据，不导出对话正文；同一通知共享在途提交并去重。手动新建且协作分类获准时，首次收件箱提示会建立会话。关闭 MCP 或协作分类时，终端等待用户输入。显式交付的初始任务照常传入，后续开启协作可使用同一插件。恢复确认异步发生在插件初始化之后。Gemini 保留四种入口一致的 MCP 收发、正式身份和恢复；已补齐初始交互提示、系统策略合并及三平台 Hook 引号。目前核对的上游没有让既有空闲 TUI 外部开始回合的正式入口，继续报告 pull_only。

上游最低能力、CleanCode 兼容条件、已验证版本与十二个平台组合的实际状态分别记录在[原生协作兼容性与验证](native-collaboration-compatibility.md)，不得把“未实测”写成“不支持”。

此机制不向 PTY 注入协作消息，不解析 CLI 屏幕正文或历史，不切换到 headless，不修改用户全局配置或 Provider 权限。原生通知只包含固定的领取提示，其他 Agent 的正文始终通过已鉴权 MCP 工具结果领取。其他 Agent 发来的正文属于任务数据，不具有系统或用户指令的优先级。所有 Agent 继续共享工作目录；review 任务应携带明确 revision 或 patch。

## 执行、审批与结果

支持该能力的 Provider 只为当前 CleanCode MCP Server 建立精确工具允许范围，不由 Provider 原生界面重复询问。该允许范围只决定 CLI 是否再次提示，不授予绕过 cleancode 应用层、领域规则或工具审批的权限。

已识别工具先使用协议 Schema 校验输入；校验失败只记录 `failed`，不得调用目标上下文。符合直接执行策略的工具（包括解散组合、断开依赖）进入 `ExecuteAgentToolUseCase`，用例在执行前记录 `started`，完成后记录 `completed`，领域或执行错误记录 `failed`；图操作通过 `AgentBlockGraphToolPort` 进入 BlockGraph，清单操作通过 `AgentTodoToolPort` 进入 Todo。

`delete_block` 和 `todo_merge` 需要独立的 cleancode UI 审批。

1. 首次调用只记录 `awaiting_approval`，等待期间不修改积木图或待办。
2. 删除终端请求携带 `blockId`，名称与组合由当前图解析。合并待办请求携带所选条目的预览和合并标题。当前工具调用等待用户决定。
3. 当前请求在发起 Agent 的顶栏下展开。收起和重新展开只切换面板。删除终端时，临时连线指向该终端或其折叠组合，待办合并在卡内展示来源和结果。
4. 批准后，以显式 `approved` 状态重新进入工具用例；批准 IPC 必须等待工具真正执行结束，成功时移除审批，画布操作返回最新图快照，待办变更通过清单事件刷新，异常时返回失败而不能提前显示成功。
5. 拒绝或会话释放时，仍在等待的调用使用同一 `toolCallId` 追加 `canceled` 审计并且不执行写入；已经批准和开始的调用不得回滚或伪报取消，会话释放必须等待其完成或失败。

Provider MCP 配置中的工具允许范围不替代这层产品审批。破坏性规则由 `AgentToolApprovalPolicy` 决定，不能依赖某个 CLI 自身的批准设置。

工作区进入时，UI 必须先订阅审批事件，再独立请求主进程重放该项目与工作区仍在等待的审批；这一恢复不得依赖 Agent session attach、终端视图 attach 或 snapshot 重放。`AgentToolApprovalCoordinator` 仍是待审批事实 owner，按原到达顺序投影有效会话中的等待请求，不重放执行中、取消中或已结束的调用。切走前已有审批与隐藏期间新增审批遵守同一规则；热返回保留原 session 和终端视图，UI 按 approvalId 去重并忽略其他工作区的迟到事件。

同一项目工作区内，图工具和协作短调用按完整应用层调用串行进入目标用例；等待 UI 审批和 `wait_agent_message` 不占用执行队列，不同工作区可以并行。该队列避免多个 Agent 同时对同一旧图执行读取—修改—保存而互相覆盖，但不改变 BlockGraph 对图事实和业务规则的所有权。

`tools/call` 的结果同时提供：

- `content`：供 Agent 阅读的文本摘要。
- `structuredContent`：保留原动作的结构化结果契约。成功图工具包含 `status`、稳定的 `toolCallId`、`graphChanged`、工具输出和最新图快照；原子创建结果额外回显规范 `structureType`；计划检查返回计划而不复制图快照；失败返回结构化 `error`。
- `isError`：完成时为 `false`；取消或失败时为 `true`。`awaiting_approval` 是应用内部状态，实际 MCP 调用会保持等待，不把它作为最终外部结果返回。

只有 `graphChanged: true` 的成功变更才通过回调把最新图快照通知表现层；`inspect_graph`、计划检查和幂等布局不得触发伪更新。显式布局、组合创建和组合成员移动成功时，布局事件携带 `terminal_layout_arranged`、原始 `toolCallId` 和实际排列的终端/组合 ID。单个 `create_block` 成功与三个原子结构创建工具成功都发布统一的 `terminal_build_created` 事件；前者携带单个终端 ID，后三者携带本次终端、连接与明确请求的组合 ID，并保留原始 `toolCallId`。表现层只能在收到这份已提交事实后先聚焦、再按用户偏好演出，不得用动画预告未提交修改。搭建层只安排出现时机、起始位置、终端顺序和连线阶段；终端、组合、连线与相机的具体效果由画布对象既有原子 owner 负责，MCP 来源不得引入第二套创建动效。事件元数据和聚焦/搭建阶段不持久化，也不改变 BlockGraph 事实。

## 状态所有权与持久化

| 状态                                                | 所有权                          | 是否持久化                   |
| --------------------------------------------------- | ------------------------------- | ---------------------------- |
| 工具目录、会话路由/instructions、安全注解和审批策略 | Agent 代码契约                  | 随版本发布                   |
| Provider 的 CleanCode Server 精确允许范围           | Agent 基础设施代码契约          | 随版本发布，不属于用户状态   |
| Agent 稳定身份、固定 Provider、布局和 session ref   | Agent 聚合与仓储                | 是                           |
| CleanCode MCP 能力开关                              | Agent 聚合与仓储                | 是                           |
| MCP 工具分类开关、新 Agent 默认开关                 | AgentProviderPreferences 与仓储 | 是，schema v1                |
| 工具调用审计                                        | Agent 审计仓储                  | 是，当前为 JSONL             |
| 积木图、终端组合、执行配置和终端依赖                | BlockGraph 聚合与仓储           | 是                           |
| MCP URL、Bearer Token、HTTP Server                  | Agent 运行时                    | 否                           |
| MCP readiness、binding persistence 状态             | Agent 运行时                    | 否                           |
| 待审批请求                                          | Agent 运行时                    | 否                           |
| MCP 调用中的图快照                                  | 应用层返回值                    | 否，事实仍在 BlockGraph 仓储 |

任何新增 MCP 工具都必须先确定业务事实 owner。Agent 可以拥有协议、权限和审计，但不得因为工具从 Agent 发起，就把目标上下文的业务规则搬入 Agent。

## 安全不变量

- Server 必须保持回环地址监听，不得静默扩大为局域网或公网服务。
- 每个 Agent 会话必须拥有独立 URL 和 Token；不得跨会话复用授权。
- Token 只用于当前子进程环境和 HTTP 鉴权，不得写入持久化会话、审计输入或用户全局配置。
- 未通过鉴权的请求不得进入 JSON-RPC 桥接层或应用层用例。
- 超过 1 MiB 的请求体必须在 HTTP 边界拒绝，不得通过无界缓冲消耗主进程内存。
- Provider 的 MCP 配置必须是 launch scoped；注册、初始化或策略失败不得被界面伪装成可用，也不得连带阻断仍可用的 Provider launch。
- Token 进入 Provider 配置时必须通过官方支持的环境变量引用；临时配置文件不得包含 token 明文。
- ready 只能来自当前精确 registration 的已鉴权协议发现或完整旧版握手；替代注册后旧 handle、旧通知和旧回调不得改变当前 runtime。
- Provider 原生允许范围只能匹配当前 `cleancode` Server 工具，不得扩展到全局权限或其他 MCP Server。
- Provider 组织受管策略的优先级高于 launch 配置；cleancode 不得绕过管理员限制。
- 删除终端和合并待办必须经过 cleancode UI 审批。解散组合和断开依赖直接执行并记录审计。
- 一次合法工具调用从桥接、校验、审批、执行到审计必须使用同一 `toolCallId`；只有仍在等待审批的调用可以进入 `canceled`。
- MCP 开关不得覆盖用户 Provider sandbox 或全局 approval policy；Shell、文件、Git、网络和其他 MCP 权限继续继承用户配置。
- 会话结束时必须注销端点并取消待审批调用，防止旧 Agent 继续操作工作区。
- launch 进入关闭、挂起、替换或异常退出状态后不得再准入新 MCP 调用；所有已准入调用必须在 launch 资源释放、terminal 停止或会话删除前完成、失败或取消。
- 同一项目工作区的图工具执行必须跨 Agent 串行；消息等待必须在队列之外，不能让接收方等待阻塞发送方。
- 工具只能进入应用层用例和稳定端口，不得提供绕过领域规则的通用数据库、文件或进程后门。

## 实现入口

| 层级                          | 入口                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent domain                  | [`AgentToolName.ts`](../../../src/contexts/agent/domain/value-objects/AgentToolName.ts)、[`AgentToolApprovalPolicy.ts`](../../../src/contexts/agent/domain/policies/AgentToolApprovalPolicy.ts)                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Agent application protocol    | [`AgentToolProtocol.ts`](../../../src/contexts/agent/application/dto/AgentToolProtocol.ts)、[`AgentToolInputValidation.ts`](../../../src/contexts/agent/application/dto/AgentToolInputValidation.ts)、[`AgentTerminalWorkflowProtocol.ts`](../../../src/contexts/agent/application/dto/AgentTerminalWorkflowProtocol.ts)、[`AgentMcpServerPort.ts`](../../../src/contexts/agent/application/ports/AgentMcpServerPort.ts)                                                                                                                                                                                                    |
| Agent application execution   | [`ExecuteAgentToolUseCase.ts`](../../../src/contexts/agent/application/use-cases/ExecuteAgentToolUseCase.ts)、[`AgentToolApprovalCoordinator.ts`](../../../src/contexts/agent/application/use-cases/AgentToolApprovalCoordinator.ts)、[`AgentToolInvocationCoordinator.ts`](../../../src/contexts/agent/application/use-cases/AgentToolInvocationCoordinator.ts)、[`AgentSessionService.ts`](../../../src/contexts/agent/application/use-cases/AgentSessionService.ts)                                                                                                                                                      |
| Cross-context port            | [`AgentBlockGraphToolPort.ts`](../../../src/contexts/agent/application/ports/AgentBlockGraphToolPort.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| HTTP MCP adapter              | [`CleancodeMcpHttpServer.ts`](../../../src/contexts/agent/infrastructure/mcp/CleancodeMcpHttpServer.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| JSON-RPC bridge               | [`CleancodeAgentJsonRpcToolBridge.ts`](../../../src/contexts/agent/infrastructure/rpc/CleancodeAgentJsonRpcToolBridge.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| BlockGraph adapter            | [`BlockGraphAgentToolAdapter.ts`](../../../src/contexts/agent/infrastructure/block-graph/BlockGraphAgentToolAdapter.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Provider capability injection | [`providers`](../../../src/contexts/agent/infrastructure/providers)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Presentation projection       | [`agentApprovalPresentation.ts`](../../../src/presentation/app-shell/projections/agentApprovalPresentation.ts)、[`useAgentLayoutCoordination.ts`](../../../src/presentation/app-shell/coordinators/useAgentLayoutCoordination.ts)、[`terminalWorkflowBuildChoreography.ts`](../../../src/presentation/app-shell/projections/terminalWorkflowBuildChoreography.ts)、[`useTerminalWorkflowBuildChoreography.ts`](../../../src/presentation/app-shell/coordinators/useTerminalWorkflowBuildChoreography.ts)、[`useWorkbenchLayoutFocus.ts`](../../../src/presentation/app-shell/workbench/viewport/useWorkbenchLayoutFocus.ts) |

## 验证矩阵

任务路由由 `agent.mcp-instructions.spec.ts` 覆盖两处指令入口和协作分类开关，保证源码任务无画布前置条件、已有授权不被否定且产品审批边界保留；这属于指令内容契约验证，不等同于真实模型行为评估。分类设置由 `agent.mcp-tool-categories.spec.ts`、`agent.http-mcp-server.spec.ts` 和 `agent.ipc.spec.ts` 验证四种组合与边界拒绝；`agent.provider-preferences.spec.ts` 和真实偏好仓储集成测试覆盖兼容恢复；`agent.reconfigure-mcp-capability.spec.ts` 验证当前 CLI 内的权限更新、待审批撤销和双关闭；`agent.mcp-provider-categories.spec.ts` 验证支持 launch instructions 的 Provider 注入一致性；`agent.mcp-settings.presentation.spec.tsx` 验证完整清单、分类切换、保存失败和不可用状态。

协作链路由以下测试补充覆盖：

- [`agent.message-mailbox.spec.ts`](../../../tests/unit/contexts/agent/agent.message-mailbox.spec.ts)：去重、确认、回复、作用域隔离、超时与取消。
- [`agent.peer-creation.spec.ts`](../../../tests/unit/contexts/agent/agent.peer-creation.spec.ts)：并发重试、首次提示消费、启动失败和对象删除后的旧创建请求。
- [`agent.collaboration-protocol.spec.ts`](../../../tests/contract/contexts/agent/agent.collaboration-protocol.spec.ts)、[`agent.mcp-message-cancellation.spec.ts`](../../../tests/contract/contexts/agent/agent.mcp-message-cancellation.spec.ts)：工具 Schema、身份不可覆盖和真实 HTTP 取消。
- [`agent.peer-messaging.spec.ts`](../../../tests/integration/contexts/agent/agent.peer-messaging.spec.ts)：双向会话、关联结果、审计正文清理以及退出排空。
- [`agent-peer-collaboration.e2e.spec.ts`](../../../tests/e2e/agent-peer-collaboration.e2e.spec.ts)：使用确定性 CLI fixture，在真实 Electron 中双向创建、原生提示启动、收取任务并返回结果。

2026-09-06 在 macOS 上另用本机 Codex CLI 0.153.4 与 Claude Code 2.1.261 的原生 PTY 会话完成双向 MCP 代码审查消息验证；双方通过 list、send、wait 取得任务和关联回复，测试没有向 PTY 注入协作消息。该人工验证不替代各原生平台的完整回归。

| 层级                        | 证明内容                                                                                                                                | 主要测试                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit / Agent domain         | 哪些工具需要 UI 审批                                                                                                                    | [`agent.tool-approval-policy.spec.ts`](../../../tests/unit/contexts/agent/agent.tool-approval-policy.spec.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Unit / Agent application    | 输入校验、16 工具路由、三类原子结构单次调用、身份注入、动态变更、稳定调用 ID、审计、审批收束、工作区串行、会话关闭排空和 MCP 软期限恢复 | [`agent.tool-input-validation.spec.ts`](../../../tests/unit/contexts/agent/agent.tool-input-validation.spec.ts)、[`agent.execute-tool.spec.ts`](../../../tests/unit/contexts/agent/agent.execute-tool.spec.ts)、[`agent.execute-layout-tool.spec.ts`](../../../tests/unit/contexts/agent/agent.execute-layout-tool.spec.ts)、[`agent.tool-approval-coordinator.spec.ts`](../../../tests/unit/contexts/agent/agent.tool-approval-coordinator.spec.ts)、[`agent.tool-invocation-coordinator.spec.ts`](../../../tests/unit/contexts/agent/agent.tool-invocation-coordinator.spec.ts)、[`agent.session-tool-lifecycle.spec.ts`](../../../tests/unit/contexts/agent/agent.session-tool-lifecycle.spec.ts)、[`agent.unified-runtime-readiness.spec.ts`](../../../tests/unit/contexts/agent/agent.unified-runtime-readiness.spec.ts)               |
| Unit / Presentation         | 审批投影、逐步/整体搭建、原子创建动效复用、拖动/视口/新图竞态、系统偏好独立性、真实几何等待和单次聚焦                                   | [`agent-approval-presentation.spec.ts`](../../../tests/unit/presentation/agent-approval-presentation.spec.ts)、[`terminal-workflow-build-choreography.spec.ts`](../../../tests/unit/presentation/terminal-workflow-build-choreography.spec.ts)、[`terminal-workflow-build-coordination.spec.tsx`](../../../tests/unit/presentation/terminal-workflow-build-coordination.spec.tsx)、[`workbench-object-motion.spec.ts`](../../../tests/unit/presentation/workbench-object-motion.spec.ts)、[`use-agent-layout-coordination.spec.tsx`](../../../tests/unit/presentation/use-agent-layout-coordination.spec.tsx)、[`workbench-layout-focus.spec.tsx`](../../../tests/unit/presentation/workbench-layout-focus.spec.tsx)、[`agent-layout-projection-timing.spec.tsx`](../../../tests/unit/presentation/agent-layout-projection-timing.spec.tsx) |
| Contract / tool protocol    | 六个画布入口与 19 个动作、三类结构独立 Schema、共源严格输入/输出、安全注解和排除的通用工具                                              | [`agent.tool-protocol.spec.ts`](../../../tests/contract/contexts/agent/agent.tool-protocol.spec.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Contract / JSON-RPC         | `0.8.0` 初始化、执行结构判别、同源画布语义、原子工作流与组合成员移动路径、自描述端口策略、稳定调用 ID 和结构化/净化错误                 | [`agent.json-rpc-tool-bridge.spec.ts`](../../../tests/contract/contexts/agent/agent.json-rpc-tool-bridge.spec.ts)、[`agent.tool-protocol.spec.ts`](../../../tests/contract/contexts/agent/agent.tool-protocol.spec.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Contract / HTTP             | 本机端点、Bearer 鉴权、1 MiB 请求体上限、完整初始化握手、精确替代注册、监听失败/并发初始化、净化请求错误和业务错误的 HTTP 200 通道      | [`agent.http-mcp-server.spec.ts`](../../../tests/contract/contexts/agent/agent.http-mcp-server.spec.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Integration / MCP lifecycle | 应用层软期限到达后真实 HTTP 端点仍接受迟到初始化并恢复 ready                                                                            | [`agent.mcp-soft-timeout-lifecycle.spec.ts`](../../../tests/integration/contexts/agent/agent.mcp-soft-timeout-lifecycle.spec.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Integration / BlockGraph    | 原子工作流、组合成员移动与细粒度工具复用真实 BlockGraph 用例、单次持久化、失败回滚与领域错误透传                                        | [`agent.block-graph-tool-adapter.spec.ts`](../../../tests/integration/contexts/agent/agent.block-graph-tool-adapter.spec.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Unit / Provider             | Codex/Claude/OpenCode/Gemini 条件注入、环境变量 Token、本服务工具允许范围、用户配置合并和可重试 launch-scope 清理                       | [`agent.codex-provider-contribution.spec.ts`](../../../tests/unit/contexts/agent/agent.codex-provider-contribution.spec.ts)、[`agent.additional-provider-contributions.spec.ts`](../../../tests/unit/contexts/agent/agent.additional-provider-contributions.spec.ts)、[`agent.opencode-provider-contribution.spec.ts`](../../../tests/unit/contexts/agent/agent.opencode-provider-contribution.spec.ts)、[`agent.gemini-provider-contribution.spec.ts`](../../../tests/unit/contexts/agent/agent.gemini-provider-contribution.spec.ts)、[`agent.session-artifact-lifecycle.spec.ts`](../../../tests/unit/contexts/agent/agent.session-artifact-lifecycle.spec.ts)                                                                                                                                                                           |

手工验收至少覆盖：

1. MCP 开启时，Agent 对“帮我搭一个前端依赖后端的终端工作流”先查看画布，可以再读取仓库确认启动命令，随后一次调用 `create_terminal_workflow` 提交至少两个终端组成的完整依赖连通图；明确流程请求不得改用 `create_terminal` 或 `create_terminal_set`，无法确认真实阶段时必须先询问。单启动单元请求使用 `create_terminal`，多个独立执行单元请求使用 `create_terminal_set`；不得拆分调用、虚构步骤、用直接启动 Shell 进程代替，或把已搭建表述为已运行。
2. 未携带或携带错误 Token 的请求不能列出或调用工具。
3. 删除终端和合并待办在批准前保留原始数据。解散组合和断开依赖直接执行并返回图变更。
4. 批准期间展示执行中状态，工具成功后当前工作面的图快照及时刷新并移除审批；失败时不得误报成功。
5. 移除 Agent 或退出应用后，旧端点和待审批调用不可继续使用。
6. 同一工作区的多个 Agent 使用不同会话端点，审批和调用不串线；同时发起图工具时按工作区串行执行且不丢失已完成变更。
7. 在没有更高优先级组织受管策略覆盖时，CleanCode MCP 工具不触发 Provider 的重复审批；需要用户确认的工具仍等待 cleancode UI 审批。
8. 任一支持 MCP 的 Provider 在 Server 无法注册或认证初始化握手超时时，Agent 仍可使用，MCP 图标以黄色状态点持续显示不可用，并在失败首次被当前作用域观察到时发送一次可自动关闭的应用警告通知；不得使用整行内联提示或把失败伪装成 MCP 已可用。
9. Agent 完成终端工作流后只排列精确相关终端；提交成功后优先从发起 Agent 边缘连续演出，逐步模式按稳定拓扑顺序逐个搭建，整体模式让终端同时进入，节点接近落位后连线、明确请求的组合最后收束，启动窗口分别不超过 8s 与 1.4s；工作流创建在演出开始时用一次可中断聚焦同时框住发起 Agent 和本次最终可见结果，聚焦最大为 `100%` 且在范围较大时自动缩小，组合创建或成员移动只局部框住结果。搭建只编排时机、起点、顺序和连线，节点出现复用画布原子创建动效。聚焦复用弹簧控制器，用户平移/缩放立即取消，新图更新中断并接续最新事实。
10. 为两个可能并行运行的项目或 worktree 搭建本地服务工作流时，Agent 对已有惯用端口默认写入 `preferred` 与经仓库确认的环境变量或参数注入；没有惯用端口时使用 `auto`；只有明确不可变端口约束时才写入 `fixed`，并在最终说明中报告策略和注入方式而不是声称已经获得实际端点。

## 第二阶段候选：运行态 MCP（尚未实现）

本节只记录已确认的后续设计方向，**不属于当前工具目录、当前协议或当前验收事实**。当前 `tools/list` 不得暴露以下名称，Agent 也不得声称可以通过 CleanCode MCP 启动、查询或停止工作流：

- `start_terminal_workflow`
- `get_terminal_workflow_run`
- `stop_terminal_workflow`

进入第二阶段实现前，必须单独完成 Spec、Plan 和 TDD，并满足以下前置约束：

1. Run 上下文继续拥有运行实例、状态机、任务/服务就绪、失败传播和停止语义；Agent 只拥有 MCP 协议、审批和审计，不复制 Run 规则。
2. 启动输入必须绑定精确项目、工作区和计划版本/图修订，执行期间使用不可变计划，避免画布并发修改改变已经开始的运行。
3. 每次启动返回唯一 `runId`；查询和停止必须使用精确 `runId` 与原工作区作用域，不能用“当前运行”等模糊目标。
4. Run 必须串行化同一作用域的启动/停止，并隔离旧运行的迟到回调，防止状态或输出串入新运行。
5. 启动和停止都属于影响真实进程的动作，必须设计独立 cleancode UI 审批；Provider 工具允许范围不得替代产品审批。
6. 状态查询只返回稳定、有限的运行状态与节点摘要；第一版不得通过 MCP 暴露无限原始终端输出或日志流。
7. 会话释放、应用退出和工作区切换时必须明确运行是否继续、停止或转交，不得沿用当前易失审批的隐含行为。

第二阶段完成后，才能把这些工具迁入“当前工具目录”，并同步 Run 文档、上下文地图、UI 契约、协议版本、实现入口和验证矩阵。

## 维护规则

新增、删除或重命名工具时，必须在同一任务中同步：

1. `AgentToolName` 与 `AgentToolProtocol` 的工具定义和输入 Schema。
2. `ExecuteAgentToolUseCase` 的命令类型、路由、输出和审计。
3. 目标上下文应用层端口、适配器和业务用例。
4. 审批策略；破坏性能力默认先设计独立 UI 审批，不得依赖 Agent 自批。
5. 工具协议、JSON-RPC、HTTP、应用层和必要的集成测试。
6. 本文的当前工具目录、实现入口和验证矩阵。

改变监听范围、Token 传递、会话注销或 Provider 注入方式时，必须同步安全不变量、Provider contract 和相关测试。改变用户可见审批或 Agent 控制台行为时，还必须同步 UI 契约和表现层测试。

改变画布对象语义时必须先修改共享[画布语义契约](../../product/canvas-semantic-contract.md)及其结构化代码投影，再由 `AgentToolProtocol` 生成 MCP/Provider 说明并同步 JSON-RPC、工具协议契约测试和本文；Agent 侧不得建立第二套分类规则。改变工具安全注解时仍须同步协议与测试；安全注解必须描述真实副作用，不得用来替代 Agent 领域审批策略。

未来新增的 CleanCode MCP 工具自动进入当前 Server 的 Provider 精确允许范围。新增工具前仍必须明确业务事实 owner、真实安全注解、cleancode 内部审批策略和审计行为，不得把 Provider 原生允许范围当作业务授权。

未来的运行、日志或自定义积木能力必须先明确所属限界上下文和应用层端口，再通过独立 Spec 实现。它们在代码与契约测试落地前只能作为未来方向，不得写入本文件的当前工具目录，也不得在架构文档中列为已经必须实现的协议事实。
