# 技术栈说明

## 文档地位

本文只记录当前已经采用的技术、版本策略、工程工具和明确标记的候选方向。可执行依赖与脚本以根目录 `package.json` 和锁文件为最终证据；本文不得把候选库写成现有能力。

架构规则以[架构文档](architecture.md)为唯一事实来源。

## 当前技术栈

| 责任           | 当前采用技术                                                                        |
| -------------- | ----------------------------------------------------------------------------------- |
| 包管理         | pnpm                                                                                |
| 桌面壳         | Electron                                                                            |
| 前端框架       | React                                                                               |
| 手势动效       | Motion（弹性分段选择的物理交互，以及 Animate UI GitHub Star 组件动效）              |
| 类型系统       | TypeScript                                                                          |
| 构建与开发     | electron-vite、Vite、electron-builder                                               |
| 积木画布       | React Flow（`@xyflow/react`）                                                       |
| 界面图标       | Phosphor Icons、Hugeicons、Animate UI 图标组件                                      |
| 终端渲染与模型 | xterm.js、fit/search/serialize/Unicode 11/web-links/WebGL addons、`@xterm/headless` |
| 伪终端         | node-pty                                                                            |
| 本地运行时     | Node.js                                                                             |
| 状态管理       | React 本地状态与 hooks；当前没有集中式状态库                                        |
| 进程通信       | Electron IPC、主进程事件、本机 Unix socket / Windows named pipe 长度帧协议          |
| 持久化         | Node.js 文件系统、版本化 JSON 与 JSONL                                              |
| Agent CLI      | Provider 注册表、CLI 适配器、node-pty                                               |
| Agent 工具协议 | 本机 HTTP JSON-RPC 上的 MCP                                                         |
| 测试           | Vitest、Testing Library、Playwright                                                 |

直接依赖及版本以 [package.json](../../package.json) 为准，实际解析版本见 [pnpm-lock.yaml](../../pnpm-lock.yaml)。

## 包管理和版本策略

项目使用 pnpm 作为唯一包管理器。

依赖版本必须使用精确版本号，不得使用 `^`、`~`、范围版本或通配版本。`.npmrc` 必须保持 `save-exact=true`。

依赖版本门禁由 `pnpm check:deps` 执行；可执行脚本以根目录 `package.json` 为唯一事实来源。

## 打包与 GitHub Release 发布

electron-vite 负责生成 `out` 中的 main、preload、renderer 和独立 Terminal Provider 入口；
electron-builder 负责把这些入口、生产依赖和 Electron runtime 组装为安装包。用户可见产品名由
`package.json` 的 `productName` 统一定义为 `CleanCode`，内部包名保持 `cleancode`，稳定应用标识
为 `io.github.chen-985211.cleancode`。打包配置的唯一事实来源是根目录
`electron-builder.yml`，产物写入被 Git 忽略的 `release/`。

当前目标矩阵为 macOS Universal DMG/ZIP、Windows x64 NSIS 和 Linux x64 AppImage/DEB。
Windows 主进程构建使用 `node-gyp` 和目标 Electron 的头文件编译窗口分屏 Node-API 模块，产物随 `out/main` 分发并解包到 `app.asar.unpacked`。开发实例从自身 profile 加载按内容哈希保存的副本，让运行中的窗口和下一次构建可以同时使用各自版本。Windows 11 通过主窗口的 `WM_NCHITTEST` 将绿色按钮识别为 `HTMAXBUTTON`。renderer 提供相对于内容区的物理像素矩形，操作系统负责显示分屏菜单。Windows 10 使用相同的窗口按钮和 Electron 窗口操作。
`node-pty` 是生产原生依赖，必须在目标操作系统安装并由 electron-builder 按目标 Electron
版本处理；Windows 开发、E2E 和打包必须从应用补丁后的源码重建，打包只接受
`build/Release/conpty.node` 并移除同架构 prebuild，禁止在重建模块不可用时静默加载未打补丁的
原生文件。CI 可以用覆盖架构、lockfile、补丁、Electron builder 配置和 native 脚本的精确 cache
key 复用该重建结果；同一次 E2E 的 shards 和 packaged smoke 通过带平台、架构、Electron 与
`node-pty` 版本 manifest 的短期 artifact 共享产物，每个消费者恢复后仍删除 fallback 并重新
probe，且不得跨系统复用。其原生模块、helper 和 Windows 辅助文件显式位于
`app.asar.unpacked`。macOS
打包前同时校验 arm64/x64 `spawn-helper` 的执行权限，避免 Universal 应用只修正构建宿主架构。

`.github/workflows/release.yml` 在三个目标系统分别构建 unpacked 应用，使用打包后的真实可执行
文件运行最小终端 E2E，再生成发行格式。与 `package.json` 版本一致的 `v*` tag 会汇总产物和
SHA-256 校验文件。推送正式版本标签（如 `v0.1.26`）时，工作流创建公开 GitHub Release 并标记为 **Latest**；
带预发布标识的版本（如 `v0.2.0-beta.1`）发布为 Pre-release。手工触发仅生成 Actions artifacts。
未配置正式签名时，macOS 应用使用 ad-hoc 签名且不公证，Windows 安装程序未签名。发布说明通过 [GitHub 发布模板](../../.github/release-notes.md) 提供中英文下载、校验和安装提示，两种语言都包含 macOS 首次打开受阻时的终端命令。

应用内更新使用精确版本的 `electron-updater`，启动时、定时和手动检查均从本仓库 GitHub Releases 查询新版本。
用户在侧边栏点击下载后，主进程才开始下载并校验已发现的版本。下载失败可重试该版本，校验完成后等待用户确认重启。
不允许降级、退出时静默安装或 renderer 指定更新地址。
确认后的运行时清理不可逆；安装抛异常或发送错误事件时，退出协调器等待清理结束后仅重新启动
当前版本一次。Linux AppImage 在替换前将旧可执行文件保存在安装目录旁的私有临时目录，优先使用
硬链接，不支持时复制并保留执行权限；备份失败不得进入安装。安装失败先恢复原路径，再启动旧版本；
原路径无法恢复时保留并启动备份文件，正常安装退出时清除备份。备份或恢复未完成时不得提前退出。
恢复不使用挂载目录中的 Electron 路径。
已提醒版本由更新主进程服务在本次应用会话内保存；renderer 经受校验的精确版本 IPC 原子认领
自动提醒资格，多个窗口与 renderer 重建共享同一份结果，不把延后选择保存在组件生命周期中。
构建配置生成更新元数据，发布 workflow 同时上传 `latest*.yml`、alpha/beta 元数据及 blockmap。
Windows NSIS 与 Linux AppImage 支持应用内安装；DEB、开发运行和其他不支持的目标禁用该能力。
macOS 必须检测到 Developer ID Application 签名才启用，ad-hoc 包保持禁用。

macOS 发布签名接入使用 Actions secrets `CSC_LINK`（Developer ID 证书）、`CSC_KEY_PASSWORD`
和 `MAC_CODESIGN_IDENTITY`（证书完整名称）；仅在 macOS job 存在证书时覆盖测试签名并启用
hardened runtime。配置 `APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD` 和 `APPLE_TEAM_ID` 后同时
启用 notarization。未配置证书时继续生成 ad-hoc 安装包，不得把该产物视为自动更新安装验收。
签名与公证的真实成功仍需要发布环境和证书验证。

打包版与人工测试的发布包继续使用稳定的 `CleanCode` 用户数据目录。未打包的开发运行先规范化
Electron 实际加载的源码 worktree 目录，再使用不暴露本地路径的稳定摘要选择
`CleanCode-Dev-Profiles/<profile-id>`；同一物理 worktree 重启后复用 profile，不同 worktree 的
应用状态、Chromium session 数据和单实例锁相互隔离。`userData` 与 `sessionData` 必须在 Electron
ready 和单实例锁之前一起切换。显式 `--user-data-dir` 覆盖优先，供 E2E 等隔离运行继续使用各自
的临时目录；旧 `CleanCode-Dev` 目录保留但不自动复制到新 profile。

## 选择 Electron 的原因

cleancode 需要深度集成本地 CLI、伪终端、文件系统和多进程运行。Electron 的 Node.js 能力可以在保持浏览器渲染层的同时，通过主进程适配这些本地能力。

Electron 只是平台技术。领域模型和应用层不得依赖 Electron API；IPC 注册、窗口生命周期和依赖装配留在 Platform。

Project 的文件系统适配器通过 Koffi 调用本机文件替换和访问控制 API。macOS 和 Linux 原子交换两个文件，Windows 使用带备份的 `ReplaceFileW`。Electron 构建将对应平台的 Node-API 二进制放在 ASAR 外，macOS Universal 包同时携带 Intel 和 Apple Silicon 两个版本。

## 前端与画布

React 负责应用外壳和界面组件，React Flow 负责节点式画布。当前状态通过组件状态、hooks 和应用层/IPC 快照协作，没有引入 Zustand 等集中式状态库。

工作区文件侧栏使用 `@pierre/trees` 的 `complete` 图集。文件树、搜索结果和预览标签页共用文件名解析器，一份随应用打包的 SVG 图集提供全部文件标记。源码预览按需加载 lowlight。Markdown 源码按 micromark 的源位置着色，排版预览复用 react-markdown 和 remark-gfm，普通文本直接按行显示。工作区内的图片和 PDF 通过有界 IPC 读取，以本地 Blob URL 交给 Chromium 图片解码器和原生 PDF 阅读器。切换或关闭预览时释放 URL。

现有通用界面图标主要来自 Phosphor Icons（`@phosphor-icons/react`）。主画布及其相关控件通过表现层 `WorkbenchIcons` 选择语义角色。图标选型与角色使用边界见 [UI Style Guide](../product/ui-style-guide.md#组件选择)。

CanvasDiagram 表现层使用本地 Lucide 路径绘制通用节点和播放、导出图标。Animate UI 和 Motion 只在触发时挂载动效。导出时复用静态路径。技术栈和 AI 品牌使用随应用提供的 SVGL 和 Lobe Icons，品牌名称和深色变体登记在 `diagramBrands.json`。图解导航、详情和删除操作通过 `WorkbenchIcons` 使用 Fluent Regular 路径。上游版本和许可见随应用分发的 [图标来源说明](../../public/diagram-icons/NOTICE.txt)。

画布图片节点按需采用 Animate UI 官方 registry 的 Lucide 图标组件，使用已安装的 `@animate-ui/react/icons` 触发动效。矩形标注的正方形取自已有 Hugeicons，并使用同一动效库的描边预设。

关于页 GitHub Star 按钮使用 `@animate-ui/react` 官方原语提供滚动数字、星标填充、粒子与按压动效，接收 Platform 查询的 Star 数量，不启用原语自身的 GitHub 请求。为保留官方示例的星标形状，该组件局部使用 Hugeicons 的 Star 图形。组件显式指定上游动效遵循 CleanCode 的节奏。

应用更新入口按产品选型局部复用 Animate UI 官方 Lucide Download 图标；胶囊进度与重启确认使用
Animate UI 的 Radix 原语，`radix-ui` 是其显式 peer 依赖。更新状态由 Platform 持有并经受校验的 IPC 投影，Presentation 只持有
确认框、当前进程已提醒版本与可访问焦点状态，不以动画或 renderer 百分比判断安装资格。

表现层只保存选择、悬停、编辑中表单和运行事件投影等临时状态。项目、积木图和 Agent 的已提交状态仍必须通过应用层用例读取和修改。

## 终端与运行时

node-pty 用于普通交互终端、工作流命令 PTY 和 Agent terminal；macOS/Linux 使用系统 PTY，Windows 固定使用 node-pty 随包的 ConPTY DLL，因此 Windows 最低运行边界为支持 ConPTY 的 Windows 10 1809 或更高版本。Windows 原生补丁以互斥所有权保护全局 ConPTY handle 集合，隔离子进程压力门禁同时并发 resize、clear 和 close，并要求实际加载 `build/Release` 重建模块；ConPTY 的关闭函数在创建时绑定，锁只保护 handle 的认领和移除，可能阻塞的伪控制台、pipe 和进程关闭在锁外执行。同步连接或 `CreateProcessW` 失败会回收未发布 baton、HPCON、pipe、输出 Worker 和 socket，首个输出前的重复 stop/destroy 也只触发一次 native shutdown。Windows 未显式指定 shell 时优先把真实 PowerShell 7 `pwsh.exe` 绝对路径作为默认 shell，无法解析时回退系统 Windows PowerShell 绝对路径；Store Alias 优先通过异步 readlink 取得并校验真实 package executable，只有读链失败或目标不安全时才启动最长 2.5 秒的非交互 discovery helper。自动 `pwsh.exe` 遇到同步文件缺失或 `CreateProcess` 错误时只再尝试一次系统 PowerShell，成功后短期隔离坏路径，自动链不包含 `cmd.exe`。解析结果使用可恢复的有界缓存，普通 PowerShell terminal 使用 `-NoLogo -NoExit` 且保留 Profile 加载。随包 DLL 在终端能力握手后保留 OSC 查询、鼠标模式等 VT 控制序列，避免旧版系统 ConPTY 只输出 screen buffer 差异而丢失 renderer 和权威模型必须消费的模式。Agent CLI 作为长期 shell 内的受管前台任务运行：macOS/Linux 使用 POSIX 子脚本，Windows 通过 PowerShell/PowerShell Core 子脚本，并保持 CLI 退出与外层 terminal 退出分离。renderer 中的 xterm.js 统一负责普通终端与 Agent terminal 的渲染和输入；两者使用 fit、search、Unicode 11、web-links 和 WebGL addons 提供尺寸、检索、统一字宽、安全链接发现与可降级加速，其中 WebGL 初始化失败或 context loss 时保留内置 DOM renderer。两种可见终端共用 Run 的主题投影。xterm 的 DOM 与 WebGL renderer 读取同一显示调色板和按角色声明的 RGB 色对，原始 cell 及终端协议查询使用会话源颜色。React `TerminalThemeProjection` 将上、左、下阅读留白的颜色与已绘制的完整帧同步。独立本地 Terminal Provider 进程使用 `@xterm/headless`、serialize 和 Unicode 11 addons 维护权威屏幕模型、输出 sequence、前台任务控制和恢复 checkpoint；Electron main 通过协议版本、随机 token、Provider instance 和单 controller 本机长度帧协议代理应用层端口。Provider 入口由 electron-vite 的 main 多入口构建，并以 `ELECTRON_RUN_AS_NODE=1` 的 detached Electron 可执行文件启动，不新增守护进程依赖；普通 PTY 在合并显式命令环境前移除这一 Provider 私有标记，避免把下游 Electron 项目切换为 Node 模式。具体所有权和交接协议见[终端会话生命周期](../contexts/run/terminal-session.md)。任务/服务编排见[终端依赖工作流](../contexts/run/terminal-workflow.md)。

Windows 发布包只在确实需要启动新 Provider 时，把 Provider 的最小自包含运行闭包物化到 `%LOCALAPPDATA%/CleanCode/terminal-provider-host/<profile-id>/<content-key>`：签名 `CleanCode.exe` 的改名副本、Node 模式必需的 `icudtl.dat`/`v8_context_snapshot.bin`、可选 `snapshot_blob.bin`、`app.asar` 和对应的 unpacked `node-pty`/ConPTY runtime。物理 ASAR 必须通过 Electron `original-fs` 读取和复制，不能让 ASAR shim 把 archive 根解释为虚拟目录。稳定 `profile-id` 从 Provider 状态目录生成，使显式 profile 之间不会互相回收镜像；改名后的 `cleancode-terminal-provider.exe` 与安装目录解耦，避免 NSIS 更新按旧安装路径或 `CleanCode.exe` 镜像名终止仍拥有保留 PTY 的 Provider。冷路径内容键覆盖应用版本、Electron/架构、完整 ASAR、Electron 数据和经过架构过滤的完整 `node-pty` 闭包；发布使用带 owner/PID/heartbeat/进程 epoch 的跨进程租约、唯一 staging、marker-last 和同卷原子 rename，并在发布前按内容摘要校验整个复制闭包，残缺或关键文件失效的镜像先隔离再重建。后续主进程通过 schema v2 marker 校验构建身份、精确 Provider 入口及源/镜像文件的 size、mtime、ctime，只做目录枚举与 stat；任一指纹不匹配才回到完整内容校验与修复，避免普通启动重复读取并哈希 Electron host、ASAR 和 native runtime。启动/发布锁的生命周期变更由非空目录 guard 串行化；PID 与本机命名管道或私有 Unix socket 中的唯一 lease 共同标识进程 epoch，避免 PID 复用误判。guard 以唯一候选原子发布并通过固定 fence + 唯一退役目录安全回收；精确活跃的 guard 不可强抢，启动/发布租约以 stale heartbeat 作为挂起进程的最终恢复边界。warm 校验、发布与 prune 共用逐镜像发布锁并在返回或删除前再次验证 lease。物化失败只记录诊断并回退安装目录；迁移 host 遭 AppLocker、WDAC、AV 或缺失拒绝 spawn 时也只允许一次安装目录 host 回退，不引入其他 shell 或 Provider。metadata 记录实际 `runtimeImageKey`；当前构建和经 generation heartbeat 认证为 alive/starting 的旧镜像不会被清理，unknown liveness 会跳过整轮清理。其他镜像从首次失去 current/pin 保护时写入 retirement marker，完整保留至少 24 小时；warm、发布或重新 pin 会清除 marker，因此启动目标解析到 provisional metadata 发布之间也由新一轮宽限保护。NSIS 更新不得删除该目录；普通新安装默认固定为 current-user，显式 all-users 与既有 machine-wide 安装仍保留原作用域。只有真实卸载才用 `/T /F` 终止改名 Provider 的完整进程树并清理执行卸载账户的镜像；legacy machine-wide 卸载不会遍历或删除其他用户 profile，可能留下不再执行的惰性缓存。

每次实际 spawn 都使用新的 Provider generation，并把 `instanceId + heartbeatId` 作为 metadata、argv、generation 专属 endpoint 与 heartbeat 文件的共同 fence。Provider 核对已发布 metadata 的真实 PID 和 generation 后先创建 heartbeat，再启动服务；pulse 与启动互不阻塞。回收方只在读到的文件身份、内容和时间戳仍未变化时条件撤销 heartbeat，瞬时 I/O 失败在跨过 stale 边界前不关闭 owner，撤销后旧进程不能重建。认证连接和 endpoint 都失败后，新客户端才以 heartbeat 区分 alive/starting/dead/unknown：stale heartbeat 即使遇到 PID 复用也可安全回收，未知或损坏身份继续失败关闭。metadata 写入/删除和迟到子进程终止都受 generation guard 保护；runtime image prune 使用同一分类，保留 alive/starting，释放 dead，unknown 时跳过整轮清理；无 heartbeat 的旧 metadata 仍按 PID 保守兼容。

Windows Provider 在首次会话对账响应路径之后异步启动不进入会话模型的短命 PowerShell helper，预热随包 ConPTY DLL；helper 失败不阻断真实终端，也不引入 `cmd.exe` 产品 fallback。

Windows PowerShell/Profile 正常加载后由启动 bootstrap 在 `FullLanguage` 中 best-effort 把 Console 输入输出与 native pipeline 固定为 UTF-8；AppLocker/WDAC 强制的受限语言模式静默跳过受限构造器。同一设置在每次 Agent 前台任务 started 之前重申。输出继续原样进入 Provider 权威模型和 renderer，不增加前端过滤。

任务完成以真实命令进程退出码为准，不解析 shell 提示符。服务就绪通过 Node.js 网络能力探测本机 TCP 端口，或按字面量匹配 PTY 输出；这些能力通过 Run 应用层端口提供。

受管本地服务使用 Node.js `net.Server` 在 `127.0.0.1` 上预留固定、首选或操作系统动态端口，并在启动 PTY 前通过显式环境变量或安全命令参数后缀注入实际端口。预留句柄不能移交给任意项目进程，因此释放预留到目标进程监听之间仍存在竞争；Run 使用有限分配/激活重试和监听所有权校验收束该窗口，不引入新的第三方依赖。

监听所有权验证在三个桌面平台都执行两次监听 PID 快照、受管根进程存活检查和进程祖先关系复核：macOS 使用 `/usr/sbin/lsof` 与 `/bin/ps`，Linux 使用 `/proc/net/tcp*`、进程 fd 和 `/proc/<pid>/stat`，Windows 使用 `netstat.exe` 与 PowerShell CIM。任一系统工具不可用、监听集合变化或祖先关系无法证明时仍按 `unknown` 失败关闭，不把 TCP 可连接误判为服务就绪。进程清理在 POSIX 上等待异步 PTY/进程组退出；Provider metadata 和 checkpoint 中的进程信息不能脱离认证 instance、live session 与完整运行身份单独证明恢复或授权终止，也不根据 cold restore 的陈旧 PID 自动终止进程。

## Agent 集成

Electron 主进程通过 Provider 注册表接入 CLI，Run 通过 node-pty 托管终端。macOS 和 Linux 从交互式登录 shell 补齐 PATH，Windows 兼容 PowerShell 和 npm 包装。启动时保持可执行文件与参数边界。检测、创建、会话身份与各工具能力见 [Agent 与会话生命周期](../contexts/agent/agent-session.md#provider-contribution)。

版本查询优先读取匹配的 npm 包清单或 Hermes 安装目录，必要时调用 `--version`。远端来源包括 npm、GitHub Releases、Homebrew 和厂商清单。用户发起安装或更新后，主进程按安装来源选择包管理器、CLI 或固定 HTTPS 地址的官方脚本，限制响应大小、执行时间和进程输出。缓存与复检见[版本与维护](../contexts/agent/agent-session.md#版本与维护)。

内置 MCP 使用 `@modelcontextprotocol/server` 与 `@modelcontextprotocol/node` 处理 `2026-07-28`，兼容旧客户端的 HTTP 握手与目录通知。原生通知复用 Node.js 的进程、文件和本地传输能力。Hook、插件和临时配置按启动实例隔离，凭据通过进程环境传递，不写入工作区或全局配置。协议和运行条件分别见[原生 MCP](../contexts/agent/cleancode-mcp.md)与[原生协作兼容性](../contexts/agent/native-collaboration-compatibility.md)。

## GitHub Issues

Issue 正文由 `react-markdown` 10.1.0 和 `remark-gfm` 4.0.1 进行只读渲染，忽略原始 HTML，限制资源与链接为 HTTP(S)。

项目 Issues 使用外部 `gh` CLI 的 `repo view`、`issue list`、`issue view` JSON 接口，复用用户现有的 github.com 登录，不引入 SDK、服务端或令牌存储。需要用户安装 GitHub CLI 并完成 `gh auth login`；macOS 从 Finder 启动且 PATH 缺少 gh 时检查对应架构的 Homebrew 标准位置。子进程使用参数数组、禁用交互、限定超时和输出大小，错误映射为稳定应用错误，原始输出不进入日志。

创建 Issue 工作区复用主进程已读 Issue 引用；由本地 Git 优先解析已有本地分支或完整提交，明确远程基准或本地缺失时再拉取对象，交给现有 `git worktree add` 与工作区初始化流程。远程预取与正式创建合并同一在途请求，成功结果短时复用；定向 fetch 不递归子模块、不写 FETCH_HEAD，并仅对该命令关闭自动维护，不改变用户 Git 配置。不依赖新版 gh 的 worktree 命令。Git 凭据继续使用用户既有 Git 配置，应用不配置全局凭据、不改变 remote、不上传分支。

## 存储层

当前桌面应用在按运行渠道和开发源码 worktree 隔离的 Electron 应用数据目录中，以 `project-state-v2` 作为当前业务状态根，使用版本化 JSON 保存项目、积木图、应用级收藏模板库、工作区 Agent 定义和 Agent 会话绑定，使用 JSONL 追加 Agent 工具审计记录。积木图写入 v5 并兼容读取 v2、v3、v4 与 v5，收藏模板库使用独立的 `block-template-library.json` 并只接受 schema v1，Agent 定义写入 schema v7 并兼容读取 v5/v6；图和 Agent 都以稳定 `workspaceId` 定位，模板库则以稳定 `projectId` 区分项目作用域并保留独立的全局作用域。项目内 `.cleancode` 和旧应用状态根不会被读取、迁移或回写。产品尚未公开期间旧测试数据不构成兼容性约束，旧状态保留在原位置但不加载。发布包与人工发布测试共享正式目录，每个未打包源码 worktree 使用稳定独立的开发 profile，自动化测试通过显式临时目录隔离。Run 终端恢复目录使用独立 schema v2 JSON checkpoint 与 schema v1 有界 JSONL 输出记录；单文件和全局容量、冷历史数量及保留时间均有限制，损坏 session 隔离处理。

Todo 在应用状态根的 `todos/<项目 ID 的 SHA-256>/` 分别保存各项目清单。同一项目的所有工作区共用该目录。清单以版本化 JSON 原子写入，截图单独保存；具体格式与并发规则见[待办清单](../contexts/todo/project-todos.md)。

CanvasDiagram 使用应用状态目录中的版本 1 JSON 文件逐图保存，按项目与工作区隔离。Renderer 通过 React Flow 承载整张图，用本地 SVG 和 HTML 绘制图内元素。图解文件的可选 `previous` 保存上一内容版本。用户核对关联源码时，Renderer 按需加载 `@babel/parser`，只解析 JS 和 TS 的静态导入与再导出。详见[画布图解](../contexts/canvas-diagram/canvas-diagram.md)。

CanvasArrangement 使用按项目与工作区隔离的 `canvas-arrangement.json` schema v6，保存视觉堆叠关系和类型化对象层级顺序。兼容读取 v1 至 v5。旧版本缺少层级顺序时使用默认顺序，后续写入升级 v6。顺序与堆叠共用串行仓储事务和原子替换，不直接保存 React Flow 的数值层级。

Electron Platform 在应用数据目录根部使用独立的 `window-state-v1.json` 保存主窗口正常尺寸、位置与正常、最大化或全屏模式；它是 Platform 拥有的技术偏好，不属于 `project-state-v2` 业务状态根或任何限界上下文仓储。该文件只接受 schema v1，缺失、损坏或不支持的版本均回退到安全默认窗口状态；显示器变化时保存的正常窗口边界会先规范化到当前可用工作区。最小化不持久化，屏幕外后台 E2E 只恢复尺寸。写入使用临时文件、文件同步与原子重命名。

Agent 应用级偏好继续使用独立的 schema v1 JSON。`mcpToolCategories` 保存画布、Agent 协作和 TODO 分类开关。三个分类均默认开启。旧配置缺少 TODO 时按开启读取，显式关闭的分类保留原值，读取不回写。新 Agent 的 MCP 默认开关与已有 Agent 的独立开关保持原有作用域。

需要原子替换的 JSON 状态采用临时文件、同步和重命名流程。限界上下文业务状态的所有读写必须通过应用层仓储端口完成；Electron 自有技术状态留在 Platform 的专用存储模块内。存储文件不是供 UI、Agent 或其他上下文直接修改的共享接口。

Project 保存 `workspace-initialization.json`，版本与迁移见[项目状态与持久化](../contexts/project/workspace-lifecycle.md#状态与持久化)。BlockGraph 在独立的 `workspace-prepared-templates.json` 中保存冻结模板，使用 schema v1，不展示在收藏列表中。图与 Agent 分别把初始化创建凭据和对象原子保存，进度写入失败后可避免重复创建。这些文件都位于当前应用状态根，不进入 Git worktree。

## 工程质量工具

当前质量工具包括：

- ESLint：检查 TypeScript、React、Node.js 脚本和测试代码。
- Prettier：统一代码、配置和 Markdown 格式。
- Vitest、Testing Library、Playwright：覆盖单元、集成、契约和端到端行为。
- Unit 测试通过 Vitest projects 按运行时需求分组：Presentation 使用 jsdom，其余 unit 使用 Node 环境；integration 和 contract 也使用 Node 环境，避免为不消费 DOM 的文件重复创建浏览器模拟环境。
- Electron E2E 由 Vitest 编排 Playwright；本地调用在 suite 级 global setup 中只构建一次桌面产物并串行执行。CI 在 Ubuntu 24.04、macOS 15 和 Windows 2025 分别构建系统原生 `out` artifact，每个平台只等待自身 build，再按已审查的平台历史耗时分到 Linux 4、macOS 4、Windows 6 个隔离 shard；Windows build job 额外分发经过 probe 的 native artifact，独立 packaged smoke job 复用相同产物并与源码 shards 并行。Linux 通过 Xvfb 提供显示服务器，每个 shard 内仍串行。`pnpm test:e2e:smoke` 提供本地关键路径反馈，`pnpm test:e2e` 运行完整套件。两者默认以屏幕外非激活的真实 Electron 窗口运行并关闭 renderer 后台节流，显式可见诊断入口复用同一套测试。每个场景隔离应用状态和 Provider，清理时用认证 health 证据定位 Provider，失败诊断连同 Provider 日志保留在本地 `test-results/`。
- 发布打包矩阵额外通过 Playwright `executablePath` 启动 unpacked 应用，复用确定性终端场景证明 ASAR、独立 Provider、`node-pty` 和平台原生 Electron 可执行文件能够组合运行；这条验证不替代三平台完整源码 E2E。
- dependency-cruiser：检查循环依赖、不可解析依赖和 DDD/Clean Architecture 依赖方向；领域规则包含 Shared Kernel 的分层边界，且共享内核不能反向依赖上下文或平台消费者。按实际上下文目录自动生成跨上下文 Domain 隔离规则，禁止各层直接导入其他上下文内部领域模型，允许符合分层规则的公开应用契约。
- Knip：检查未使用文件、导出、依赖和脚本配置。
- Husky：保留 Git hook 运行基础；当前不启用仓库级 pre-commit hook。
- `check:deps`：检查精确依赖版本。
- `check:max-lines`：限制代码文件行数。
- `check:logging`：使用 TypeScript AST 检查日志、错误构造归属和 IPC 错误边界；绑定符号覆盖导入别名、namespace 与常量别名，避免注释、字符串和局部同名误报。上下文 domain/application/infrastructure 的业务错误使用所属工厂，公共错误与保留错误身份的诊断重建遵循日志规范。
- `check:agent-provider-boundary`：自动发现内建 Provider，并阻止生产表现层依赖具体 Provider infrastructure 或品牌 ID。
- `check:theme`：检查集中主题、语义颜色 token 与由主题 CSS 生成的 canonical terminal palette。
- `check:motion`：检查生产 CSS 动效只消费语义时长与曲线 token；持续 spinner 和登记过的专属 motion owner 作为显式例外；生产样式和脚本不能按系统动效偏好分支。
- `check:i18n`：使用 TypeScript AST 检查生产表现层中的硬编码第一方 UI 文案。
- `check:portable-paths`：使用 TypeScript AST 阻止生产代码和测试手工拼接文件系统分隔符、用单平台绝对路径正则断言平台中立路径，以及 Unit/Contract 测试从宿主 `node:path` 读取 `delimiter` 或 `sep`；确定性测试必须显式选择 `posix` 或 `win32` 语义。
- `check:test-stability`：使用 TypeScript AST 阻止 Electron E2E 固定等待、原始 timer sleep、直接 `expect.poll` / `vi.waitUntil`、自动重试和捕获后重复场景动作；Node 侧状态轮询统一由测试支撑收口并保留最后观测诊断。
- `check:docs`：检查本地文档链接、Markdown 锚点、`docs` 目录归属和文档中心索引覆盖。

本地 TDD 收尾使用 `pnpm verify:quick`（兼容 `pnpm pre-commit`）。格式和 ESLint 检查改动文件，类型和未使用代码检查覆盖全项目。`pnpm check:harness` 集中执行项目规则，也由 CI 的 `pnpm check:quality` 调用。专项测试按改动与显式文件路径选择，选择依据见[开发协作规范](development.md#质量门禁规则)。CI 对每个 Pull Request 和 `main` 完整运行三平台静态检查、所有低层测试和 E2E 分片。Linux 和 Windows 的原生 integration 按历史耗时分配到各自的两个独立 runner，macOS 使用三个独立 runner，每片内串行。每个平台的 `pnpm build` 只在 E2E build job 执行一次，原生产物由同平台消费者复用。Vitest JSON 耗时报告和栅格阶段计时通过 `pnpm report:test-timings` 汇总。CI 保留首轮结果，不以 retry 隐藏失败。

## 候选技术与触发条件

以下技术都未采用，只有满足触发条件并完成独立 Spec 后才可进入当前技术栈：

| 候选                 | 评估触发条件                                     |
| -------------------- | ------------------------------------------------ |
| Monaco Editor        | 产品确认需要内嵌代码编辑器                       |
| SQLite + Drizzle ORM | JSON 无法满足数据规模、查询、事务或迁移需求      |
| Zustand              | React 本地状态导致可证明的跨组件一致性或性能问题 |
| WebSocket            | IPC 无法覆盖明确的跨进程/远程实时事件需求        |
| Tauri                | 包体、内存或安全边界成为主要约束                 |
| tldraw               | 产品从流程图明确转向自由画布或白板               |
| Yjs                  | 确认多人协作或离线冲突合并需求                   |

候选技术不得仅因“常见”而引入；必须说明它解决的当前问题、替代范围、迁移成本和验证方式。
