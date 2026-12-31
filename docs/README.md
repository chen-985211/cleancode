# cleancode 文档中心

从要解决的问题找到负责的文档。AI 开工时的阅读范围由 [AGENTS.md](../AGENTS.md) 决定，普通链接只用于查阅。

## 文档生命周期

同一条规则只在一个地方维护。先判断这段内容在换一次实现、切换分支或发布下一版后，是否还能指导设计和验收。

| 内容     | 放在哪里                                                       | 何时处理                                                                                                                                                                 |
| -------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 长期规则 | 本页列出的工程、产品、测试规范或领域专文                       | 改变行为时同步更新规则和验证，直接替换旧结论。通用规则写一次，具体功能只补充适用边界与例外。                                                                             |
| 专项参考 | 上手指南、兼容性矩阵、排障指南                                 | 保留可复现的方法与条件。平台、版本或依赖变化时复核，区分已验证、未实测和已知限制。                                                                                       |
| 候选方向 | [UI 路线图](product/ui-roadmap.md)或对应领域明确标出的候选章节 | 只写尚未交付的目标、前提和风险。实现后将稳定结果移入对应契约，删除已交付或放弃的条目。                                                                                   |
| 任务记录 | 对话、任务、PR、CI 或发布检查记录                              | 本次 Spec、Plan、取舍、截图、提交顺序和通过数量随任务保存。合并前提取可复用规则和回归用例，将未实测项及复现条件交给跟踪任务或发布检查，再移除临时文档。历史由 Git 保留。 |

业务规则按职责放在 `contexts/`，跨模块的产品、工程、国际化和测试规则分别归入 `product/`、`engineering/`、`i18n/` 和 `testing/`。涉及多层的终端专项资料归入 `terminal/`。

新增主题前先检查能否并入现有章节。只在有独立职责和维护理由时新增文档，并在这里直接链接。`docs/` 根目录只保留本索引。移动或删除文档时同步更新引用和阅读路由。`pnpm check:docs` 检查链接、锚点、结构和索引覆盖，内容是否仍符合实现需另行核对。

## 产品与界面

- [产品功能与快速上手](product/feature-guide.md)说明当前能做什么、从哪里开始。
- [画布语义契约](product/canvas-semantic-contract.md)统一终端、流程、顶层执行单元与组合的定义。
- [UI 契约](product/ui-contract.md)定义用户操作、作用范围、状态含义和结果。
- [UI Style Guide](product/ui-style-guide.md)定义共用的视觉层级、控件、交互反馈、动效和可访问性。局部数值与算法留在实现和测试中。
- [国际化规范](i18n/README.md)管理界面文案、语言目录、消息键和翻译边界。

## 工程与验证

- [开发协作规范](engineering/development.md)规定任务分级、开工、实施、验证和交付。
- [架构文档](engineering/architecture.md)规定分层、依赖方向与协作方式。[上下文地图](engineering/context-map.md)列出当前上下文、数据归属与跨模块调用。
- [技术栈说明](engineering/tech-stack.md)说明框架、运行环境、依赖、打包和发布。[日志与错误规范](engineering/logging.md)规定诊断、错误传递和脱敏。
- [用户体验验收规范](testing/ux-acceptance.md)规定如何按改动选择场景、衡量响应与流畅度、评估资源开销和处理性能退化。
- [测试规范](testing/testing.md)规定测试分层与验证方法，包含[异步界面验证](testing/testing.md#界面体验验收)、[画布性能验证](testing/testing.md#画布性能验证)和[桌面设置回归](testing/testing.md#桌面设置回归)。
- [E2E 稳定性改造手册](testing/e2e-stability.md)说明场景隔离、状态等待、故障诊断和清理。
- [终端渲染排障指南](terminal/rendering.md)保留跨 Run、Platform 与界面层的测量方法和排障经验。终端会话、工作流和端口规则分别查阅下方 Run 专文。

## 限界上下文文档

业务规则由拥有该状态或生命周期的上下文维护。跨上下文协作由发起方记录流程并列出所用契约，双方职责见[上下文地图](engineering/context-map.md)。

| 上下文            | 专文                                                                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project           | [项目与分支工作区生命周期](contexts/project/workspace-lifecycle.md)                                                                                                                |
| Todo              | [项目待办清单](contexts/todo/project-todos.md)                                                                                                                                     |
| BlockGraph        | [积木图模型](contexts/block-graph/block-graph.md)、[积木动作模型](contexts/block-graph/block-action-model.md)                                                                      |
| CanvasDiagram     | [画布图解](contexts/canvas-diagram/canvas-diagram.md)                                                                                                                              |
| CanvasImage       | [画布图片](contexts/canvas-image/canvas-image.md)                                                                                                                                  |
| CanvasArrangement | [画布视觉整理](contexts/canvas-arrangement/canvas-arrangement.md)                                                                                                                  |
| Run               | [终端会话生命周期](contexts/run/terminal-session.md)、[终端依赖工作流](contexts/run/terminal-workflow.md)、[本地服务端口治理](contexts/run/service-port-management.md)             |
| Agent             | [Agent 与会话生命周期](contexts/agent/agent-session.md)、[原生 MCP](contexts/agent/cleancode-mcp.md)、[原生协作兼容性与验证](contexts/agent/native-collaboration-compatibility.md) |
