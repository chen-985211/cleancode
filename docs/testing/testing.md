# 测试规范

## 文档地位

本文定义 cleancode 项目的测试组织方式和测试编写规则。

本文不重新定义架构规则。架构规则以 [架构文档](../engineering/architecture.md) 为唯一事实来源。AI 编码行为以 [开发协作规范](../engineering/development.md) 为准。

## 核心原则

- 测试目录必须按测试类型组织。
- 测试类型目录内部必须继续按 DDD 限界上下文或层级归属组织。
- 测试目录内部不得按 Clean Architecture 生产分层组织。
- 测试必须验证业务行为，不得只验证实现细节。
- 测试名称必须使用项目统一语言。
- 测试必须保持高内聚低耦合。
- 测试不得让生产代码为了测试而破坏封装。
- 测试必须遵循测试金字塔，默认选择能证明行为的最低测试层级。
- E2E 是少量、高成本、覆盖关键路径的测试，不得作为默认回归手段，也不得替代 unit、integration 或 contract 测试。
- 生产行为变更必须遵循 TDD，先写失败测试，再写最小实现，最后重构。

## TDD 流程

所有生产行为变更必须遵循 Red-Green-Refactor：

```txt
Red：先写失败测试
  ↓
Green：写最小实现让测试通过
  ↓
Refactor：在测试保护下重构
```

Red 阶段必须先表达期望业务行为。测试失败原因必须来自缺少目标行为，不得来自语法错误、测试环境错误或无意义断言。

Green 阶段只能实现让当前测试通过所需的最小代码，不得顺手扩展未确认行为。

Refactor 阶段不得改变外部行为。重构后必须重新运行相关测试。

纯文档、纯注释、纯格式化、测试重构、测试工具调整和构建配置调整不要求 TDD。

不要求 TDD 的测试或配置变更必须说明验证方式，并运行相关回归检查。

## 统一 Oracle 与参数化验证

测试统一必须以动作完成后的可观察结果状态为 oracle。相同意图和等价约束下，测试应证明不同输入与执行路径最终满足同一个后置条件，而不是要求它们使用相同算法、固定参数或中间步骤。

一个真实缺陷中的具体数值、对象类型、Provider、平台或操作顺序是回归样本，不自动等于完整需求。编写 Red 测试前，必须先判断该样本是否属于更一般的不变量；如果属于，测试必须同时锁定统一结果状态和原始回归样本。

同一语义的测试必须使用一个规范化结果状态 oracle。不同消费者不得各自复制近似断言、容差、阈值或期望值。oracle 应直接表达外部可观察的后置条件或领域不变量，不得绑定无产品含义的实现中间值。

参数化验证必须遵守以下规则：

- 列出会影响行为的输入维度、等价类、边界值和明确例外；原始缺陷样本只是矩阵中的一项。
- 使用表驱动或参数化测试让同一结果状态 oracle 覆盖对象类型、入口、状态和环境组合；组合过多时优先覆盖每个等价类、边界值和已知交互风险。
- 能从稳定注册表或契约发现同类实现时，应由测试矩阵读取该事实，防止新增类型静默漏测；不能自动发现时，必须维护一份集中、可审查的 canonical case table。
- 纯策略和不变量优先由 unit 测试穷举主要矩阵；integration 或 contract 测试证明各消费者正确接入；E2E 只保留低层测试无法证明的代表性用户路径。
- 显式差异必须有独立命名和理由，不得通过复制整套测试把偶然差异固化为产品规则。

以画布节点创建为例，若不变量是“创建后节点完整位于扣除遮挡层后的安全视口内，并保留规定边距”，统一结果状态 oracle 应断言节点屏幕矩形包含于安全视口矩形。当前缩放、窗口和安全视口尺寸、节点类型与尺寸、遮挡区域都是参数；目标缩放和动画步骤不是 oracle，某个具体缩放值只能作为回归样本。

修复单个案例但没有覆盖其所属不变量，或者同一语义存在多套结果状态 oracle，均不视为完整回归保护。

## 测试金字塔与层级选择

测试层级选择必须从低到高判断。开发协作 AI 和开发者不得因为用户从界面触发某个行为，就默认新增 E2E 测试。

选择测试层级时必须按以下顺序提问：

1. 是否可以用 unit 测试证明目标行为。
2. 是否需要真实基础设施适配器或本地外部能力，因此应使用 integration 测试。
3. 是否修改了端口、协议、事件或跨边界契约，因此应使用 contract 测试。
4. 是否仍有无法由低层测试证明的关键跨上下文用户路径，才考虑 E2E 测试。

Unit 测试优先覆盖以下行为：

- 领域规则、值对象、聚合不变量和领域服务。
- 应用层用例的输入、输出、错误和可观察副作用。
- 纯表现层状态、组件交互、表单校验、占位提示、按钮状态、文案和非真实浏览器依赖的 UI 行为。
- 能通过 fake、stub 或 mock 稳定表达的外部依赖交互。

Integration 测试用于证明应用层端口与基础设施适配器能真实协作，例如文件系统仓储、临时数据库、测试 PTY、本地测试进程或平台适配器。不得为了验证纯 UI 状态、纯领域规则或单个用例分支而新增 integration 测试。

Contract 测试用于证明调用方和实现方对稳定边界的理解一致，例如 IPC 载荷、运行期 Agent 工具协议、插件声明、应用层端口输入输出和跨上下文事件。

E2E 测试只允许作为测试金字塔顶端的少量关键路径验证。新增或更新 E2E 测试前，必须明确说明低层测试为什么不足以证明该风险。E2E 测试只覆盖主路径或已发生的端到端回归；边界条件、错误分支、视觉细节、表单提示、按钮状态和内部状态迁移应下沉到 unit、integration 或 contract 测试。

开发过程中应优先运行受影响层级的目标测试来获得快速反馈。最终需要运行哪些统一门禁，以 [开发协作规范](../engineering/development.md) 和根目录 `package.json` 的脚本为准。

### 界面体验验收

[用户体验验收规范](ux-acceptance.md)统一规定选测范围、体验底线和退化判定。这里说明如何取证。具体用例中的请求次数、视图复用和回收数量用于诊断相应实现，替换实现时仍应验证相同的用户结果。

异步界面优先用可控请求和时钟在[最低有效层](#测试金字塔与层级选择)验证时序。布局、闪动和真实焦点按[组件样式与真实渲染验证](#组件样式与真实渲染验证)核验。

| 场景     | 验证方法                                                                                                                                     |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 首次打开 | 分别带着和不带初始数据进入，暂缓次要请求。核对首屏、可执行的首个操作，以及未加载和空结果的区别。若有提前加载，检查不会自行安装、写入或授权。 |
| 重复进入 | 在请求中、完成后和数据变更后分别返回，再切换项目、账号或配置，核对首帧、数据归属和刷新结果。若有缓存，覆盖失效和写入后的更新。               |
| 加载过程 | 分批、乱序返回结果，期间输入或切换选项，核对位置、焦点、滚动、输入和最终选择。                                                               |
| 异常恢复 | 模拟离线、超时和部分失败，检查其他功能和重试入口。重试成功后返回旧请求，确认新结果未被覆盖、旧提示已清除。                                   |
| 操作反馈 | 对比自动与手动刷新，连续点击或按键，核对等待反馈、实际生效次数和结束状态。                                                                   |

### 性能对照

每轮将 `test-results/` 中的报告按原目录结构另存。复测时用 `CLEANCODE_UX_BASELINE_DIR` 指向上一版的报告根目录，`CLEANCODE_UX_STABLE_DIR` 指向历史稳定版，均可单独使用。先核实[对照条件](ux-acceptance.md#对照判定和交付)，工具再核对报告中的环境和样本。每轮分别查看 `comparisons` 与 `stableComparisons`。`null` 表示缺少可比证据，不能判通过。

项目轮换、工作区切换、终端与 Agent 首帧、多终端退出的报告保留原始样本和 `timings`。各项单列样本数、中位数、最大值和满 20 次时的 P95。对照记录所用统计量、前后值和变化百分比。`retest: true` 提示复测，按同一基线的独立配对结果确认退化。单次观测只作线索。

### 动效采样与复测

[终端与组合开合](../../tests/e2e/terminal-disclosure-motion.e2e.spec.ts)按[单帧预算](ux-acceptance.md#动画流畅度)判定。运行 `pnpm test:e2e tests/e2e/terminal-disclosure-motion.e2e.spec.ts --retry=0`，按轮保存 `test-results/terminal-disclosure-motion/` 下的 JSON。默认用例逐帧核对端口几何，`metrics-*.json` 含布局读取开销，仅作诊断。正式计时用以下环境变量在独立窗口复测。

- `CLEANCODE_MOTION_MODE=timing` 记录回调节奏和长任务，结果见 `timing-*.json`。另跑 `CLEANCODE_MOTION_MODE=trace`，查看 `trace-*.json` 中的主线程 CPU、样式、布局、绘制和去重后的 Chromium 呈现反馈。追踪会增加开销，和普通采样分开判读。
- 两种模式均可加 `CLEANCODE_MOTION_STRESS=1`，加测 6 个终端各以约 20 行/秒输出时的开合。
- 逐动作查看 `meetsMinimum` 和两组对照的复测信号。空数组表示未触发，`null` 表示无法判断。仍可用 `CLEANCODE_MOTION_BASELINE` 指定单个上版 JSON，优先于上一版目录，历史稳定版对照不受影响。

正式复测时两种模式各跑至少 3 轮，逐轮另存结果。仅筛选 `visible ports` 会跳过正式测量。以下为 POSIX shell 示例，PowerShell 用 `$env:CLEANCODE_MOTION_MODE` 设置同名变量再运行对应的 pnpm 命令。

```sh
CLEANCODE_MOTION_MODE=timing pnpm test:e2e tests/e2e/terminal-disclosure-motion.e2e.spec.ts -t "measures active" --retry=0
CLEANCODE_MOTION_MODE=trace pnpm test:e2e tests/e2e/terminal-disclosure-motion.e2e.spec.ts -t "measures active" --retry=0
```

### 项目切换与压力恢复

用 `pnpm test:e2e tests/e2e/project-sidebar.e2e.spec.ts -t "ten live views" --retry=0` 复测[项目侧栏](../../tests/e2e/project-sidebar.e2e.spec.ts)。在 `test-results/project-sidebar/rotation.json` 中分开查看热切换与压力恢复。

- 4 个项目、10 个 Agent 先轮换一圈，再记录 5 圈共 20 次点击。按[响应速度](ux-acceptance.md#响应速度)分别计到选中反馈和全部目标终端可用。交接期间检查旧画布或目标画布仍可见，选中项目和目标路径都匹配后再连续检查 20 帧。核对会话身份、内容就绪、祖先可见性、终端尺寸和输入控件。帧回调后的 DOM 观测只能用于诊断，无法证明物理屏幕的呈现情况。
- 按[资源管理](ux-acceptance.md#资源管理)测 3 次模拟严重压力。每次从渲染进程收到信号计到 8 个后台视图全部移除，核对 2 个前台视图仍在，另计从点击回访到可用的耗时。每次用一个不同的原进程续写未提交的命令。轮换间的 CPU 及进程工作集快照仅供诊断，长期趋势和正式优化对照另测。
- 按[性能对照](#性能对照)分别复核热回访、回收和恢复。空白、会话错配、输入丢失和回收异常直接判失败。

### 组件样式与真实渲染验证

cleancode 是 Electron 应用。检查或验收组件的样式、信息层级、布局、主题、裁剪、字体和交互视觉状态时，默认使用 Playwright 驱动项目依赖中的真实 Electron，并优先在隔离的 `BrowserWindow` 中挂载目标组件。项目组件的样式验收不使用 browser-use 或独立浏览器代替 Electron；jsdom 单元测试继续验证状态、文案和操作逻辑，不能作为实际渲染正确的证据。

隔离窗口必须直接加载生产组件及其项目主题、CSS、字体和必要的 React Provider，只对外部依赖和场景输入使用可控 fixture。画布缩放、portal、滚动容器或节点宿主会影响结果时，必须保留相应的真实宿主约束；只有完整应用才能复现的风险再进入应用级 Electron 场景。不得手写一份近似 HTML/CSS 或重绘截图来代替目标组件。

根据改动选择最低有效验证矩阵：浅色与深色主题、中文与英文、长文本与窄窗口，以及适用的默认、悬停、按下、禁用、错误和键盘焦点状态。浮层同时检查打开、关闭、Tab 顺序、Escape 与焦点返回；涉及动效时对照两种系统动效偏好，确认中间帧和最终交互结果一致。必须实际查看截图，并对可机械判断的用户结果检查页面几何或交互结果，例如文字和按钮是否完整可见、同级按钮是否保持一致、浮层是否超出窗口。截图存在或 DOM 文本存在本身不代表验收通过。

验证使用独立的临时 `userData` 和受控数据，默认采用屏幕外非激活的真实窗口，结束后清理进程、临时服务和 profile。截图、验证报告及诊断产物写入 Git 忽略的 `test-results/`。报告必须说明使用的 Electron 环境、已验证场景和未覆盖范围；Electron 无法运行时说明实际阻塞，不得将普通浏览器或 jsdom 的通过结果表述为 Electron 验证通过。操作步骤见 [隔离 Electron 组件样式检查](e2e-stability.md#隔离-electron-组件样式检查)。

隔离窗口检查是局部真实渲染验证，不等于新增完整用户流程 E2E，也不要求为每次可逆样式调整增加永久测试、截图快照基线或新的测试命令。需要长期回归保护时，仍按本节的测试金字塔选择最低有效层级；样式检查不替代已有行为测试或开发协作规范要求的质量门禁。

## 测试门禁

TDD 迭代中直接运行当前行为的测试，改动完成后运行 `pnpm verify:quick`。本地依次检查代码质量、项目 Harness 和本次改动的专项测试。可沿用 `pnpm pre-commit` 调用同一入口。

专项测试合并两组文件。第一组是相对 `HEAD` 新增、修改或重命名后仍存在的 spec，包括暂存、未暂存和未跟踪文件。第二组是命令行显式指定的已有 spec，可一次传入多个完整文件路径。已有用例足以证明改动时直接传它的路径。删除或下沉测试时传承接覆盖的用例。修改共享支撑或动态边界时，要主动选实际受影响的消费者。代码改动没有选中测试、路径拼错或任一检查失败，命令均返回失败。工作区干净且未指定测试时，命令提示没有本地改动并成功退出。要验证某次已提交的改动，显式传入它的专项测试文件。

测试命令和门禁顺序的可执行事实来源是根目录 `package.json`。

`pnpm check:quality` 聚合依赖、文档、文件规模、日志、Provider 边界、主题、动效、国际化、可移植路径、测试稳定性、格式、Lint、类型、依赖方向和未使用代码门禁；`pnpm test:core` 聚合全部 contract、unit 和 integration。`pnpm test:unit` 通过独立 Vitest projects 让 `tests/unit/presentation` 和 `tests/unit/contexts/**/*.presentation.spec.ts(x)` 使用 jsdom，其余 unit 使用 Node 环境；integration 和 contract 也使用 Node 环境。CI 的快速检查先运行 contract，再执行静态检查和 unit；原生 integration 在独立 job 中通过 `pnpm test:integration:ci` 串行运行文件，避免原生 PTY、端口和系统进程在同一 runner 内竞争。`pnpm test:core:ci` 保留为同一 runner 串行执行全部低层测试的入口。Linux integration 使用 `xvfb-run --auto-servernum`；专用 Electron/WebGL raster fixture 在 hosted runner 上显式启用 Chromium SwiftShader WebGL 后端，确保没有硬件 GPU 时仍执行图形集成验证。完整 E2E 保持应用自己的 renderer 选择与回退行为。Windows 的静态检查、contract/unit 分片和 integration 分片分别运行；每层两个 shard 的并集必须覆盖全部测试文件，每个 integration shard 内仍须串行。

国际化静态门禁必须通过 `pnpm check:i18n` 执行，并在 `tests/unit/support/check-i18n.spec.ts` 使用违规与合法 fixture 锁定检测边界。文案归属、不可翻译内容和 AI 修改要求以 [国际化规范](../i18n/README.md) 为准。

可移植文件系统路径门禁必须通过 `pnpm check:portable-paths` 执行，并由 `pnpm check:quality` 自动进入本地和三平台 CI。它检查 `src` 与 `tests` 中高置信度的手工路径分隔符拼接，以及对平台中立路径使用单平台绝对路径正则的断言；文件系统路径必须使用 `node:path` 的 `join`、`resolve`、`dirname`、`basename` 或显式 `posix` / `win32` API。Unit 与 Contract 测试不得从宿主 `node:path` 读取 `delimiter` 或 `sep` 来模拟另一平台，必须显式选择 `posix` 或 `win32`；需要验证当前原生系统路径行为的 Integration 与 E2E 测试保留宿主语义。URL、路由、静态路径 fixture 和已经明确规范化为 POSIX 的内部表示不属于违规。`tests/unit/support/check-portable-paths.spec.ts` 必须使用违规与合法 fixture 锁定这些检测边界。

测试稳定性静态门禁必须通过 `pnpm check:test-stability` 执行，并由 `pnpm check:quality` 自动进入本地和三平台 CI。它扫描 Electron E2E、直接 fixture、支撑代码和 E2E Vitest 配置，拒绝 `waitForTimeout`、统一状态轮询原语之外的 timer-only sleep、直接 `expect.poll` / `vi.waitUntil`、配置级自动重试，以及在循环中捕获并重复启动或执行场景动作。Node 侧普通轮询必须通过 `tests/support/e2ePolling.ts` 提交可观察状态、完成谓词、失败 deadline 和诊断描述；Playwright locator 自动等待和只计算页面内确定性状态的 `waitForFunction` 仍由 Playwright 生命周期负责。事件订阅、清理和“稳定一段时间”语义仍可在具体支撑中使用 timer 作为失败 deadline 或明确完成条件。`tests/unit/support/check-test-stability.spec.ts` 必须使用违规与合法 fixture 锁定静态检测边界，`tests/unit/support/e2ePolling.spec.ts` 必须证明状态决定成功且 deadline 保留最后观测诊断。静态门禁只拒绝可机械证明的高置信度违规，不能替代对 `observe` 与 `accept` 业务语义的行为测试和审查。

主题静态门禁必须通过 `pnpm check:theme` 执行。除禁止生产 UI 在集中主题文件外写入颜色字面量外，它还必须校验由主题 CSS 确定性生成、供 Run 与 Presentation 共用的 canonical terminal palette，并拒绝缺失或陈旧生成物；显式生成入口是 `node scripts/check-theme.mjs --write-terminal-palette`，`tests/unit/support/check-theme.spec.ts` 使用生成、陈旧和合法 fixture 锁定边界。

Agent Provider-neutral Presentation 门禁必须通过 `pnpm check:agent-provider-boundary` 执行。它必须从内建 contribution 的静态 descriptor 自动发现当前和未来 Provider ID，拒绝生产表现层中的品牌 ID 与具体 Provider infrastructure 引用，并在无法发现 ID 时失败关闭；`tests/unit/support/check-agent-provider-boundary.spec.ts` 锁定未知 Provider、TSX/CSS、import、legacy 例外和发现失败边界。Provider registry 与组件仍须分别使用行为测试证明未知 descriptor 能沿通用路径工作，静态门禁不能替代 capability 降级与 attach/retry 测试。

`pnpm test` 可单独执行全部低层测试和关键 smoke：

```txt
pnpm test:contract
  ↓
pnpm test:unit
  ↓
pnpm test:integration
  ↓
pnpm test:e2e:smoke
```

底层测试必须先失败先反馈。本地 integration 最多并行两个测试文件，限制真实子进程、PTY 和 Electron 的同时启动量；CI integration 保持文件串行。并发数需要结合首轮失败率和墙钟时间调整，不能把 worker 数直接等同于可用 CPU 核数。`smoke` 标签只用于少量关键跨上下文主路径。本地快速验证需要真实 Electron 时，按文件定向执行，沿用 E2E 专用配置和串行约束。

`pnpm test:full` 按相同顺序运行 contract、unit、integration 和完整 `pnpm test:e2e`，由完整门禁 `pnpm verify:full` 调用。完整 Electron E2E 也由 [Electron E2E workflow](../../.github/workflows/e2e.yml) 在每个 Pull Request 和 `main` 分支上执行；发布前或排查整套交互时可以单独使用 `pnpm test:full`。CI 可以把完整 E2E 分到独立 runner，但每个 runner 内仍必须串行执行，不能让系统剪贴板、端口或 Electron profile 在同一环境中竞争。

任何新增测试类型、调整测试目录或改变快速/完整门禁时，都必须同步维护 `package.json`、对应 CI workflow 和本文档。

开发协作 AI 在最终说明中必须说明新增或更新了哪些测试、运行了哪些测试，以及是否存在未覆盖风险。

### 全量跨平台门禁

桌面应用的支持矩阵是 macOS、Linux 和 Windows，平台条件分支或在其他系统上生成 PowerShell 文本不算 Windows 验收。[Full cross-platform quality workflow](../../.github/workflows/agent-terminal-platform.yml) 不使用路径过滤，每个 Pull Request 和 `main` 都必须在三个原生平台上执行 `pnpm check:quality`、全部 unit/integration/contract 和 `pnpm build`。Linux 和 Windows 的原生 integration 各使用两个独立 runner，macOS 使用三个，每片内串行。Linux 与 macOS 的快速质量检查（contract、静态、unit）各使用一个独立 runner。Windows 保留独立静态检查和两个 contract/unit shard。快速检查不等待 Electron/native 准备，contract 先于 unit。稳定的汇总 job 要求所有平台与分片成功，取消或遗漏不能视为通过。三平台构建由 Electron E2E workflow 的各平台 build job 执行 `pnpm build`，同时完成类型与原生产物验证，质量 workflow 不再重复构建：

| Runner       | 原生边界                     | 必须证明                                                                                     |
| ------------ | ---------------------------- | -------------------------------------------------------------------------------------------- |
| macOS 15     | node-pty + POSIX PTY/shell   | 全量静态与低层测试、构建、前台任务、端口所有权和 Electron 主路径                             |
| Ubuntu 24.04 | node-pty + POSIX PTY/shell   | 与 macOS 相同，并使用 Linux `/proc` 证明监听 PID 和进程祖先关系                              |
| Windows 2025 | node-pty + ConPTY/PowerShell | 全量静态与低层测试、构建、npm `.cmd` CLI、`Ctrl+C`、退出码、端口所有权和外层 PowerShell 可写 |

[Electron E2E workflow](../../.github/workflows/e2e.yml) 通过可复用的构建和分片测试流程，在每个平台分别构建一次原生产物，再运行 Linux 4、macOS 4、Windows 6 个独立 shard，共 14 个 E2E 分片任务。入口 workflow 显式连接每个平台自己的 build 与 E2E，不等待其他平台的构建矩阵；Windows packaged smoke 只在入口定义一次并依赖 Windows build，Linux/macOS 流程不声明 Windows 专用任务。Windows build job 额外准备一份与当前平台、架构、Electron 和 `node-pty` 版本精确匹配的 native artifact，各 Windows shard 恢复后必须重新执行 Electron native probe，不得各自重复编译。Windows packaged terminal 与 Provider smoke 使用同一份已验证产物在独立 job 中打包，并与源码 E2E shards 并行；它们仍是必需验收，不能被完整 shard 替代。Linux 通过 Xvfb 提供真实显示服务器；Windows 使用 PowerShell/ConPTY 和 `.cmd` fixture；每个 shard 内关闭文件并行和自动重试。某个平台 runner 未执行或失败时，最终报告必须写为“该平台未验收”，不得以模拟测试或另外两个平台通过宣告跨平台完成。

## 测试耗时与分片

Vitest 命令保留标准控制台结果，并把 JSON 报告写入被 Git 忽略的 `test-results/timings/`。`pnpm report:test-timings` 输出最慢文件、通过/失败/跳过数量和栅格阶段耗时；CI 无论成功或失败都上传各 runner 的报告，保留 14 天。文件耗时可能包含 hooks，不能把并行文件时长相加当作墙钟耗时。性能判断需要同时比较首轮失败率、整体墙钟时间和 runner 总分钟数，不允许靠自动 retry 或删除测试改善数字。

`tests/support/testShardSequencer.ts` 按各平台和测试层的历史耗时分配测试文件。纯 integration 和纯 E2E 分片分别使用 `tests/fixtures/integrationDurations.json` 和 `tests/fixtures/e2eDurations.json`。contract 和混合运行沿用 Vitest 默认分片。历史记录只提供耗时权重；测试集合始终来自 Vitest 实际发现结果。新文件使用历史中位数估算，已删除文件不得复活，输入顺序不影响分配，分片并集必须完整且无重复。更新权重时记录来源 commit/run，不能从未审查的远程 cache 直接决定测试是否执行。`test-shard-assignment.spec.ts` 覆盖多种分片数、未知文件、失效权重、输入顺序和完整当前套件。

当前权重来自 commit `971e519b` 的三平台报告。运行 `52844319271` 每个平台各覆盖 125 个 integration 文件，运行 `52844319215` 各覆盖 46 个 E2E 文件，每个文件只计一次。权重取 Vitest 文件结束时间减开始时间，四舍五入到毫秒，最小为 1。按当前分片数回放历史权重只能估算文件执行时间。macOS 的集成测试分成 3 片，减少单个任务对总耗时的影响。构建完成后，4 个 E2E 分片可随机器空出陆续开始。评估分片数时，还需计入排队、安装和产物恢复时间。Windows contract/unit 与 native integration 继续各保留两片，不能通过合并分片掩盖文件锁或资源清理竞态。E2E 入口 workflow 传入各平台连续的一基分片索引，执行命令的总数取该 matrix 的实际 job 总数，避免索引与分母分别维护。每个 runner 内保持串行，平台间共享的只有不可变构建产物；允许 runner 全并发，但实际排队仍受 GitHub 配额和平台容量限制。增加 runner 会增加安装与准备开销，验收同时看墙钟时间和 runner 总分钟数。

[终端多项目性能对照](../../.github/workflows/terminal-view-measurements.yml) 仅通过 `workflow_dispatch` 按需运行，保留三平台同机新旧版本对照。常规 PR 和 `main` 流程继续运行完整的功能回归。

## 专项回归

### 画布交互回归分层

参数矩阵优先由低层 owner 测试承担；完整应用保留真实指针、焦点、渲染和持久化边界的代表性场景。下沉覆盖后才精简重复参数，不通过 skip 或放宽断言压缩时长：

| 行为                           | 低层覆盖                                                                                                                                                                                     | 保留的 Electron 主路径                                                                           |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 快捷栏目标、组合状态和聚焦范围 | `quick-execution-focus.spec.ts`、`quick-execution-actions.spec.tsx`、`block-graph.quick-execution-bar.presentation.spec.tsx`                                                                 | 折叠组合连续聚焦、窄窗口完整目标可见、真实拖拽不移动画布对象；另保留命令执行与编辑焦点流程       |
| 标题选择与拖动                 | `workbench-node-selection.interactions.spec.tsx` 覆盖三种对象 × 三种选择状态                                                                                                                 | 每种对象保留点击阈值边界、已选中另一节点时拖动及真实键盘输入；不在 E2E 重复完整选择矩阵          |
| 终端连线、展开和组合几何       | `terminal-dependency-edge.spec.tsx`、`terminal-edge-motion-geometry.spec.ts`、`workbench-object-spring*.spec.ts`、`workbench-group-member-motion.spec.ts`、BlockGraph disclosure/layout 测试 | 非整数缩放下实际拖动、resize、连线附着、展开中拖动、快速反向与无重叠帧；WebGL 保留多成员压力场景 |

箭头方向与连接端点的参数矩阵直接验证生产 SVG 组件，真实 SVG 附着继续由 resize 场景覆盖。纯几何、主题或缩放参数不应各自再启动一份完整应用。真实 PTY、Provider 恢复、工作区切换、端口治理、应用退出和安装包路径继续保留 E2E。

### 终端与应用恢复

[普通终端恢复测试](../../tests/e2e/terminal-runtime-recovery.e2e.spec.ts)分别覆盖正常重启、渲染进程或主进程崩溃后重连同一存活会话，以及 Terminal Provider 崩溃后回退为只读历史。跨平台验收时单独核对 Windows 主进程崩溃后的重连结果。Agent 的退出清理与原生会话恢复见 [Agent 验证矩阵](../contexts/agent/agent-session.md#验证矩阵)。

成功场景直接关闭 Playwright Electron context，由其终止追踪并释放临时资源；不额外等待一轮无须保存的 trace flush。失败场景仍在关闭前有界导出追踪、截图和诊断，真实进程退出与 Provider 清理仍独立验证，不能吞掉关闭失败。

栅格测试保留 DPR × ESM/CJS × zoom/raster/theme/columns 的全部参数和同一个像素断言。`terminalRasterBrowser` 分别记录模块加载、准备、渲染事件、下一帧和像素读取耗时。默认使用屏幕外非激活窗口；`CLEANCODE_RASTER_WINDOW_MODE=hidden` 仅用于定向诊断旧隐藏窗口调度。窗口配置不构成性能或可见性证据，仍须在三个原生平台检查完成结果和实际耗时。

### 画布性能验证

固定项目样例、窗口尺寸、节点数量、输出负载和操作序列，记录设备、系统、刷新率与优化前后的数据。覆盖空画布、常用规模和稠密画布，比较连续平移缩放、打断定位、侧栏和组合开合、批量创建终端与 Agent、离屏及切回工作区。分别施加无输出、聚焦终端输出和多后台终端持续输出。

- 组件测试检查更新次数、队列顺序与调度边界。真实 Electron 记录连续掉帧、长任务、React 提交及视口、小地图和节点的更新成本。
- 检查输入回显延迟、最老输出等待时间、积压字节和恢复连续性。长时间运行后核对终端实例、WebGL 上下文、监听器、内存和 GPU 资源能否释放。平均帧率提高不能抵消输入、正确性或资源回归。
- 高刷新率验收分别记录 Windows 60/144/240 Hz 和 macOS 原生刷新率的实测范围。单台设备、模拟时钟或短时采样不能证明其他设备与长时间运行的表现。

### 桌面设置回归

按改动风险选择下表中的场景。可控的状态和错误分支优先下沉。依赖真实系统的项目在发布检查中逐平台记录打包方式、授权状态和结果。缺少真机证据的组合标为待实测，模拟通过不能代替。

| 范围         | 关键检查                                                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 显示与导航   | 组合系统缩放、窄窗、长译文、明暗主题与键盘导航。切换分类、搜索、取消和重开后检查焦点、未保存输入、工作区与运行会话。                                           |
| 系统集成     | 真机验证浏览器和 Shell 的自定义路径、失效回退和恢复。打包后检查登录项被拒绝、两个托盘开关组合、窗口恢复、主动退出与更新，以及多个 Agent 运行和结束时的防休眠。 |
| 通知         | 验证系统授权、提示音、前后台切换与勿扰。权限被拒绝时不误报成功。                                                                                               |
| 终端         | 不同字体和 GPU 下检查等宽回退、中英文与 emoji、缩放及光标。覆盖剪贴板授权、键盘与右键多行粘贴，取消后焦点返回且无输入，确认后仅写入一次。                      |
| 工作区与偏好 | 验证重载、旧配置、项目隔离、路径越界、符号链接、权限不足和复制中断重试。已有文件不覆盖，初始化不重复。移除设置入口时保留用户数据。                             |

## 标准目录结构

先选测试类型，再按职责归档。上下文测试放在 `tests/<类型>/contexts/<context>/`，与对应生产上下文同名。上下文目录下不再按生产代码的层级拆分。

| 目录                 | 归属与约束                                                                                                                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/`        | 上下文单元测试和根级 `shared-kernel/`、`platform/`、`presentation/`、`support/` 测试。需要 DOM 的上下文表现层测试以 `.presentation.spec.ts` 或 `.presentation.spec.tsx` 结尾，由 jsdom 执行。 |
| `tests/integration/` | 上下文内真实适配器与进程集成。平台能力放在 `platform/`。                                                                                                                                      |
| `tests/contract/`    | 上下文端口、运行期 Agent 工具协议与跨上下文事件。共享内核与平台协议分别放在 `shared-kernel/` 和 `platform/`。                                                                                 |
| `tests/e2e/`         | 跨上下文的端到端用户流程。                                                                                                                                                                    |
| `tests/fixtures/`    | 仅放测试数据、夹具及其生成器。专属与共享夹具的要求见[测试边界](#测试边界)。                                                                                                                   |
| `tests/support/`     | 测试运行器配置、通用断言与支撑代码。测试工具本身的用例放在 `tests/unit/support/`，不在此处放测试文件。                                                                                        |

## 测试类型

### Unit

Unit 测试验证一个聚合、领域服务、用例、策略、值对象或纯组件的行为。

Unit 测试必须快速、稳定、无真实外部依赖。

外部能力必须使用 fake、stub 或 mock。

### Integration

Integration 测试验证应用层端口和基础设施适配器之间的集成行为。

Integration 测试允许使用临时 SQLite、临时文件目录、测试 PTY 或本地测试进程。

Integration 测试不得依赖用户真实环境、真实凭据或不可控网络。

### Contract

Contract 测试验证端口契约、运行期 Agent 工具协议、插件声明和跨上下文事件契约。

Contract 测试必须保证调用方和实现方对输入、输出、错误和副作用的理解一致。

以下变更必须新增或更新 contract 测试：

- 应用层端口输入、输出、错误或副作用变化。
- 运行期 Agent 工具协议变化。
- 插件声明、积木注册 schema 或运行器契约变化。
- 跨上下文领域事件名称、载荷或语义变化。

### E2E

E2E 测试验证完整用户流程，是测试金字塔中最少、最慢、最接近真实用户路径的一层。

E2E 测试只能覆盖关键路径，不得替代上下文内的 unit、integration 和 contract 测试。不得因为改动发生在 UI 上、按钮由用户点击、或功能最终可由用户操作，就自动新增 E2E 测试。

以下变更必须先评估是否需要新增或更新 E2E 测试；只有低层测试无法证明完整风险时，才新增或更新 E2E 测试：

- 影响用户从界面发起并完成的核心流程。
- 影响多个限界上下文协作的可见行为。
- 影响运行期 Agent 创建、修改、运行或修复积木图的主路径。
- 修复已发生的端到端回归缺陷。

以下场景不得优先使用 E2E 测试：

- 纯领域规则、用例分支、值对象、格式化、排序、过滤或状态计算。
- 单个 React 组件的显示状态、表单 placeholder、按钮 disabled/hover/focus、tooltip、文案或布局细节。
- 已能由 unit、integration 或 contract 测试稳定证明的行为。
- 为了提高覆盖率、补心理安全感或观察实现细节而新增的重复测试。

每个新增 E2E 测试必须保持范围最小，只验证一个关键用户目标。若同一能力有多个边界条件或失败分支，E2E 只覆盖代表性主路径，其余分支必须放到更低层级。

### E2E 稳定性与诊断

Electron E2E 必须使用确定性同步条件，不得以固定时长的 `waitForTimeout` 代替进程、协议或界面状态就绪。终端场景必须按当前 `sessionId` 等待精确输出 marker；只验证终端渲染或选区时应使用可控本地程序产生固定输出，不得额外依赖交互式 shell 的启动时机。验证 PTY 工作目录时应查询 Run 上下文公开的工作目录能力，不得通过输入 `pwd` 后解析界面回显间接推断。

普通终端跨 worktree 保留场景由 `git-branch-workspaces.e2e.spec.ts` 使用超过 8192 字符的本地 fixture 覆盖：断言返回后仍是原 `sessionId` 和原 xterm DOM surface、隐藏期间输出可见，并通过 `Shift+PageUp` 读取早于文本尾部的滚动历史。该场景必须留在真实 Electron E2E，因为 jsdom 不能证明 xterm buffer、DOM reparent、node-pty 与 IPC 输出的组合行为；精确身份路由和生命周期清理分支仍由 unit 测试覆盖。

普通终端日常交互主路径由 `terminal-daily-interactions.e2e.spec.ts` 在同一真实 session 中覆盖 Unicode 输出、搜索结果、WebGL context loss 后的 DOM fallback，以及降级后的剪贴板输入到 PTY。该场景必须使用真实 Electron，因为 unit 测试无法证明 GPU context、真实 xterm buffer、ClipboardEvent、IPC 和 node-pty 的连续组合；搜索分支、链接授权、粘贴分片和 renderer controller 清理仍放在 unit、integration 与 contract 层。

普通终端跨应用恢复主路径由 `terminal-runtime-recovery.e2e.spec.ts` 代表性覆盖正常退出重开、renderer/main/Provider 故障和多终端自然退出。它必须保留在真实 Electron E2E，因为低层测试不能证明 detached Provider、Electron 生命周期、preload/renderer 对账、真实 PTY 连续输入、精确会话身份和可写 live/只读 history 交互的组合；永久关闭、项目清理、工作流保留限制、启动锁回收、checkpoint 边界、协议、损坏数据、监听所有权和容量分支继续下沉到 unit/integration。

单次本地 Electron E2E 调用只允许在全局 setup 中构建一次产物，测试文件不得各自重复构建。CI 必须在 macOS、Linux 和 Windows 分别生成该系统的不可变 `out` 和 Electron runtime artifact；同一系统的全部 shard 共享对应 artifact，不能跨系统复用 Electron 或 `node-pty` 产物。Windows `node-pty` cache key 必须覆盖架构、lockfile、补丁、Electron builder 配置和 native 准备/验证脚本，不得使用宽泛 restore key；build job 导出的 run-scoped native artifact 必须携带平台、架构、Electron 和 `node-pty` 版本 manifest，消费者恢复后删除 fallback 并通过真实 Electron probe 才能启动测试或打包。分片仅可在显式预构建模式下跳过构建，并在启动测试前 fail closed 校验 main、preload 和 renderer 入口均存在。场景之间仍必须使用独立 Electron 进程、项目目录和应用状态目录，并在清理时等待 Electron 进程退出。跨应用终端场景还必须通过认证 health/instance 证据定位并停止该场景的 Provider；不得只凭 metadata PID 清理，也不得把 Provider 留给后续场景。

`pnpm test:e2e:smoke` 只运行带 `smoke` 标签的关键路径；`pnpm test:e2e` 运行完整套件。两者默认使用屏幕外非激活的真实 Electron `BrowserWindow`，并校验窗口已经显示、未获得焦点且不与任何显示器边界相交。窗口必须在 renderer 就绪后通过 `showInactive()` 显示，E2E 模式必须关闭 renderer 后台节流；macOS 保持正常应用激活策略和 Dock 图标行为。该模式必须保留真实 renderer、GPU、IPC、PTY、页面几何、截图和 trace，不得替换为纯 Chromium headless 或通过禁用 GPU 改变被测运行时。Linux CI 使用 Xvfb 提供显示服务器。跨平台终端场景必须使用 `tests/support/e2eTerminal.ts` 的平台 shell、PATH 和 Node 命令生成器，不得在通用 spec 中直接写 `/bin/sh`、`printf`、`pwd` 或 Unix shebang 假设。

`pnpm test:e2e:visible` 使用相同构建产物、启动支撑和测试套件，仅显式显示 Electron 窗口用于诊断。只有必须验证系统焦点、原生对话框、原生菜单或操作系统级输入的个别场景，才应通过该入口定向运行；这类场景不得迫使默认套件切回前台。系统剪贴板不要求窗口可见，但测试必须在 `finally` 中恢复原值，且不得与其他剪贴板写入场景并行执行。

E2E 失败时必须保留足以定位异步缺口的诊断产物，至少包括页面截图、Playwright trace、Electron/renderer 日志、当前终端 `sessionId` 和输出尾部；涉及持久 Provider 时追加其有界诊断日志尾部。失败产物写入被 Git 忽略的 `test-results/`，不得污染业务目录或持久化 fixture。重试只能用于暴露并统计 flaky，不能替代确定性同步和根因修复；本地统一门禁不得靠静默重试掩盖首次失败。

确定性触发、完成条件、稳定身份、断言 oracle、场景隔离、清理和失败证据的落地方法见 [E2E 稳定性改造手册](e2e-stability.md)。该手册是操作指南，不改变本文件定义的测试规则。

## 命名规则

测试文件名必须表达业务行为。

标准格式：

```txt
业务对象.行为.spec.ts
```

示例：

```txt
block-graph.connect-blocks.spec.ts
run.execute-graph.spec.ts
agent.record-tool-call.spec.ts
```

测试用例名称必须描述行为结果，不得描述函数实现。

## 测试边界

每个限界上下文的测试默认只测试本上下文行为，并放在对应测试类型目录下的 `contexts/<context>` 中。

跨上下文行为必须放在发起协作的上下文测试中，或放在 `tests/e2e`。

不得在一个上下文测试中直接修改另一个上下文的内部模型。

不得通过测试绕过聚合根修改聚合内部状态。

## 测试数据

测试数据必须按使用它的限界上下文或层级归属放置。

上下文专属 fixture 必须放在 `tests/fixtures/contexts/<context>`。

跨上下文共享 fixture 只能放在 `tests/fixtures` 中有明确归属的目录，且不得包含业务规则。

测试数据生成器必须使用统一语言命名。

## 开发协作 AI 测试要求

开发协作 AI 修改业务规则时必须新增或更新 unit 测试。

开发协作 AI 修改应用层用例时必须新增或更新 unit 测试。若用例输入、输出、错误或副作用变化，必须补充 contract 测试。

开发协作 AI 修改基础设施适配器时必须新增或更新 integration 测试。

开发协作 AI 修改运行期 Agent 工具协议、插件声明或跨上下文事件时必须新增或更新 contract 测试。

开发协作 AI 修改关键用户流程时必须先做测试层级选择，并优先补充能证明行为的最低层测试。只有低层测试无法证明跨上下文主路径风险时，才新增或更新 E2E 测试。关键用户流程是用户通过界面、运行期 Agent 或本地项目文件完成的核心端到端行为，但“由用户触发”本身不是新增 E2E 的充分理由。

开发协作 AI 新增或更新 E2E 测试时，必须在 Spec、Plan 或最终说明中写明：低层测试为什么不足、该 E2E 证明的用户目标是什么、是否存在可下沉到 unit、integration 或 contract 的分支。

开发协作 AI 必须先创建或说明失败测试，再实现生产代码。

开发协作 AI 修复具体回归时，必须说明该样本是否属于更一般的不变量；属于时必须使用统一结果状态 oracle 补充参数化矩阵，不得只锁定原始案例。

开发协作 AI 不得用快照测试替代业务断言。
