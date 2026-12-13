# 上下文地图

## 文档地位

本文记录 cleancode 当前已实现限界上下文、事实 owner 和跨上下文协作契约。架构原则与依赖规则仍以[架构文档](architecture.md)为唯一事实来源；本文只把当前代码中的协作关系集中可视化。

## 当前上下文

| 上下文            | 状态   | 核心聚合                                                | 拥有的事实                                                                                          |
| ----------------- | ------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Project           | 已实现 | `Project`、`ProjectRegistry`、`WorkspaceInitialization` | 项目目录、稳定工作区身份、类型/目录/显示名/Git 绑定、当前工作区、最近项目目录、默认内容与初始化进度 |
| Todo              | 已实现 | 待办清单                                                | 管理项目清单的条目、状态、排序、附件与合并来源                                                      |
| BlockGraph        | 已实现 | `BlockGraph`、`BlockTemplateLibrary`                    | 终端积木、组合、布局、执行配置、依赖连接和应用级模板快照                                            |
| CanvasDiagram     | 已实现 | 工作区图解                                              | 图形、关系、注释、源码引用、作图者、内容版本与位置                                                  |
| CanvasImage       | 已实现 | 画布图片                                                | 物理工作区内的图片原图、位置、裁剪范围与笔迹                                                        |
| CanvasArrangement | 已实现 | `CanvasArrangement`                                     | 跨类型画布对象的视觉堆叠身份、有序成员、锚点与已提交遮挡顺序                                        |
| Run               | 已实现 | `TerminalSession`、`ForegroundJob`、`WorkflowRun`       | 类型化终端 owner、PTY/模型/视图、前台任务、端口、工作流和节点状态                                   |
| Agent             | 已实现 | `AgentSession`                                          | Agent 身份、固定 Provider、session ref、独立执行目录、launch/activity、MCP、审批和审计              |
| Plugin            | 规划中 | 尚无                                                    | 尚未形成当前领域模型、用例或持久化事实                                                              |

`src/platform` 是最外层 composition root 与 Electron 适配层，不是限界上下文。`src/presentation` 负责跨上下文应用外壳与派生视图，也不拥有领域事实。

## 当前协作总览

```txt
Project application
  -> WorkspaceInitializationContentPort
  -> Platform adapter
  -> BlockGraph template preparation / instantiation, Agent creation, Run workflow start

Project application
  -> WorkspaceAgentLifecyclePort
  -> Platform adapter
  -> AgentSessionService lifecycle leases

Project application
  -> WorkspaceRunLifecyclePort
  -> Platform adapter
  -> RunLifecycleService lifecycle leases

BlockGraph application
  -> TerminalRunLifecyclePort
  -> Platform adapter
  -> RunLifecycleService lifecycle leases

Agent application
  -> AgentRuntimeScopeValidationPort
  -> Platform adapter
  -> ValidateProjectWorkspaceScopeUseCase

Agent application
  -> AgentTerminalRuntimePort
  -> RunAgentTerminalRuntimeAdapter
  -> Run TerminalSessionService / ForegroundJob

Run application
  -> TerminalLaunchEnvironmentPreparationPort
  -> Platform adapter
  -> Agent ordinary-terminal launch decoration

Run application
  -> RunRuntimeScopeValidationPort
  -> Platform adapter
  -> ValidateProjectWorkspaceScopeUseCase

Run application
  -> TerminalLaunchPlanPort / TerminalWorkflowPlanPort
  -> BlockGraph adapters
  -> GetTerminalLaunchPlanUseCase / BuildTerminalWorkflowPlanUseCase

Presentation
  -> BlockGraph template use cases
  -> instantiate exact graph scope
  -> Run TerminalWorkflowService (only for place-and-run)

Presentation canvas arrangement action
  -> BlockGraph / Agent layout use cases
  -> CanvasArrangement stack use cases

Presentation successful canvas drag
  -> SaveCanvasLayerOrderUseCase
  -> CanvasArrangement workspace repository

Presentation canvas stack / detach / stack drag / organization / grid
  -> CommitCanvasLayoutUseCase
  -> CanvasLayoutCommitPort
  -> existing BlockGraph / Agent layout and CanvasArrangement stack use cases

Platform workbench restore
  -> BlockGraph / Agent snapshots and CanvasImage / CanvasDiagram identities
  -> ReconcileCanvasArrangementUseCase

Agent application
  -> AgentBlockGraphToolPort
  -> BlockGraphAgentToolAdapter
  -> BlockGraph application use cases
```

端口由需要外部能力的调用方上下文拥有；适配器负责把该稳定契约连接到提供方公开的应用层用例。Platform 只装配对象，不重新定义业务规则。

模板库虽然是应用级持久化数据，领域事实仍由 BlockGraph 上下文拥有。Platform 只提供独立 JSON 仓储和 IPC 装配；Presentation 只投影选择、放置与管理交互。Run 不读取模板，只接收模板实例化后由 BlockGraph 生成的既有工作流计划。

CanvasArrangement 引用 BlockGraph、Agent、CanvasDiagram 和 CanvasImage 公开的稳定对象身份。图片参与层级顺序，图片内容与位置由 CanvasImage 拥有。用户提交整理时，先通过各 owner 的应用入口提交对象位置，再提交或移除视觉堆叠关系；整理动作部分失败时执行补偿并只保留 owner 已提交事实。成功拖动在位置提交后通过独立层级用例保存该工作区的稳定对象顺序；层级写入失败只撤销临时提升，不回滚已保存位置。吸附、解除吸附、堆叠拖动、全画布整理与网格的提交和补偿由 `CommitCanvasLayoutUseCase` 统一编排，调用方 CanvasArrangement 拥有 `CanvasLayoutCommitPort`；App Shell 将公开 DTO 和布局计划转换为精确对象位置，并把端口操作适配到已经由 Platform 装配的 BlockGraph、Agent 和堆叠用例入口，不新增 IPC 或访问仓储。位置写入批次全部结束后才能补偿，恢复包含流程每个终端的原始坐标。工作台恢复时，Platform 将 BlockGraph、Agent DTO 与 CanvasImage、CanvasDiagram 提供的对象 ID 投影为仍有效的规范对象键，CanvasArrangement 在自己的事务中清理失效堆叠与层级引用，并解散不足两个成员的堆叠；层级引用包含流程与折叠组合中的存活终端。详细规则见[画布视觉整理](../contexts/canvas-arrangement/canvas-arrangement.md)。

## Project 启动恢复与服务 owner 只读投影

Project 的 `RestoreRememberedProjectsUseCase` 拥有恢复编排，通过 `RememberedProjectLoadPort` 接入 Platform 的工作台加载适配器；ProjectRegistry 拥有当前项目回退策略。加载不持有登记簿事务，最终重读并串行提交选择修复，保留加载期间的新选择和项目移除结果。工作台 DTO 留在 Platform，不进入 Project 的领域或应用契约。

服务端口冲突的 owner 名称由 Platform 适配器消费 `FindProjectByDirectoryUseCase` 和 BlockGraph 的 `FindDefaultGraphSnapshotUseCase` 返回的 DTO 投影，不直接查询两侧仓储。图查询只读取既有快照；不得复用会初始化缺失图的 `GetDefaultGraphUseCase`。

## Project 到 BlockGraph、Agent 与 Run：工作区默认内容

Project 拥有 `WorkspaceInitializationContentPort` 和逐项初始化用例，Platform 适配器调用 BlockGraph 的冻结/实例化、Agent 的显式创建以及 Run 的既有工作流启动服务。Project 只持有初始化选择、目标作用域、对象身份和启动请求进度，不拥有模板正文、Agent 会话或真实运行状态。

BlockGraph 与 Agent 分别原子保存对象及创建凭据，避免调用方进度保存失败造成重复创建；Run 仍独占 PTY、计划、就绪和停止语义。App Shell 负责模板与 Agent 的联合落位、统一相机、应用设置中的默认内容配置和恢复操作；读取工作区可收敛已确认失效的初始化项，但不创建对象或启动进程。模板可用身份与私有冻结快照经 BlockGraph 应用查询提供，Project 用例统一拥有配置清理；App Shell 接收规范配置结果并复用全局通知。跨上下文装配见 [`workspaceInitializationRuntime.ts`](../../src/platform/electron-main/workspaceInitializationRuntime.ts)。

## Project 到 Agent：工作区所有权变更

| 项目             | 说明                                                                                                                                                                                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 发起方           | Project                                                                                                                                                                                                                            |
| 调用方拥有的端口 | `WorkspaceAgentLifecyclePort`                                                                                                                                                                                                      |
| 提供方           | Agent 的 `AgentSessionService`                                                                                                                                                                                                     |
| 触发条件         | 物理 worktree 归档/移除、目录重绑定或从登记簿移除项目                                                                                                                                                                              |
| 契约             | Project 写用例按目录串行，登记簿 RMW 另行全局串行；归档在 Agent 排空后复查工作树；以 release/resolve/quarantine 结束 lease；仅权威 Git 检查成功后同步并 resolve；失败时恢复旧作用域。默认工作区分支 checkout 不触发 Agent 生命周期 |
| 禁止             | Project 直接读取 Agent 聚合、PTY 映射或 thread 仓储                                                                                                                                                                                |

详细语义见[项目与分支工作区生命周期](../contexts/project/workspace-lifecycle.md)和 [Agent 与会话生命周期](../contexts/agent/agent-session.md)。

## Project 到 Run：工作区运行资源变更

| 项目             | 说明                                                                                                                                                                                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 发起方           | Project                                                                                                                                                                                                                                                                                                               |
| 调用方拥有的端口 | `WorkspaceRunLifecyclePort`                                                                                                                                                                                                                                                                                           |
| 提供方           | Run 的 `RunLifecycleService`                                                                                                                                                                                                                                                                                          |
| 触发条件         | worktree 归档、移除项目，以及权威 Git 同步发现物理工作区已消失或同一 `workspaceId` 的目录变化；分支或显示名变化不触发                                                                                                                                                                                                 |
| 契约             | 先阻止匹配作用域的新启动，再等待在途启动并硬清理 PTY、探测器和端口租约；一次 Git 同步涉及多个工作区时通过 `disposeWorkspaces` 共用一个项目级 lease，同时按 workspace key 独立保留 quarantine；Project 持有 release/resolve/quarantine lease 直至外部状态与持久化提交收束；后续权威同步或重新打开项目可解除 quarantine |
| 禁止             | Project 直接读取 Run 会话表、进程、租约或实际端点                                                                                                                                                                                                                                                                     |

应用退出由 Platform 触发 Run 的全局硬清理，不经过 Project 聚合；这只是 composition root 的资源释放，不产生新的项目事实。

## BlockGraph 到 Run：终端删除清理

| 项目             | 说明                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 发起方           | BlockGraph                                                                                                                                             |
| 调用方拥有的端口 | `TerminalRunLifecyclePort`                                                                                                                             |
| 提供方           | Run 的 `RunLifecycleService`                                                                                                                           |
| 触发条件         | 删除单个终端积木、完整流程或终端组合                                                                                                                   |
| 契约             | 图校验通过后，删除提交前用一个租约阻止并硬清理该项目/工作区的精确终端集合；保存成功 resolve，清理已确认但保存失败 release，清理结果不确定时 quarantine |
| 禁止             | BlockGraph 直接停止 PTY、释放端口租约或读取 Run 内部状态                                                                                               |

## Agent 到 Project：创建与运行时作用域有效性

| 项目             | 说明                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 发起方           | Agent                                                                                                                                                                          |
| 调用方拥有的端口 | `AgentWorkspaceCreationScopePort`、`AgentRuntimeScopeValidationPort`                                                                                                           |
| 提供方           | Project 的 `ValidateProjectWorkspaceScopeUseCase`                                                                                                                              |
| 触发条件         | 保存新 Agent；每次附加，以及挂起恢复、MCP 重配等任何 Agent PTY 启动                                                                                                            |
| 契约             | 项目仍被记住，项目 ID、稳定 `workspaceId` 和物理目录匹配；Git 分支只作为 launch 元数据；创建校验与 Project 写操作共享项目事务；运行时校验由 Platform 同时确认 Agent 定义仍存在 |
| 禁止             | Agent 直接读取 Project/ProjectRegistry 聚合或仓储                                                                                                                              |

该校验是 lifecycle lease 的提交后防线：即使旧 renderer 命令在 lease resolve 后才抵达，已删除 Agent、已归档物理工作区或已遗忘项目也不能重新启动 Agent terminal 或 Provider launch。默认工作区分支变化不会产生新的 Agent 作用域。

## Agent 到 Run：Agent terminal 与前台任务

拖放整条待办或其中一个链接、截图时，工作台通过 Todo 的 `ProjectTodos.prepareForAgent` 读取内容。Todo 按项目核对条目与附件归属，返回正文与图片路径。拖放标题或备注里的选区时，Todo 表现层直接提供起拖时选中的文字。工作台通过 `AgentSessionService.write` 把正文交给松手处的 Agent，并按 Provider 与输入框能力将图片作为原生附件或正文中的文件路径交付。输入携带该次前台任务的 launch ID 与 generation，Agent 在每次写入前核对当前任务。Run 继续拥有 PTY 写入，Todo 维护清单状态、次序和附件归属。

| 项目             | 说明                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 发起方           | Agent                                                                                                                  |
| 调用方拥有的端口 | `AgentTerminalRuntimePort`                                                                                             |
| 提供方           | Run 的 `TerminalSessionService`、类型化 agent owner、共享终端模型/视图和 `ForegroundJob`                               |
| 适配器           | Agent infrastructure 的 `RunAgentTerminalRuntimeAdapter`                                                               |
| 契约             | Agent 传入稳定 owner 和结构化 Provider launch plan；Run 返回 terminal/view identity 和权威前台任务事件                 |
| Agent 所有权     | 固定 Provider、session ref、launch generation、activity、MCP、审批与审计                                               |
| Run 所有权       | PTY、shell、`sessionId + runId + generation`、输出 sequence、snapshot、view lease、ForegroundJob started/exit          |
| 禁止             | Run 导入 Agent 聚合或 Provider 类型；Agent 访问 Run 会话表/PTY map；agent owner 参与 BlockGraph 工作流、组合或端口治理 |

Provider CLI 退出只结束 Agent launch，不能被解释为 `TerminalSession` 退出。Agent 删除、挂起和项目生命周期清理通过该端口终止 terminal；普通键盘输入和原始 `Ctrl+C` 仍由 Run 写入当前 PTY。

## Run 到 Agent：普通终端 launch decoration

| 项目             | 说明                                                                                                                                                                                                                                                        |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 发起方           | Run                                                                                                                                                                                                                                                         |
| 调用方拥有的端口 | `TerminalLaunchEnvironmentPreparationPort`                                                                                                                                                                                                                  |
| 提供方           | Agent 的 `TerminalAgentActivityEnvironmentService`                                                                                                                                                                                                          |
| 适配器           | Platform 的 `TerminalAgentActivityIntegrationAdapter`                                                                                                                                                                                                       |
| 触发条件         | 用户创建明确启用 Agent activity integration 的普通终端 generation                                                                                                                                                                                           |
| 契约             | Run 传入完整 terminal scope 与固定 `terminalSourceTheme`；Agent 返回稳定 command shim 环境和可选 provider-neutral private output-control descriptor。Run 只在理解该 descriptor 时原子注入私有环境，并在输出进入权威模型前消费匹配 token 的显式 control span |
| Agent 所有权     | CLI launch spec、shim、Hook、activity invocation，以及 Codex 是否需要 Win32 console-theme probe 的声明                                                                                                                                                      |
| Run 所有权       | `terminalSourceTheme`、PTY、Console bridge 的激活、输出 gate、权威模型、持久化和 view 广播                                                                                                                                                                  |
| 禁止             | Run 按 Provider ID 分支；Agent 读取或解析 PTY 输出；Agent 取得 xterm palette 或模型所有权；普通 PowerShell bootstrap 全局固定 ConsoleColor；把随机 token、环境变量或终端输出写入诊断日志                                                                    |

该协作把“哪个 CLI 需要宿主 probe”与“如何安全提供宿主 probe”分开：当前只有 Windows Codex launch spec 声明该能力，Run gate 只理解版本化 transport descriptor，不理解 Codex 或 activity。descriptor 的私有环境不并入公开 process environment；旧 Terminal Provider 或旧 NodePty adapter 忽略未知字段时不会触发 shim setter，因此保持安全降级而不是产生未过滤的 ConPTY SGR。shim 只发送显式技术控制帧，不从 Provider 正文推断 activity；绝对路径或绕过稳定 `PATH` shim 的命令继续诚实降级。

## Run 到 Agent：终端生命周期与输出观察

| 项目             | 说明                                                                                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 发起方           | Run                                                                                                                                                                  |
| 调用方拥有的端口 | `TerminalSessionLifecycleObserverPort`                                                                                                                               |
| 提供方           | Agent 的全局 `AgentActivityRegistry`                                                                                                                                 |
| 适配器           | Platform 的 main Agent activity runtime                                                                                                                              |
| 触发条件         | 当前完整 terminal generation 结束，或输出通过 Run 当前身份检查并被权威模型接纳                                                                                       |
| 契约             | 结束事件释放精确 generation；输出事件只携带完整 scope 与单调 sequence，用于重排尚未发布的完成静默窗。观察器失败 fail-open，不能改变输出接纳、renderer 投递或生命周期 |
| 禁止             | Run 导入 Agent 类型或解析 Provider；Agent 读取 PTY 输出正文、取得模型所有权，或从 sequence 推断新的 activity 状态                                                    |

该反向观察只传递 Run 已拥有的生命周期和输出顺序事实，不把 Agent completion 变成 Run 状态，也不改变 Agent 到 Run 的 terminal/前台任务调用方向。

## Run 到 Project：终端运行作用域有效性

| 项目             | 说明                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 发起方           | Run                                                                                                                      |
| 调用方拥有的端口 | `RunRuntimeScopeValidationPort`                                                                                          |
| 提供方           | Project 的 `ValidateProjectWorkspaceScopeUseCase`                                                                        |
| 触发条件         | 每次普通终端、直接启动命令和工作流节点 PTY 启动                                                                          |
| 契约             | 项目仍被记住，项目 ID、项目目录、稳定 `workspaceId` 和物理目录匹配；Git 分支不参与身份校验；失败统一为 `RUN_SCOPE_STALE` |
| 禁止             | Run 直接读取 Project/ProjectRegistry 聚合或仓储                                                                          |

该校验与 `RunLifecycleService` 启动闸门共同防止迟到的 renderer 命令在物理工作区归档、删除终端或移除项目后复活旧作用域；默认工作区 checkout 继续使用原作用域。

## Run 到 BlockGraph：终端启动与工作流计划

| 项目             | 说明                                                                             |
| ---------------- | -------------------------------------------------------------------------------- |
| 发起方           | Run                                                                              |
| 调用方拥有的端口 | `TerminalLaunchPlanPort`、`TerminalWorkflowPlanPort`                             |
| 提供方           | BlockGraph 的 `GetTerminalLaunchPlanUseCase`、`BuildTerminalWorkflowPlanUseCase` |
| 返回             | 单终端、指定依赖子图或精确终端组合启动时不可变的命令、执行配置与拓扑计划 DTO     |
| 后续所有权       | Run 的 `WorkflowRun` 独立维护运行状态，不反写 BlockGraph                         |
| 禁止             | Run 直接读取 BlockGraph 仓储、聚合或表现层图对象                                 |

端口策略和注入方式随计划从 BlockGraph 进入 Run；实际端口、租约、监听者检查和运行事件只由 Run 拥有。详细语义见[积木图模型](../contexts/block-graph/block-graph.md)、[终端依赖工作流](../contexts/run/terminal-workflow.md)和[本地服务端口治理](../contexts/run/service-port-management.md)。

## Agent 到 CanvasDiagram

Agent 的执行用例通过调用方端口 `AgentDiagramToolPort` 操作[画布图解](../contexts/canvas-diagram/canvas-diagram.md)。创建时通过公开快照提供 Agent、积木和组合的位置，Platform 补充图片占用。图解上下文提交后独立通知窗口。图解的源码跳转与追问由 App Shell 协调 Project 文件面板和 Agent 输入通道。图解内的箭头与分组不参与终端执行和视觉堆叠。

## Agent 到 BlockGraph：原生 MCP 工具

| 项目              | 说明                                                                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 发起方            | Agent                                                                                                                                                      |
| 调用方拥有的端口  | `AgentBlockGraphToolPort`                                                                                                                                  |
| 提供方            | BlockGraph 的图查询/变更、执行配置、连接、确定性布局和计划构建用例                                                                                         |
| Agent 所有权      | 工具协议、会话鉴权、审批、调用状态、同工作区 MCP 串行、审计，以及稳定 Agent 身份与布局                                                                     |
| BlockGraph 所有权 | 图结构、执行配置、依赖规则、布局策略、计划校验、事务变更和持久化                                                                                           |
| 协作契约          | Agent 应用层把当前工作区全部 Agent 的已保存布局注入为无优先级 `canvasRegions`；模型输入不得提供或伪造这些身份事实，BlockGraph 再与图内顶层对象共同决定空位 |
| 禁止              | MCP/JSON-RPC 适配器直接写图 JSON、调用聚合、决定布局规则或修改 React 状态                                                                                  |

详细语义见 [cleancode 原生 MCP](../contexts/agent/cleancode-mcp.md)。

## 错误归属与传递

Project、BlockGraph、CanvasArrangement、Run 和 Agent 分别拥有自己的 Domain 错误类及 Application 错误声明。基础设施使用所属上下文的应用错误工厂；上下文边界继续传递稳定错误码和 DTO，不导入对方领域错误类。共享内核只持有基础结构、公共错误与结构化传输工具；Platform 组合公开错误码声明完成 IPC 已知码校验，Run Provider 则只接受本上下文及公共码。

Project 初始化记录保存外部失败标识并拥有重试、跳过和进度策略，不拥有其他上下文的错误词表。新增外部上下文错误不要求修改 Project 的领域错误清单。

### Agent → Todo

Agent 的 `ExecuteAgentToolUseCase` 通过 `AgentTodoToolPort` 将已鉴权会话的项目 ID 传给 Todo 的 `TodoTools`。Platform 将此端口接到与桌面 IPC 共用的项目仓储。Agent 管理权限和审批，Todo 在同一项目内核对条目 ID 与版本并提交清单。桌面按通知中的项目 ID 刷新对应清单。

## 非跨上下文关系

- Presentation 调用应用层用例、订阅 IPC 事件并形成派生视图，不是上下文之间的数据后门。
- Platform 注册 IPC、创建仓储和适配器、连接端口，不拥有 Project、BlockGraph、Run 或 Agent 业务状态。
- Shared Kernel 只容纳稳定且确实被多个上下文共同使用的错误/契约；当前由它拥有规范画布对象身份 `projectId + workspaceId + objectKind + objectId`，以及供 BlockGraph、模板、Presentation 和 Agent 指引共同消费的纯[画布执行语义契约](../product/canvas-semantic-contract.md)。前者构造 owner key，后者只分析完整流程、顶层执行单元与组合资格；两者都不拥有 BlockGraph 状态，也不得被用于规避应用层端口边界。分支、目录和显示名不得进入规范身份。
- JSON 文件、PTY、Git CLI、HTTP Server、Codex、Claude Code 和 OpenCode CLI 都是基础设施细节，不是新的限界上下文。

## 规划中的 Plugin

Plugin 目前只有产品与架构方向，没有 `src/contexts/plugin` 实现、聚合、用例、端口或持久化格式。未来开始实现前必须先通过独立 Spec 明确：

- 插件声明与已安装实例的聚合边界。
- 插件可以贡献哪些积木类型、动作和运行器。
- 能力授权、版本兼容、迁移与失败隔离。
- Plugin 与 BlockGraph、Run、Agent 的端口归属。

在这些内容实现并由测试保护前，任何文档不得把 Plugin 写成当前可用能力。

## 维护规则

新增跨上下文调用时，必须在同一任务中：

1. 明确发起方、事实 owner 和调用方拥有的应用层端口。
2. 让适配器只调用提供方公开用例，不暴露聚合或仓储。
3. 在 Platform composition root 完成装配。
4. 增加低层规则测试和必要的契约/集成测试。
5. 更新本文与相关上下文专文。
