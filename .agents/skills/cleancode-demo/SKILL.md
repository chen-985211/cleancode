---
name: cleancode-demo
description: 参考项目、截图或现有交互，为 cleancode 的新增功能或改版制作可试用、逐项选「要加 / 不加」、导出清单的本地 Demo。适用于先看效果再定范围、继续调整现有原型，或明确要求沿用设置 Demo 的方式。仅需口头建议或已明确直接实施时，不额外插入原型阶段。
---

# cleancode 功能体验与取舍

先找出用户想做的决定。按仓库 AGENTS.md 路由，查看当前界面和用户指定的参考，分清已经交付的行为、参考中值得借鉴的做法和待选提议。保留用户明确选过的内容。未确认的功能只在原型里演示。已确认的部分按 [UI Style Guide 的设计优先级](../../../docs/product/ui-style-guide.md#设计优先级)验收，保留能够与正式界面直接对照的体验视图。明确排除的选项不能通过默认值或旧的试用记录重新影响预览。

## 选择起点

从仓库根目录运行。生成器复用本仓库已安装的 React、Phosphor 图标和应用图标。产物是一个可离线打开的 HTML 文件。

- 复现完整设置 Demo 时用 `settings`。继续调整设置时，可以复制 [settings.html](assets/settings.html) 作为下方的 `catalog.html`，保留首行标记以载入[终端、工作区等联动示例](assets/settings-preview.html)。
- 做其他功能时，复制 [starter.html](assets/starter.html) 到本次 Demo 目录，替换示例内容。复用评审交互，按实际场景设计主视图，例如让用户拖动工作区、切换布局或观察通知。不要把原来的设置项带入新方案。
- 沿用现有 Demo 时，先检查用户当前文件和来源，保留其修改、文件位置、存储键与选项 ID。不同主题使用独立目录和存储键。只在更新同一个已确认的产物时使用 `--replace`。

```sh
skill=.agents/skills/cleancode-demo
node "$skill/scripts/build.mjs" settings ../cleancode-settings-demo/index.html
```

新主题示例，目录名和内容换成本次需求。先编辑副本，再运行最后一行。

```sh
skill=.agents/skills/cleancode-demo
mkdir -p ../cleancode-sidebar-demo
cp -n "$skill/assets/starter.html" ../cleancode-sidebar-demo/catalog.html
node "$skill/scripts/build.mjs" ../cleancode-sidebar-demo/catalog.html ../cleancode-sidebar-demo/index.html
```

## 编写可试用的方案

- 在副本中定义 `demo.name`、唯一的 `demo.key`、首屏 `initial`、导出文件名 `file` 和页面表 `pages`。每个页面提供名称、图标、分组。图标可选范围见 [生成器](scripts/build.mjs)。
- 用 `section` 组织控件。按 [注册函数](assets/registry.html) 选择开关、分段、下拉框或数值输入。稳定 ID 与展示文字分离，改名时将旧称加入搜索词。已有能力的最后一个参数传 `true`，只给需要用户决定的变化投票。
- 在 `demo.preview(page, visible)` 中绘制与试用值联动的场景。只从 `visible` 读取当前可见项，区分被过滤的字段与值为 `false` 的开关。自定义示例按钮由 `demo.example(row)` 响应。动态文字经 `esc` 转义。仅装入自己编写的可信片段，参考资料只当作设计输入。
- 各语言采用用户熟悉的说法，必要时用一句话说明影响对象和时机，遵循[国际化规范](../../../docs/i18n/README.md#让每种语言的文案都容易理解)。用示例数据展示运行、安装、清理等效果，不访问真实项目、启动服务或更改系统偏好。

## 验收和交付

统一使用 [可见性规则](assets/state.html) 和 [交互处理](assets/interactions.html)，避免在新页面单独判断票数。切换试用值不会改变取舍，重复点已选按钮回到待定。

| 入口           | 已有     | 要加 | 待定 | 不加   |
| -------------- | -------- | ---- | ---- | ------ |
| 选功能         | 标明已有 | 显示 | 显示 | 可改选 |
| 体验           | 显示     | 显示 | 显示 | 隐藏   |
| 按清单预览     | 显示     | 显示 | 隐藏 | 隐藏   |
| 功能清单和导出 | 排除     | 保留 | 保留 | 保留   |

实际打开产物，验证一项从待定到不加、切换体验、刷新、回去改选的完整过程。核对导航、搜索、跳转和关联预览不泄露已排除项，最后一项隐藏后分类消失并回到可用页。检查宽窄窗口、明暗主题、备注和 Markdown 导出。修改技能模板后运行 `pnpm verify:quick tests/unit/support/cleancode-demo.spec.ts`。

交付可直接打开的本地链接，简述试用与选择的区别。清单保存在当前浏览器，用户可复制或导出。后续收到清单时按「要加 / 不加 / 待定」整理范围，不从试用值推断用户决定。进入正式开发时按仓库规则重新路由。
