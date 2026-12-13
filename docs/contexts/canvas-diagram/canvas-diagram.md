# 画布图解

## 适用范围

CanvasDiagram 管理 Agent 为当前物理工作区绘制的图解。产品交互见 [UI 契约](../../product/ui-contract.md#主画布)，三个阶段见[图解路线图](../../product/canvas-diagram-roadmap.md)。图内关系用于解释软件，允许分支与回路。只有 BlockGraph 的终端依赖进入执行计划。

## 使用方式

在支持并开启 CleanCode MCP 画布工具的 Agent 中提出请求，例如「画出图片从剪贴板进入画布的流程，给负责存储的模块标上实际文件和函数。把建议的缓存层用提议标出。」

优先用少量短标签说明主路径，用 `note` 表达原因或约束。把实现步骤放到 `parentId` 指向的下一层，选择图形后用「展开」查看。架构图、流程图与思维导图从左向右阅读，组内从上向下排列。时序图按参与者和消息的输入顺序阅读。工具用法见[原生 MCP](../agent/cleancode-mcp.md#当前工具目录)。

在节点的 `label` 中写出具体技术或模型名，例如「React 客户端」「Redis 缓存」「Claude」。客户端优先匹配内置的 AI 品牌，其次匹配技术栈。未匹配的节点根据标签含义和 `shape` 选用通用图标。`text` 和 `note` 保持纯文字。新图和已有图解共用这套规则，改名后图标随之更新。图标随应用提供，图解数据无需保存图标或外部链接。

图解直接显示在工作区主画布上。在任意图形上滚动或捏合可缩放主画布，在图形之间拖动可平移。拖动标题移动整张图。键盘聚焦标题后可用空格或回车拿起和放下图解，方向键调整位置，Escape 取消移动。悬停标题可查看完整名称或删除图解。选中模块后用方向键沿空间位置切换，按 Tab 进入源码、展开或追问操作。按 Escape 逐层返回。

以下是一次 `canvas_create` 的参数。源码行号随版本变化，绘制时应读取当前实现。例中的缓存是提议。图片存储节点关联完整的 `create` 方法，通过 `source.focus` 标出写入图片、写入元数据和移动目录的三行代码。

```json
{
  "action": "create_diagram",
  "input": {
    "title": "图片如何保存",
    "kind": "architecture",
    "nodes": [
      { "id": "paste", "label": "剪贴板", "shape": "client" },
      {
        "id": "save",
        "label": "图片存储",
        "shape": "database",
        "group": "工作区",
        "status": "implemented",
        "note": "原图和编辑信息写入临时目录后，一起移至目标位置。",
        "source": {
          "path": "src/contexts/canvas-image/infrastructure/FileCanvasImageRepository.ts",
          "symbol": "create",
          "line": 126,
          "endLine": 140,
          "focus": { "line": 132, "endLine": 134 }
        }
      },
      { "id": "cache", "label": "缩略图缓存", "group": "工作区", "status": "proposed" },
      { "id": "png", "label": "写入原图", "parentId": "save", "shape": "document" },
      { "id": "move", "label": "移动目录", "parentId": "save", "shape": "process" }
    ],
    "edges": [
      { "from": "paste", "to": "save", "label": "保存" },
      { "from": "save", "to": "cache", "label": "生成", "status": "proposed" },
      { "from": "png", "to": "move" }
    ]
  }
}
```

## 模型和更新

- 图解有稳定 ID、作图 Agent ID、画布位置、内容版本和标题。可选 `kind` 为 `architecture`、`flow`、`mind-map` 或 `sequence`。省略时按架构图显示。
- 整张图有 1 至 80 个图形、最多 160 条关系。图形 ID 在同一图解内唯一。可选形状为 `client`、`service`、`database`、`queue`、`document`、`process`、`decision`、`start`、`note`、`text`。标题、标签、注释与关系标签长度上限分别为 140、96、480、64。客户端只绘制内置图形和纯文本。
- 每个子项只有一个父级，父级必须存在且不能成环。连线两端必须位于同一层的同一视图中。组名只在当前视图内生效。`implemented` 和 `proposed` 分别表示 Agent 标注的现有实现与提议，省略状态时不推断实现情况。
- `source.line` 和 `source.endLine` 标明源码范围，`source.focus` 可指定其中一段关键实现。两组行号都从 1 开始，包含首尾，省略各自的 `endLine` 表示单行。指定 `focus` 时必须提供外层 `line`，关键行不得超出外层范围。提供 `symbol` 时在外层范围核对符号。缺少 `focus` 的图解仍按原有范围或唯一符号定位。
- 用 `canvas_inspect` 的 `inspect_diagram` 取得当前 `id` 和 `revision`。调用 `canvas_update` 的 `update_diagram` 时，提供完整的待改图形，按 ID 新增或替换。省略的图形保留。删除用 `removeNodeIds`，同时清理关联连线。移除有子项的父级时需一并移除或改挂其子项。若传入 `edges`，它会替换包括子视图在内的全部关系。
- `layoutDiagram` 从当前内容推导各层的尺寸、分组、形状位置和连线路径。创建时以各层共用的左上角为锚点，按各层最大宽高避让已有图解和调用方提供的画布占用。Agent 自动放置终端、流程或组合时，通过 `diagramRegion` 取同一最大宽高作为图解占用区域。展示和视口定位使用当前层的实际尺寸。更新保留用户摆放的位置，已有对象不会因内容增大被自动挪开。视图层级和当前选中的图形只在界面内保留。
- 内容版本从 1 起递增。旧版本写入返回 `CANVAS_DIAGRAM_CHANGED`，应重新读取后合并。移动只改变位置。其他 Agent 更新图解也保留作图者身份。

## 持久化与协作

`FileDiagramRepository` 在应用状态目录的 `canvas-diagrams/<scope-hash>/<id>.json` 逐图保存版本 1 的快照。作用域取项目 ID 和物理工作区 ID 的 JSON 数组的 SHA-256。每个作用域串行执行，临时文件写完再原子替换。损坏条目单独报告并保留原文件。关窗退出时等待写入完成。

Agent 通过 `AgentDiagramToolPort` 调用图解用例。Platform 在创建时提供画布占用，优先从作图者右侧寻找位置。成功提交后，窗口按作用域刷新图解。恢复与内容更新不抢焦点。CanvasArrangement 只持有层级引用。

源码引用使用工作区相对路径，可附符号与从 1 开始的闭区间行号。App Shell 交给 Project 的文件面板读取和定位，不接受外部 URL、绝对路径、父目录或 Git 内部路径。仅传符号时查找唯一的完整标识符匹配。无法确定范围时保留文件并提示核对。追问通过当前工作区已运行的 Agent 输入通道填入，绑定会话与启动代次，用户自行提交。

## 验证

领域与局部更新见 [unit](../../../tests/unit/contexts/canvas-diagram)，存储和真实渲染见 [integration](../../../tests/integration/contexts/canvas-diagram)，协议发现见 [MCP 契约](../../../tests/contract/contexts/agent/agent.diagram-mcp.spec.ts)。[桌面端到端测试](../../../tests/e2e/canvas-diagram.e2e.spec.ts)通过受控 CLI 完成创建、跳转和追问。
