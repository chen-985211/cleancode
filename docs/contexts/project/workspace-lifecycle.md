# 项目与分支工作区生命周期

## 文档地位

本文是当前已实现 Project 上下文的统一维护入口，描述项目登记、分支工作区、Git 绑定、生命周期规则、跨上下文协作和验证入口。

全仓分层、依赖方向和事实来源以[架构文档](../../engineering/architecture.md)为准；用户可见交互以 [UI 契约](../../product/ui-contract.md)为准。

## 能力状态与范围

Project 上下文当前负责：

- 创建或打开本地项目，并保存项目元数据。
- 记住、手动排序和移除最近项目目录，并持久化项目顺序与当前项目选择。
- 维护具有稳定 `workspaceId` 的默认物理工作区与 Git worktree 工作区。
- 创建新分支 worktree、切换当前工作区、归档 worktree。
- 按项目读取 GitHub Issues，并把显式选择的 Issue 关联到稳定工作区身份。
- 检查真实 Git 状态，并把分支与 worktree 重新同步到项目模型。
- 按稳定工作区身份解析当前物理目录，并请求操作系统用受支持的外部入口打开该目录。
- 按当前工作区身份列出目录、筛选相对路径和读取文本预览。
- 在归档 worktree、同步失效或目录重绑定的物理工作区、移除项目时，协调对应 Agent 与 Run 运行时。
- 从首次项目读取开始串行同一项目的创建、同步、选择、checkout、归档和移除写事务。

当前不负责合并、变基、解决冲突、删除真实 Git 分支或托管远程仓库。

## 统一语言

| 术语       | 含义                                                                 |
| ---------- | -------------------------------------------------------------------- |
| 项目       | 由稳定 ID、名称、项目根目录和一组分支工作区组成的本地工作对象        |
| 项目登记簿 | 最近打开项目目录的去重、有序列表                                     |
| 当前项目   | 当前工作面使用的唯一项目；属于项目登记簿中的一个项目或为空           |
| 默认工作区 | `workspaceKind = default`、物理目录等于项目根目录的固定工作区        |
| 分支工作区 | `workspaceKind = linked-worktree`、具有独立 worktree 目录的工作区    |
| 当前工作区 | 当前工作面使用的唯一工作区                                           |
| 工作区身份 | 项目内稳定且与目录、显示名、Git 初始化状态和分支无关的 `workspaceId` |
| Git 绑定   | 工作区当前检出的分支元数据；非 Git 项目的默认工作区绑定为 `null`     |
| 同步       | 读取真实 Git 仓库与 worktree 状态，并更新 `Project` 中的工作区快照   |
| 归档工作区 | 删除 worktree 并从项目移除工作区，但不删除对应 Git 分支              |

## 聚合与事实所有权

Project 上下文拥有以下聚合根：

- `Project`：拥有项目目录、稳定工作区身份、工作区类型、目录、显示名、Git 绑定和当前工作区选择。
- `ProjectRegistry`：拥有最近项目目录列表、当前项目选择和添加项目时使用的目录选择器位置；它不复制项目业务状态。
- `WorkspaceInitialization`：拥有一次工作区内容初始化的目标、冻结选择、逐项创建进度与启动请求凭据；项目默认内容是按 `projectId` 保存的独立配置值，不是现有画布的来源。

`Project.create` 总是创建一个具有随机稳定 `workspaceId`、`workspaceKind = default`、显示名 `main` 的当前工作区；其目录等于项目目录，初始 Git 绑定为 `null`。打开项目或执行同步后，应用层再根据真实 Git 状态更新绑定与 worktree 列表。`main` 是显示名而不是身份。

Project 领域错误由 `ProjectDomainError` 拥有，应用与 GitHub/文件系统/系统能力失败经 `ProjectErrors` 构造。初始化项的 `errorCode` 是外部失败的观测标识；恢复时校验其非空大写标识格式，不枚举其他上下文的错误词表，新增外部错误不改变 Project 记录格式。模板失效清理仍只识别既有端口契约明确的不可用结果。

## 项目与工作区不变量

1. 当前创建、同步和归档用例始终保留默认工作区；默认工作区不能被归档。
2. 同一项目只能有一个当前工作区；恢复到多个当前项时只保留第一个。
3. `workspaceId` 在项目内唯一且不因 Git 初始化、分支 checkout、显示名或目录元数据更新而改变；Git 分支绑定在项目内唯一。
4. 普通新建分支工作区后，它成为当前工作区，其他工作区取消当前状态。Issue 后台创建只登记工作区与关联，保留当前选择；界面接受创建结果后通过显式工作区切换保存当前工作区和当前项目。
5. 默认工作区不能归档；只有 linked-worktree 工作区可以归档，包含 detached HEAD。
6. 归档当前 worktree 后，当前工作区回退到默认工作区。
7. 同步时以真实 worktree 为准清理失效工作区；原当前工作区消失时回退到默认工作区。
8. 项目登记簿忽略空目录、去重，并把最近记住的目录放在最前面。
9. 当前项目必须为空或属于项目登记簿；选择项目不改变登记簿顺序。
10. 移除当前项目时回退到登记簿中的第一个剩余项目；登记簿为空时当前项目为空。
11. 手动排序只能移动已经记住的项目，排序前后的项目集合与当前项目选择必须保持不变。
12. 目录选择器位置只在项目成功加入登记簿时更新为所选项目的父目录；项目选择、排序、移除和取消添加不得改写它。

Issue 创建、重试和恢复都遵循同一选择边界：创建用例不得持久化导航选择，返回的目标工作台投影只用于加载目标内容。用户在等待期间选择其他项目或工作区时，创建仍完成登记，但不发起迟到导航。显式工作区切换按请求顺序完成工作区选择、工作台加载与当前项目保存；即使目标仍是界面上显示的当前工作区，只要另一次切换尚未完成，也必须提交这次新选择。

显式切换时重新读取并校验项目，工作区选择未变化时省去重复写入。画布和 Agent 按目标工作区读取。切换已打开的项目时，只允许复用该项目目录、项目 ID 和工作区 Git 绑定均匹配的分支导航结果。首次加载和项目变更重新查询，移除项目时释放对应记录。切入目标工作区后立即同步真实 Git 状态，分支列表或 worktree 锁变化也要刷新导航。复用只用于显示，checkout、归档等操作仍独立校验真实 Git 状态。

## 工作区文件

Project 从项目登记簿和当前工作区解析真实目录。文件列表、搜索与正文均读取该目录中的磁盘内容。相对路径在主进程内校验，目录遍历排除 Git 内部元数据和符号链接。名称筛选对工作区执行有界搜索，跳过依赖目录。依赖目录仍可手动展开。用户更换筛选条件或关闭侧栏时，主进程停止该窗口的旧搜索。

工作区文件读取支持 512 KiB 以内的 UTF-8 文本，以及 32 MiB 以内的图片和 PDF。主进程在同一已校验文件句柄上识别图片或 PDF 并限制读取字节数。小型 UTF-8 SVG 以文本返回，可预览或编辑。媒体预览只读，其他二进制和超限文件返回对应状态。Markdown 内的本地图片使用同一工作区读取边界。

文件保存与工作区切换共用项目事务。保存时核对当前工作区及磁盘实际检出的分支，在同一文件系统中暂存新内容并原子替换，保留 UTF-8 BOM、所有者、访问权限和扩展属性。保存副本与回滚副本位于同一文件系统中 Git 无法加入索引的私有目录。分离检出时，读取和保存均核对提交 OID。确认成功前，核对实际被替换的版本与保存请求，并再次验证工作区。如果外部编辑器或命令行切换分支抢先改变了目标，则恢复相应的磁盘版本。无法保留权限或文件系统不支持安全替换时，保存失败，草稿留在窗口中。

从图解打开源码时，Project 复用当前物理工作区的文件面板、路径校验与编辑文档，在当前草稿中定位行号区间或唯一匹配的符号。若引用附带关键行，先在外层范围核对符号，再高亮其中的关键行。高亮仅作用于编辑器显示，不修改草稿或创建文本选区。文件读取、保存及冲突处理仍由 Project 负责。

文件侧栏打开时订阅当前工作区。主进程按需监听列出、搜索和预览涉及的目录，合并磁盘变动后通知所属窗口。窗口重新读取受影响的数据。关闭面板、切换工作区或销毁窗口会释放对应订阅。

源代码管理复用同一工作区目录解析。Git 的索引与工作树提供当前变更，检出提交及其父提交提供历史和逐文件差异。文件面板打开期间，窗口随文件变动、恢复焦点以及可见期间的定期核对刷新 Git 状态。变更树和分支图标的计数使用同一份结果，计数按工作区相对路径去重。进入源代码管理后按需读取历史，分页固定到查询时的提交 ID，节点详情按首个父提交对比，根提交按空树对比。历史文件内容只读，展开和收起只影响当前窗口的展示状态。

提交图从 Git 状态读取当前分支实际配置的上游，并以本地远程跟踪引用确认其提交 ID。同名分支或相同的提交 ID 不足以确定跟踪关系。上游与 `refs/remotes/origin/main` 为同一引用时，只展示上游角色。

提交归属以本地远程跟踪引用 `refs/remotes/origin/main` 为准。首次查询固定检出提交和该引用的提交 ID，从两者的全部最佳共同祖先沿父提交关系识别共有历史，后续分页沿用同一次比较。引用移动后随 Git 状态刷新重新比较。引用缺失或比较不可用时保留历史，浅克隆中仅标记能够确认的共有提交。浏览提交图不主动从远端拉取，也不写入项目快照。

逐文件差异按所选新旧路径精确匹配。未跟踪的符号链接通过工作区内已校验的父目录读取，预览内容为链接保存的目标路径。浅克隆边界由提交对象中的父提交记录判定，缺少第一父提交时返回历史不完整状态，获取父提交后可重试。

## 外部打开工作区

外部打开是 Project 应用能力，不改变 `Project`、`ProjectRegistry`、Git 绑定或当前工作区。Renderer 只提交项目目录、`workspaceId` 和固定目标 `vscode | folder`；应用用例必须在执行时重新读取 Project，并以匹配工作区快照中的 `directory` 作为唯一目标目录。默认工作区因此打开项目根目录，linked-worktree 打开自身独立目录。工作区已经消失时必须拒绝，不能退回项目根目录或使用 Renderer 缓存的物理路径。

VS Code 可用性来自操作系统当前注册的 `vscode://` 协议处理程序，是不持久化的瞬时能力；打开时必须再次确认注册并使用固定 `vscode://file/` 协议。文件夹目标交给操作系统默认文件管理器。IPC 不接受可执行文件、参数或任意协议；未注册 VS Code 时界面只保留文件夹入口。成功保持安静，系统拒绝打开时返回稳定 Project 错误码。

## Git 工作流

### 创建分支工作区

项目旁的 `+` 最多提供一个远程基准和一个本地基准。远程优先选 `origin/HEAD` 指向的分支，其次选其他远程的默认分支、`origin/main` 或 `origin/master`；若都不可用，取所选本地分支的上游，再退至首个远程跟踪分支。本地优先选项目当前工作区绑定的分支，绑定不可用时取项目根目录检出的分支，最后回退至首个本地分支。远程在前且默认选中；仅有一类分支时只列出并预选该项，两类都为空时禁用创建。打开表单和切换选项仅读取本地引用。

用户手填新分支名，可单次更换基准。提交时，本地基准直接解析为提交；远程基准先拉取所选分支。拉取失败保留表单，用户可以重试或改选本地分支。请求记录保存所选完整引用与解析后的提交；同一次创建的重试复用冻结提交。新 worktree 登记后，仍停留在原工作面的用户进入新工作区。创建期间的主动导航优先。

创建前必须确认当前目录是 Git 仓库，且目标分支尚不存在。未指定基准的旧调用仍要求仓库存在当前分支。新分支名称必须先通过 Git 字面分支名规则校验；无效名称返回稳定错误，不冻结初始化请求或准备默认内容，修改名称后可重新提交。应用层先计算 worktree 目录并通过聚合校验名称与绑定，再调用 Git 端口创建分支 worktree，成功后保存项目。

### GitHub Issue 工作区

Issue 面板属于项目。项目根目录用于推断 GitHub 仓库，用户也可以显式保存 `owner/repo`；选择另一个 worktree 不改变 Issue 来源。GitHub 是 Issue 标题、正文、标签、负责人和开闭状态的事实来源，本地只在项目元数据中保存可选的仓库配置，以及工作区上的 Issue 引用（节点 ID、仓库、编号、标题快照和规范 URL）。正文、凭据和查询结果不持久化。同一项目的同一 Issue 节点最多关联一个现存工作区，关联随 `workspaceId` 保留；同步失效或归档移除工作区时一起移除引用，不关闭 GitHub Issue，不删除分支。

读取经 `GitHubIssuePort`，当前适配器使用已安装且登录的 GitHub CLI，仅支持 github.com。所有查询都在已登记的项目根目录执行。开始处理前重新校验项目登记和仓库选择，复用主进程从列表或详情读取的 Issue 引用；有界内存缓存按项目身份、目录、来源仓库隔离，不接收 Renderer 提交的 Issue 内容，也不持久化正文。缓存缺失时可复用已保存的工作区或未完成请求引用，否则向 GitHub 读取。已有关联时返回对应工作台投影，仍由显式导航提交选择。没有关联时，由 `IssueWorkspaceBasePort` 校验并解析基准：本地分支或完整提交已存在时直接使用，不查询网络；明确的远程分支（如 `origin/main`）拉取对应远程跟踪引用，本地没有同名分支时才按来源仓库获取远程基准。基准默认是该仓库的默认分支，也允许用户明确指定；新 worktree 从冻结提交创建，不依赖当前 checkout 的分支，不切换原物理工作区。

读取权限以 GitHub 的实际响应为准，不按仓库所有者过滤。仓库关闭 Issues、凭据失效、权限不足、资源不可访问和限流分别返回稳定错误；仓库已识别但列表失败时保留其名称作为错误上下文，允许用户更换来源，不把失败当作空列表。

Issue 创建复用普通分支工作区的默认内容与初始化流程，冻结请求同时保存 `issue` 和 `baseRef`。相同项目的开始请求串行，未完成请求重用原请求 ID、工作区 ID、分支名与基准提交；重试不拉取新基准，也不再次创建已经成功的内容。历史请求若冻结了无效分支名且没有 Git 创建凭据，正式提交时先校验修正后的名称，再取消旧请求并创建新请求；有效请求和已有创建凭据的请求不能借此更改冻结内容。Git 已成功但 Project 保存失败时，沿用创建凭据恢复规则，并为同步发现的工作区补回 Issue 引用。打开创建浮层或修改基准时可提前解析基准；预取不创建分支或工作区。相同项目目录、来源及基准的远程拉取合并在途请求，成功结果最多复用 30 秒，失败不缓存；正式创建始终重新校验项目身份和来源，远程更新失败不静默退回旧提交。主进程按请求报告“准备基准”和“创建”阶段，进度只发给发起窗口；窗口关闭不影响创建结果。读取与刷新不创建工作区，不执行 Issue 正文，也不写回 GitHub。

### 默认内容与初始化恢复

项目默认内容的可选字段 `creation` 保存工作区位置、基准偏好、名称前缀和文件清单。当前前缀由 `prefix` 指定，可选的 `customPrefixes` 仅保存本项目的自定义前缀，按录入顺序去重并排除预设。读取旧配置时将已有的非预设前缀加入列表。切换前缀不删除其他选项。旧数据沿用项目旁的 worktrees 和远程优先策略。普通创建表单可改用本地优先，显式填写的名称和基准优先。Issue 的基准解析保持原规则。新请求冻结目录和文件清单，创建凭据与工作区身份一致后、激活内容前才复制。只处理项目内最多 64 个普通文件，每个最多 16 MiB，拒绝上级目录、Git 元数据和符号链接。已复制的同内容文件可跳过，目标冲突或源文件缺失则保留创建记录，修正后按原请求继续。应用默认内容到已有画布不复制文件。

应用设置的“工作区”分类按项目保存默认内容；每个项目可以配置零个或多个项目/全局终端模板，以及多个 Provider 类型的 Agent。Agent 默认内容按 Provider 分组保存正整数数量，同一类型只保留一个配置行；初始化时展开为独立请求项和独立 Agent 身份。每个工作区的自动创建总数最多 100，以限制初始化请求的资源规模。每个模板的“自动运行”和“加入快捷执行栏”独立保存且默认关闭，旧配置和旧请求缺少快捷执行选择时按关闭处理。每个项目最多选择五个快捷执行模板。创建初始化请求时按模板顺序冻结选择，随后修改默认内容只影响以后的请求。设置中的增删、数量和开关更改实时保存，按项目串行写入；未提交草稿及失败状态跨设置视图切换保留，新建请求直接使用项目的最新设置。创建表单提供新分支名和基准分支，项目默认内容由设置统一提供；项目默认内容为空时，创建空白工作区。

默认配置的读取和保存由 `PrepareWorkspaceInitializationUseCase` 在项目事务中统一校验当前项目与全局模板身份，删除失效引用并返回 `{ defaults, removedTemplateIds }`。新建时的来源失效同样自动跳过，并清理项目默认配置；旧初始化记录收尾也调用同一配置清理入口。模板查询或保存失败保留原配置，不能把异常当作空模板库；暂时不可用的 Agent 不参与模板引用清理。Renderer 只接收后端规范结果，自动保存只有在对应草稿版本仍是最新时替换草稿，迟到回复不能覆盖新数量或新选择。应用通知反馈清理和真正的失败，不拥有持久化状态。

显式新建 worktree 先保存稳定请求 ID、预留工作区 ID 和项目默认内容快照，再由 BlockGraph 冻结模板内容。Git 成功、画布对象提交、运行启动是三个独立阶段。Git 创建完成后先保存创建凭据，再保存 Project；模板或 Agent 失败不回滚已经存在的 worktree 或成功项。只有创建结果显式触发一次内容应用；读取、切换、checkout、同步发现外部 worktree 或用户删除对象，都不自动创建内容。

显式空画布初始化命令使用独立请求，在开始准备及首次实际放置前检查终端、组合与 Agent 都为空；准入结果持久化后，部分成功的请求可以继续，不能把已有成功项误判成冲突。不同请求对同一空工作区串行准入。每个项目的未完成创建可以从设置中的默认内容编辑器继续或跳过；继续会再次验证真实 Git 和已登记项目。只有存在本次 Git 创建凭据且尚未提交对象时，才允许把初始化关联到同步已发现的同目录、同分支空工作区，保留该工作区既有身份，并在实际放置前再检查空画布。没有创建凭据的外部 worktree 不自动接管。

初始化按请求串行、按项提交。BlockGraph 与 Agent 在各自仓储原子保存对象及创建凭据；Project 只保存返回的对象身份与精确执行作用域。重试仅重试失败项，跳过单独持久化；成功对象后来被删除也不重新生成。冻结快照不随原模板编辑或删除改变。未准备且没有成功对象的模板项，只有在 BlockGraph 权威查询确认来源不可用、私有冻结快照也不存在时才自动跳过；保留原请求身份和失效错误码作为清理结果，不覆盖已创建对象。读取进度与实际应用共用同一请求队列，防止读取收尾覆盖进行中的成功提交。

运行前先持久化请求，再调用 Run；未知启动响应或重启后的在途请求标为不确定，不能自动重放。用户在已经放置的终端检查并手动运行。每次副作用前检查项目登记、项目/工作区身份与物理目录，归档和移除项目会使未完成初始化失效。编排不得持有 Project 写事务再等待 Agent 队列，避免与 Agent 保存时的作用域验证形成锁顺序反转。

### 归档分支工作区

归档事务在清理运行资源之前检查所有窗口中属于目标工作区的未保存文件，包含已切离工作区的草稿。存在草稿时保留工作区，并提示对应文件名。归档期间暂停接收该工作区的新草稿，归档失败后可继续编辑。

归档前必须确认工作区存在、不是默认工作区、属于真实 Git worktree 且工作树干净；detached HEAD 同样支持归档；普通脏工作树必须在任何运行时清理前拒绝。预检通过后，应用层先挂起并排空该目录的 Agent，再次确认工作树干净，随后通过 `WorkspaceAgentLifecyclePort` 取得 Agent attach lease，并通过 `WorkspaceRunLifecyclePort` 阻止新 Run 启动、等待在途启动并硬清理该工作区的终端、Provider 恢复资格/checkpoint、探测器和端口租约。终端的应用退出保留策略不能覆盖这个硬清理。若排空期间出现改动，必须恢复原 Agent、释放运行时 lease，且不得删除 worktree。二次检查通过后才删除并 prune worktree、保存聚合变化。保存成功后 resolve 两类 lease；若 worktree 已删除但 prune 或保存失败，则 quarantine blocker，避免旧界面向已删除目录重新附加或启动 PTY。后续归档重试可识别 quarantine，跳过已经完成的删除并在保存成功后 resolve。有绑定的 Git 分支继续存在；detached HEAD 的确认文案必须明确未绑定分支，如需保留该提交应先创建分支或标签，不承诺自动创建或保留不存在的分支。

Agent 的目录使用保护必须持有到物理删除、prune 和项目保存全部结束；其他画布的 Agent 前台进程或保留 shell 仍使用该目录时明确拒绝归档，不自动停止或迁移它。前台已结束且保留 shell 不在该目录时，历史执行目录不阻止归档，但须保留为恢复目标；再次启动时重新校验目录及 lease，失效时明确失败。目录恢复与结构化上报共同服从这项保护，不能在检查后重新进入待删除目录。

Git worktree 是否锁定及锁定原因属于真实 Git 的瞬时状态，不写入 `Project` 快照。导航查询以工作树目录传递该状态，detached HEAD 与有分支的工作区使用同一侧栏归档入口和显式解锁确认。cleancode 创建和外部工具创建、随后被同步进项目的 worktree 使用同一归档规则：干净但锁定的 worktree 必须返回 `GIT_WORKTREE_LOCKED`，由界面展示锁定原因并取得“解除锁并归档”的单次显式确认。应用层在 Agent 排空后重新读取锁状态；锁原因变化或新出现未确认的锁时，必须恢复 Agent 并停止归档。

已确认且二次校验仍一致的锁，只允许先执行 `git worktree unlock`，再执行普通 `git worktree remove`。不得用 `--force` 或双重 `-f` 绕过脏工作树或锁保护。若解锁后普通删除失败，必须尽力恢复原锁及其原因，Project 不得保存归档结果，Agent 与 Run lifecycle lease 必须释放；删除已经成功后的 prune 或保存失败仍沿用 quarantine 恢复规则。

### 默认工作区切换分支

默认工作区就是项目根目录对应的物理 worktree。分支只是该物理工作区的可变 Git 绑定，不参与工作区、画布对象或运行时身份，因此 checkout 不得挂起 Agent、停止普通终端、清空 Provider 对话、替换图或清除 renderer 易失状态。

1. 确认目标分支存在且未被其他 worktree 占用。
2. 直接执行普通 Git checkout；未提交改动、冲突和其他安全条件由 Git 自身判定并返回。
3. checkout 成功后只更新默认工作区的 `gitBranch`、显示元数据和当前选择，必须保留原 `workspaceId`。
4. 若 Project 保存失败，尽力 checkout 回原分支；补偿失败必须上报原始失败与补偿失败，不能谎报已提交状态。

分支 checkout 是同一物理工作区内的元数据变更，不获取 Agent/Run lifecycle lease。只有物理工作区被归档、移除或目录发生重绑定时，才需要清理旧运行时 owner。

### 项目写事务与自动同步

`CreateOrOpenProject`、创建/选择工作区、默认目录 checkout、归档、自动 Git 同步、移除项目，以及保存新 Agent 前的工作区作用域验证必须共享同一个 `ProjectWorkspaceTransactionCoordinator`。协调器从每个用例的首次仓储读取开始按项目目录串行，自动同步不得在 checkout 或归档中间缓存旧快照后再覆盖提交结果；Agent 创建只有在该事务内重新确认项目仍被记住且项目 ID、`workspaceId` 与物理目录完整匹配后才能提交。`gitBranch` 只作为启动和显示元数据，不参与稳定作用域校验。

`ProjectRegistry` 是跨项目目录共享的一份整表快照，其 remember/forget/select 读改写必须另行共享全局 `ProjectRegistryTransactionCoordinator`。移除项目同时持有该目录的 workspace transaction 与全局 registry transaction；不同目录的并发移除以及 remember/forget/select 并发都不得用旧登记簿快照覆盖另一项更新。

自动 Git 同步和重新打开项目会以真实 Git/worktree 状态保存 Project。同步使用完整 `git worktree list --porcelain -z` 库存，包含无分支的 detached HEAD，但排除带 `bare` 标记、没有工作树的仓库目录，不能将其自动登记为工作区；当前 checkout 由 Git 报告的实际根目录及其真实路径识别，不假设库存首项或项目选择目录就是 checkout 根目录；选择仓库子目录时不得重复登记自身 checkout。同步按物理目录优先、分支次之匹配已有工作区并保留其 `workspaceId`，分支回退只能匹配已不在当前库存中的旧目录，避免复用仍被其他 checkout 占用的身份。只有工作区消失或同一 `workspaceId` 的物理目录变化时，才必须先通过 `WorkspaceRunLifecyclePort` 清理旧 Run 作用域；`gitBranch` 或 `displayName` 单独变化只更新元数据，不得 dispose。一次同步涉及多个旧工作区时，调用方必须通过 `disposeWorkspaces` 在一个项目级 lease 内批量排空，不能逐个持有同项目 lease 形成自等待；批量失败后的启动隔离仍按每个 workspace key 独立保留和解除。只有 Git 适配器权威确认“非仓库”或完整检查成功，才允许保存并通过 Agent/Run lifecycle 端口 resolve 项目 quarantine。Git 命令不可执行、目录不可访问、仓库损坏或安全校验失败必须向上抛出，不能伪装成非 Git 项目并解除隔离。

Renderer 发起自动同步时必须绑定请求开始时的项目快照；同一项目与工作区内并发的终端图、Agent 或视觉整理修改保留最新本地投影，只合并返回的 Project 与 Git 分支元数据。不能因局部图变化丢弃已经在主进程提交的同步结果，再依赖下一次返回 null 的同步补偿。手动切换或更新项目快照后拒绝旧响应；当前物理工作区已被移除时接受权威回退画布。后台读取不得用陈旧的整份 workbench 覆盖仍有效的较新画布。

应用消息中的显式来源定位复用同一工作区选择 attempt 与稳定 `projectId + workspaceId`，不得另建绕过选择 fencing 的切换路径。选择调用必须向定位协调器区分 `selected / superseded / failed`：只有当前 attempt 的成功结果可以继续等待目标画布投影；失败或被侧栏、快捷键等更新选择取代时立即结清定位请求，不能在用户以后进入该工作区时迟到转移焦点。

Agent 运行时如何按稳定工作区身份复用，见 [Agent 与会话生命周期](../agent/agent-session.md)；Run 的精确作用域、硬清理和端口资源语义见[终端会话生命周期](../run/terminal-session.md)与[本地服务端口治理](../run/service-port-management.md)。

## 状态与持久化

`Project` 与 `ProjectRegistry` 当前通过文件系统仓储保存为版本化 JSON。Git 仓库、分支和 worktree 的真实状态来自 `GitWorkspacePort`，但只有经过用例同步并保存后的 `Project` 才是 cleancode 已提交项目状态。

项目登记簿保存有序项目目录、当前项目目录和可选的项目目录选择器位置，不拥有项目名称、工作区或 Git 绑定。目录选择器位置是跨重启导航提示；旧登记簿缺少该字段时按无历史位置处理，已记录目录失效时由 Platform 回退到系统默认位置。手动排序通过“把项目移动到另一项目之前”的相对命令表达，目标为空时移动到末尾；该写事务与 remember、forget、select 共享全局登记簿事务协调器，避免旧整表快照覆盖并发更新。应用启动时优先恢复登记簿中的当前项目；旧版登记簿缺少当前项目字段、已选项目无法加载或选择无效时，回退到首个可加载项目并立即修复登记簿；没有可加载项目时清空当前项目。删除登记项不会删除项目目录、Git 分支或 worktree；删除登记前仍须释放项目内 Agent 与 Run 资源，包括明确保留的 Provider session 和 checkpoint，并把两类 lifecycle lease 持有到登记簿保存完成。保存失败时释放 lease，但已经停止的终端不会自动重启。

Issue 仓库配置与工作区引用是 Project 快照的可选字段；缺少字段的既有项目继续按未配置、未关联读取。初始化的可选 `baseRef` 与 `issue` 是冻结创建参数，沿用 schema v2；旧请求缺少字段时保留原创建行为。

默认内容与初始化记录使用独立的 `workspace-initialization.json` schema v2；读取 v1 时将单个 `providerId` 转为数量 1，空值转为空列表。底层仓储读取不重写文件，应用层清理或下次保存时升级 v2，既有初始化请求项及创建凭据保持原身份。缺失按无默认内容处理，畸形或未知版本拒绝读取且不覆盖。Project 元数据与初始化记录均使用临时文件、文件同步和原子重命名。BlockGraph 拥有的冻结模板保存在独立私有模板库中，不把模板正文复制到 Project。

初始化用例由 [`PrepareWorkspaceInitializationUseCase`](../../../src/contexts/project/application/use-cases/PrepareWorkspaceInitializationUseCase.ts) 和 [`InitializeWorkspaceContentUseCase`](../../../src/contexts/project/application/use-cases/InitializeWorkspaceContentUseCase.ts) 实现，跨上下文适配在 [`workspaceInitializationRuntime`](../../../src/platform/electron-main/workspaceInitializationRuntime.ts) 中装配。

侧栏的样式、项目置顶顺序、最近访问的项目和会话排列顺序属于本机展示偏好。会话沿用已有顺序，之后仅按 Agent 的新一轮完成情况前移。排序偏好只保存最近 100 个会话身份，不保存完成事件、时间或对话内容。三种样式的项目集合都来自同一份已加载的登记列表，本机偏好不筛减项目。展示时按已加载的项目、工作区和 Agent 身份匹配。置顶和置顶组内拖动不改变 `ProjectRegistry` 的登记顺序或当前工作区。未置顶项目排序仍通过登记簿提交。

项目启动恢复由 `RestoreRememberedProjectsUseCase` 编排，`ProjectRegistry.recoverCurrentProject` 决定保留当前可加载项目、回退首个可加载登记项或清空选择。Project 拥有 `RememberedProjectLoadPort`，Platform 适配器只加载其他上下文内容并组装工作台投影。外部加载不持有登记簿事务；最终使用与显式选择共用的协调器重新读取登记簿，保留期间发生的新选择，并过滤已经移除的项目。只读项目查询通过 `FindProjectByDirectoryUseCase` 返回 DTO，不创建项目或修改登记簿。

## 实现入口

| 层级           | 入口                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain         | [`Project.ts`](../../../src/contexts/project/domain/aggregates/Project.ts)、[`ProjectRegistry.ts`](../../../src/contexts/project/domain/aggregates/ProjectRegistry.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Application    | [`CreateOrOpenProjectUseCase.ts`](../../../src/contexts/project/application/use-cases/CreateOrOpenProjectUseCase.ts)、[`SelectCurrentProjectUseCase.ts`](../../../src/contexts/project/application/use-cases/SelectCurrentProjectUseCase.ts)、[`ReorderProjectsUseCase.ts`](../../../src/contexts/project/application/use-cases/ReorderProjectsUseCase.ts)、[`CreateBranchWorkspaceUseCase.ts`](../../../src/contexts/project/application/use-cases/CreateBranchWorkspaceUseCase.ts)、[`OpenWorkspaceExternallyUseCase.ts`](../../../src/contexts/project/application/use-cases/OpenWorkspaceExternallyUseCase.ts)、[`ProjectWorkspaceTransactionCoordinator.ts`](../../../src/contexts/project/application/use-cases/ProjectWorkspaceTransactionCoordinator.ts)、[`WorkspaceRunLifecyclePort.ts`](../../../src/contexts/project/application/ports/WorkspaceRunLifecyclePort.ts) |
| Git lifecycle  | [`CheckoutMainWorkspaceBranchUseCase.ts`](../../../src/contexts/project/application/use-cases/CheckoutMainWorkspaceBranchUseCase.ts)、[`ArchiveBranchWorkspaceUseCase.ts`](../../../src/contexts/project/application/use-cases/ArchiveBranchWorkspaceUseCase.ts)、[`SynchronizeProjectGitStateUseCase.ts`](../../../src/contexts/project/application/use-cases/SynchronizeProjectGitStateUseCase.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Infrastructure | [`GitCliWorkspaceAdapter.ts`](../../../src/contexts/project/infrastructure/filesystem/GitCliWorkspaceAdapter.ts)、[`FileSystemProjectRepository.ts`](../../../src/contexts/project/infrastructure/filesystem/FileSystemProjectRepository.ts)、[`ElectronWorkspaceExternalOpenAdapter.ts`](../../../src/contexts/project/infrastructure/system/ElectronWorkspaceExternalOpenAdapter.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Platform       | [`projectIpcHandlers.ts`](../../../src/platform/electron-main/projectIpcHandlers.ts)、[`projectDirectoryPicker.ts`](../../../src/platform/electron-main/projectDirectoryPicker.ts)、[`loadRememberedWorkbenchList.ts`](../../../src/platform/electron-main/loadRememberedWorkbenchList.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## 验证矩阵

| 层级            | 证明内容                                                                                  | 主要测试                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit            | 聚合不变量、当前项目、项目排序、目录选择器策略、创建/归档/切换、Git 同步                  | [`project.remember-workbenches.spec.ts`](../../../tests/unit/contexts/project/project.remember-workbenches.spec.ts)、[`project-directory-picker.spec.ts`](../../../tests/unit/platform/project-directory-picker.spec.ts)、[`project.reorder-projects.spec.ts`](../../../tests/unit/contexts/project/project.reorder-projects.spec.ts)、[`project.branch-workspaces.spec.ts`](../../../tests/unit/contexts/project/project.branch-workspaces.spec.ts)、[`project.git-workspace-use-cases.spec.ts`](../../../tests/unit/contexts/project/project.git-workspace-use-cases.spec.ts)                                               |
| Unit / 协作     | checkout 保留运行态、自动同步串行、归档锁确认与恢复、移除项目及 Agent/Run lifecycle lease | [`project.agent-branch-lifecycle.spec.ts`](../../../tests/unit/contexts/project/project.agent-branch-lifecycle.spec.ts)、[`project.run-lifecycle.spec.ts`](../../../tests/unit/contexts/project/project.run-lifecycle.spec.ts)、[`project.archive-branch-workspace-use-case.spec.ts`](../../../tests/unit/contexts/project/project.archive-branch-workspace-use-case.spec.ts)、[`project.archive-locked-worktree.spec.ts`](../../../tests/unit/contexts/project/project.archive-locked-worktree.spec.ts)、[`project.remember-workbenches.spec.ts`](../../../tests/unit/contexts/project/project.remember-workbenches.spec.ts) |
| Integration     | JSON 仓储、当前项目恢复和真实 Git/worktree 适配                                           | [`project.filesystem-registry.spec.ts`](../../../tests/integration/contexts/project/project.filesystem-registry.spec.ts)、[`remembered-workbench-loading.spec.ts`](../../../tests/integration/platform/remembered-workbench-loading.spec.ts)、[`project.filesystem-repository.spec.ts`](../../../tests/integration/contexts/project/project.filesystem-repository.spec.ts)、[`project.git-workspace.spec.ts`](../../../tests/integration/contexts/project/project.git-workspace.spec.ts)                                                                                                                                      |
| Contract        | Git 状态同步 IPC 的输入输出                                                               | [`project.git-state-synchronization-ipc.spec.ts`](../../../tests/contract/contexts/project/project.git-state-synchronization-ipc.spec.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Unit / Contract | 外部打开的工作区目录解析、协议编码、系统能力和固定 IPC 目标                               | [`project.workspace-external-open.spec.ts`](../../../tests/unit/contexts/project/project.workspace-external-open.spec.ts)、[`project.electron-workspace-external-open.spec.ts`](../../../tests/unit/contexts/project/project.electron-workspace-external-open.spec.ts)、[`project.workspace-external-open-ipc.spec.ts`](../../../tests/contract/contexts/project/project.workspace-external-open-ipc.spec.ts)                                                                                                                                                                                                                 |
| E2E             | 完整退出并重启后恢复最后选择的项目                                                        | [`project-workspaces.e2e.spec.ts`](../../../tests/e2e/project-workspaces.e2e.spec.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

初始化的身份、最新配置快照、Git 保存中断与同步后恢复由 [`project.prepare-workspace-initialization.spec.ts`](../../../tests/unit/contexts/project/project.prepare-workspace-initialization.spec.ts) 证明；部分成功、空画布准入和启动不重放由 [`project.initialize-workspace-content.spec.ts`](../../../tests/unit/contexts/project/project.initialize-workspace-content.spec.ts) 证明。文件原子性见 [`project.workspace-initialization-persistence.spec.ts`](../../../tests/integration/contexts/project/project.workspace-initialization-persistence.spec.ts)，完整用户流程见 [`workspace-defaults.e2e.spec.ts`](../../../tests/e2e/workspace-defaults.e2e.spec.ts)。

## 维护规则

改变当前项目、工作区身份、Git 绑定、归档或当前工作区规则时，必须同步对应聚合、相关用例、测试和本文。新增合并、变基、删除分支等能力前，必须先明确它们是否改变现有聚合边界与失败恢复策略。
