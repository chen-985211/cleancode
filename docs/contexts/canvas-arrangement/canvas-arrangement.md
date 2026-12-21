# 画布视觉整理

## 文档地位

本文维护 CanvasArrangement 上下文当前已经实现的跨类型画布视觉整理规则。终端、流程与组合定义仍以[画布语义契约](../../product/canvas-semantic-contract.md)为准；用户入口与稳定交互结果以 [UI 契约](../../product/ui-contract.md)为准；图片位置由 CanvasImage 拥有，终端、组合与 Agent 的位置和结构事实分别由 BlockGraph 和 Agent 拥有。

## 上下文职责

CanvasArrangement 拥有一个物理工作区内的视觉堆叠关系与已提交遮挡顺序：堆叠身份、当前锚点、有序成员引用，以及画布对象从后到前的层级顺序。堆叠是否存在是对象是否吸附的唯一事实，不存在“松散但仍吸附”的呈现状态。它不改变终端依赖、组合成员、Agent 身份、运行状态或对象尺寸，也不把视觉堆叠解释为可执行工作流或终端组合。

`CanvasArrangement` 是本上下文聚合根，以稳定 `projectId + workspaceId` 隔离。一个堆叠可以引用以下完整画布对象：

- 独立终端。
- 一条完整依赖流程，以稳定终端 ID 集合引用。
- 一个完整终端组合，以组合 ID 引用。
- 一个 Agent 控制台，以 Agent ID 引用。

同一对象不能同时属于多个堆叠；堆叠至少包含两个不同对象。已有堆叠与新对象再次堆叠时，必须完整包含每个被命中堆叠的全部成员，再以一个新堆叠替换旧关系，不能从已有堆叠中静默拆出部分成员。

堆叠与布局不变量失败归 `CanvasArrangementDomainError`；持久化损坏、版本及作用域失败由 `CanvasArrangementErrors` 的应用声明拥有。两类错误共用通用结构，不把本上下文词表登记到共享内核。

## 布局与动作

视觉整理以完整对象为排版单元。组合连同成员、流程连同全部终端一起移动；网格和全画布整理可以按既有依赖布局规则收紧流程内部间距，其他动作保持内部相对布局。所有整理都保持依赖连接、组合边界语义和节点尺寸。

- **吸附**：按当前从上到下、从左到右的稳定视觉顺序排列，以选择范围中心为锚点；不同尺寸对象共用左上基准，每层在 x/y 方向各偏移 `10` 画布单位，形成不随尺寸横向漂移的单一对角层次，有序成员同时决定遮挡层级。合并已有堆叠时形成一个新的吸附关系。
- **解除吸附**：只作用于一个完整堆叠。对象从当前锚点和同一左上基准沿统一的右下对角轨迹逐层递增错开，最上层先启动，其余层以短间隔依次揭开；纵向先按重力加速下落，接触终点后只做一次克制回弹，横向保持稳定收敛。位置提交成功后删除堆叠关系，散开后的坐标成为各对象的独立位置，不再整体拖动。解除使用短促、连续、可打断的空间动效，不读取或恢复吸附前的历史坐标，也不能退化成向四周放射、横向单排或互不相交的网格。
- **网格**：完整流程先复用 BlockGraph 的依赖层级规则收紧内部间距，保留依赖方向、成员身份和节点尺寸，再以收紧后的完整外框参与跨类型排列；其他对象保持自身尺寸。对象按真实占地从大到小形成稳定阅读层级，占地相同时保留原有从上到下、从左到右的视觉顺序；随后枚举确定性的紧凑行架方案，以外接占地和接近方形程度共同选择结果。每行只使用自身对象的真实宽高与 `48` 画布单位间距，较矮对象对齐所在行的底部基线，不继承其他行的大对象列宽或行高；完整网格仍以操作前的选择范围中心为锚点，并移除选择中涉及的全部完整堆叠关系。全部对象同帧开始重排，不使用逐个延迟或弹跳；即使选择不涉及已有堆叠，动效编排也必须至少保留到提交后节点投影完成，不能在同一次异步提交结尾被清空。x/y 轴分别使用无过冲的临界阻尼，移动距离越长响应越舒展，使远距离对象不会被迫以异常首帧速度硬拉入格位。
- **整理画布**：从画布空白菜单或已配置快捷键作用于当前工作区全部完整对象，包括视野外的对象。Agent 构成左侧区域，独立终端、完整流程和完整组合构成右侧区域；两区分别复用紧凑网格，区域间保留 `96` 画布单位间距，各区垂直居中，整体外框中心固定为画布坐标原点。同尺寸对象用稳定身份决定顺序，不依赖之前的位置或输入顺序；重复执行不改变最终布局。只有一类对象时只排列该区域，单对象直接居中。完整流程复用网格的依赖层级收紧规则，组合不拆分，全部已有有效吸附关系在位置提交成功后解除。该动作复用网格动效；位置提交成功后，Presentation 根据最终布局外框而非尚未更新的节点投影，适配实际安全视口并整体居中。最大缩放为 `100%`，最小缩放沿用画布边界；超过最小缩放可容纳范围时保留整体居中。空画布和整理进行中不可再次执行。
- **整体拖动**：拖动堆叠中的独立对象或组合标题时，以同一位移实时预览并提交全部成员及堆叠锚点。组合成员和依赖流程中终端的标题优先保留单终端作用域，不接管为堆叠拖动；流程本身由画布上的专用流程标签拖动。

BlockGraph 继续提交终端、流程和组合位置，Agent 继续提交 Agent 布局；CanvasArrangement 只在这些位置提交成功后提交堆叠关系。跨 owner 操作失败时必须补偿已完成的位置或关系写入，并向 Presentation 返回失败；成功不产生通知。

吸附、解除吸附、堆叠整体拖动、网格和全画布整理的提交及失败补偿统一进入 `CommitCanvasLayoutUseCase`，通过 `CanvasLayoutCommitPort` 调用各对象公开的位置入口和已有堆叠用例。命令以类型化关系变更区分创建堆叠、移动锚点和移除堆叠；Presentation 只提供布局计划与操作意图，不编排跨 owner 写入或补偿。移动批次必须等待全部写入完成才报告失败，多个写入失败保留全部错误；补偿基线记录每个流程终端的原始已提交坐标，不用流程外框平移代替恢复。位置恢复失败后仍继续尝试恢复已经移除的关系，聚合报告补偿失败，不宣称必然恢复成功。Presentation 对整理动作使用同步在途保护；工作区切换、卸载或用户手动移动视口后，旧请求可以完成原工作区的数据提交，但不能接管新视口。

## 选择、恢复与持久化

macOS 使用 `Command`、Windows/Linux 使用 `Ctrl` 在画布空白处拖出临时选择框。顶层对象的视觉外接矩形只要与框选区域相交就进入选择；命中流程或组合的任意部分时仍以完整流程或完整组合为选择单元，不能拆出内部成员。拖拽过程中实时投影命中对象，松开后移除临时选择框并保留对象选择态。命中某个有效堆叠中的任一对象时，选择扩展为该堆叠的全部有效成员；吸附状态只由最上层完整对象承担可见选择轮廓，避免重叠轮廓制造无意义的视觉噪声。解除成功后选择继续保留，全部对象恢复独立选择轮廓。

堆叠与层级顺序按项目目录哈希与稳定工作区 ID 写入独立、版本化的 `canvas-arrangement.json`，使用严格解析、同路径串行事务和原子替换。版本四增加 `layerOrder`，以终端、组合、Agent 的类型化稳定引用记录从后到前的顺序，包含折叠组合内的成员，不保存派生流程身份、连线或数值 `z-index`。引用必须唯一；当前流程、组合和堆叠约束由根级 Presentation 统一投影，完整流程不被外部对象穿插，堆叠内部仍以有序成员为准。版本五在层级顺序中加入图片的稳定 ID。版本六增加图解的稳定 ID。图片和图解只参与层级顺序。读取版本四、五时保留已有顺序，版本一至三使用默认顺序，下一次写入版本六。读取版本一时保留全部吸附关系，读取版本二时保留 `stacked` 记录并把旧 `spread` 记录解释为已经解除。

普通单选由根级 Presentation 临时提升选中节点及其所属的完整对象。吸附堆叠整体前移，选中的对象在堆叠内临时置顶。拖动期间优先显示拖动对象。单选不改变堆叠成员顺序、锚点或已提交层级，取消选择后恢复当前基础顺序。

只有有效拖动的位置提交成功后，才通过 `SaveCanvasLayerOrderUseCase` 保存层级；取消、位置保存失败、无位移、组合内成员回位或快捷执行位绑定均不写入顺序。Presentation 按工作区串行完成层级写入，保留各次在途预览，避免较早失败撤销较晚成功。已松手的请求在离开画布后继续保存原工作区；取消未松手拖动只清除临时预览。层级写入失败时保留上次顺序并撤销本次提升，已提交位置不回滚，界面提示失败。顺序写事务只修改顺序，不覆盖同时更新的堆叠关系。

工作区恢复时，Platform 根据 BlockGraph 与 Agent DTO 投影有效的堆叠和层级对象键。顺序中含图片时，CanvasImage 提供已发布目录的图片 ID，供 CanvasArrangement 一并清理已删除的层级引用。图解由 CanvasDiagram 提供仍存在的 ID。目录暂时不可读时保留相关顺序。折叠或加入流程不会删除仍存活终端的顺序。剩余不足两个成员的堆叠自动解散。持久化损坏、版本不支持或作用域不匹配必须显式失败，不能静默覆盖原文件。

## 实现与验证

| 层级           | 当前入口                                                                                                                                                                                                                                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain         | [`CanvasArrangement.ts`](../../../src/contexts/canvas-arrangement/domain/aggregates/CanvasArrangement.ts)、[`CanvasArrangementLayoutPolicy.ts`](../../../src/contexts/canvas-arrangement/domain/services/CanvasArrangementLayoutPolicy.ts)                                                                                       |
| Application    | [`application/use-cases`](../../../src/contexts/canvas-arrangement/application/use-cases)                                                                                                                                                                                                                                        |
| Infrastructure | [`FileSystemCanvasArrangementRepository.ts`](../../../src/contexts/canvas-arrangement/infrastructure/persistence/FileSystemCanvasArrangementRepository.ts)                                                                                                                                                                       |
| Platform       | [`canvasArrangementIpcHandlers.ts`](../../../src/platform/electron-main/canvasArrangementIpcHandlers.ts)、[`canvasArrangementReconciliationAdapter.ts`](../../../src/platform/electron-main/canvasArrangementReconciliationAdapter.ts)                                                                                           |
| Presentation   | [`presentation`](../../../src/contexts/canvas-arrangement/presentation)、[`workbenchCanvasArrangementSelection.ts`](../../../src/presentation/app-shell/projections/workbenchCanvasArrangementSelection.ts)、[`useCanvasArrangementActions.ts`](../../../src/presentation/app-shell/coordinators/useCanvasArrangementActions.ts) |
| Tests          | [`tests/unit/contexts/canvas-arrangement`](../../../tests/unit/contexts/canvas-arrangement)、[`tests/integration/contexts/canvas-arrangement`](../../../tests/integration/contexts/canvas-arrangement)、[`tests/contract/contexts/canvas-arrangement`](../../../tests/contract/contexts/canvas-arrangement)                      |

## 维护规则

- 新增视觉整理对象类型前，必须先确认其稳定身份、位置 owner、完整对象边界和失败补偿规则。
- CanvasArrangement 不得吸收 BlockGraph、Agent、Run 或 Project 的结构与生命周期事实。
- 堆叠不得被复用为终端组合、执行作用域、收藏模板或权限边界。
- 修改堆叠不变量、布局结果、层级顺序、恢复清理、吸附关系或持久化格式时，必须同步本文与对应领域、持久化和交互测试。
