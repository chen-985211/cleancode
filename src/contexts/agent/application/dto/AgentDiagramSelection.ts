import type {
  DiagramContent,
  DiagramKind
} from '../../../canvas-diagram/application/CanvasDiagrams'
import type { AgentDiagramInputs } from '../ports/AgentDiagramToolPort'

// The model sees the entire conversation. These cues also support clients that can
// supply a question but have not chosen a view. Only the resulting kind is stored.
interface View {
  guide: string
  name: RegExp
  cue: RegExp
}
const views = {
  waterfall: {
    guide:
      'Concurrent spans, durations or latency breakdown. Set timing.startMs and durationMs relative to one origin and state basis. Never invent measurements.',
    name: /瀑布图|\bwaterfall(s| chart)?\b/,
    cue: /耗时分布|各.{0,10}耗时|延迟分布|耗时明细|并行耗时|(?:各|每个).{0,12}(?:花了多久|用时|花了多长时间)|\b(latency breakdown|overlapping (spans|requests|tasks)|span durations|timing breakdown|how long .{0,24}each .{0,20}take|duration of each)\b/
  },
  timeline: {
    guide:
      'Chronological milestones or incident history. One event per node, timing.startMs if known, optional subtitle for a human date. Keep untimed events in reading order.',
    name: /时间线|时间轴|\btimelines?\b/,
    cue: /故障复盘|按时间(?:顺序|先后|梳理|排列|回顾)|事件先后|事件经过|里程碑|发布历史|\b(milestones?|incident history|release history|chronology|chronological order|chronologically)\b/
  },
  swimlane: {
    guide:
      'Who does what or hands off to whom? Put the actor/team in node.group, order steps by edges.',
    name: /泳道图|\bswim[ -]?lanes?\b/,
    cue: /交接|跨部门|各自负责|分别负责|职责分工|跨角色|\b(hand[ -]?offs?|who does what|across teams|responsibilities by role)\b/
  },
  er: {
    guide:
      'Database schema and table relationships. Supply fields with key PK/FK when known and fromCardinality/toCardinality at their own ends.',
    name: /实体关系图|\be[ -]?r(?:d| diagram)?\b|\bentity[ -]relationship\b/,
    cue: /外键|主键|表结构|表之间|表.{0,20}表.{0,12}(关联|关系)|数据库.{0,8}(模型|关系|结构)|\b(foreign keys?|primary keys?|table relationships?|relationships? between .{1,64}tables?|database schema|tables? (relate|linked|join))\b/
  },
  class: {
    guide:
      'Class attributes (fields), methods and type relationships. Edge relation: inheritance/realization from subtype to base, composition/aggregation from whole to part, association or dependency.',
    name: /类图|\bclass diagrams?\b/,
    cue: /继承|类之间|类结构|类的属性|实现接口|\b(inheritance|subclasses|class hierarch(y|ies)|class relationships|attributes and methods)\b/
  },
  state: {
    guide:
      'Lifecycle or state transitions. Use start/end pseudostates and label transitions with events.',
    name: /状态机图|状态图|状态转换图|\bstate (machine )?diagrams?\b/,
    cue: /生命周期|状态机|从.{1,12}(变成|转为|切换到)|状态.{0,10}(变化|转移|转换|流转|迁移|切换)|\b(life ?cycle|state machine|state transitions?|transition[s]? between states)\b/
  },
  sequence: {
    guide:
      'Call order, request/response, events or callbacks. Nodes are participants. List messages as edges in chronological order, including repeated and self calls.',
    name: /时序图|顺序图|序列图|\bsequence diagrams?\b/,
    cue: /调用(顺序|链|时序|关系)|先调用|时序|后发生(了)?什么|先后顺序|回调|请求.{0,10}响应|\b(call (order|chain|sequence)|callbacks?|what happens (after|when)|who calls|request.response|message order)\b/
  },
  'mind-map': {
    guide:
      'Explore a topic and subtopics. Put the root first, use edges from topic to branches, not parentId.',
    name: /思维导图|脑图|\bmind[ -]?maps?\b/,
    cue: /知识(点|体系|结构)|主题.{0,8}分支|发散|头脑风暴|\b(subtopics?|brainstorm|topic tree|concept map)\b/
  },
  dependency: {
    guide: 'Imports, upstream impact and cycles. Each edge points from consumer to prerequisite.',
    name: /依赖(关系)?图|\bdependency (graph|diagram)\b/,
    cue: /依赖|引用关系|影响范围|\b(depend(s|ing)? on|dependencies|dependency|imports?|blast radius)\b/
  },
  flow: {
    guide:
      'Steps, decisions and outcomes. Use start, process, decision and end shapes, label each branch.',
    name: /流程图|\bflow[ -]?charts?\b|\bflow diagrams?\b/,
    cue: /步骤|分支|流程|条件判断|路径|\b(steps?|branches|branching|decision(s| tree)?|process flow)\b/
  },
  architecture: {
    guide:
      'System overview, components and boundaries. Group by subsystem. Default for a general overview.',
    name: /架构图|\barchitecture diagrams?\b/,
    cue: /架构|模块组成|\barchitecture\b/
  }
} satisfies Record<DiagramKind, View>

const kinds = Object.keys(views) as DiagramKind[]
const names = kinds.map((kind) => ({ kind, pattern: new RegExp(views[kind].name, 'g') }))
// A diagram name can also be the subject, e.g. "show the timeline as a flowchart".
const requestPrefix =
  /(?:用|以|画出?|画成|绘制|绘成|转成|转换为|改成|\b(?:draw|create|make|as|using|use|into))$/
const generalPrefix = /(?:生成|创建|\b(?:show|give|generate))$/
function namedKind(intent: string) {
  const mentions = names
    .flatMap(({ kind, pattern }) =>
      Array.from(intent.matchAll(pattern), ({ index }) => ({
        kind,
        index,
        prefix: intent
          .slice(0, index)
          .replace(/(?:一?[张个幅份]|\b(?:me|us|a|an|the|uml)\b|\s)+$/, '')
      }))
    )
    .sort((a, b) => a.index - b.index)
  return (
    mentions.find((m) => requestPrefix.test(m.prefix))?.kind ??
    mentions.find((m) => generalPrefix.test(m.prefix))?.kind ??
    mentions[0]?.kind
  )
}

export const diagramSelectionGuide = [
  'Honor the requested diagram kind. Otherwise choose the best kind for the main question in context, then structure the data for this view:',
  ...kinds.map((kind) => kind + ' — ' + views[kind].guide)
].join('\n')

export function chooseDiagramContent({
  question,
  edges = [],
  ...content
}: AgentDiagramInputs['create_diagram']): DiagramContent {
  if (content.kind || !question) return { ...content, edges }
  const intent = question.slice(0, 2048).normalize('NFKC').toLowerCase()
  const kind =
    namedKind(intent) ??
    kinds.find((k) => views[k].cue.test(intent)) ??
    (/\bworkflow\b/.test(intent) ? 'flow' : 'architecture')
  return { ...content, kind, edges }
}
