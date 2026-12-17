import type {
  DiagramContent,
  DiagramKind
} from '../../../../src/contexts/canvas-diagram/application/CanvasDiagrams'

export function diagramSamples(en: boolean): Record<DiagramKind, DiagramContent> {
  const t = (zh: string, english: string) => (en ? english : zh)
  const step = (id: string, label: string, group?: string) => ({ id, label, group })
  const link = (from: string, to: string, label?: string) => ({ from, to, label })
  const web = t('工作台', 'Workbench')
  const run = t('调度器', 'Scheduler')
  const terminal = t('终端会话', 'Terminal')
  const exit = t('退出码', 'Exit code')
  const session = t('会话', 'Session')
  return {
    architecture: {
      kind: 'architecture',
      title: t('终端运行架构', 'Terminal architecture'),
      nodes: [
        { ...step('ui', web, t('界面', 'UI')), shape: 'client', subtitle: 'React', tag: 'UI' },
        { ...step('run', run, 'Run'), shape: 'service', subtitle: 'Workflow', tag: 'IPC' },
        { ...step('state', 'WorkflowRun', 'Run'), shape: 'document' },
        {
          ...step('pty', terminal, t('本地执行', 'Local execution')),
          shape: 'process',
          subtitle: 'Terminal',
          tag: 'PTY'
        }
      ],
      edges: [
        { ...link('ui', 'run', t('启动', 'Start')), variant: 'primary' },
        link('run', 'state', t('更新状态', 'Update state')),
        { ...link('run', 'pty', t('执行', 'Execute')), variant: 'primary' },
        link('pty', 'run', exit),
        link('pty', 'ui', t('原始输出', 'Raw output'))
      ]
    },
    flow: {
      kind: 'flow',
      title: t('任务完成后如何处理', 'Handling a completed task'),
      nodes: [
        { id: 'exit', label: t('进程退出', 'Process exits'), shape: 'start' },
        { id: 'ok', label: t('执行成功？', 'Success?'), shape: 'decision' },
        step('next', t('放行下游', 'Release successors')),
        step('block', t('阻塞后代', 'Block descendants')),
        { id: 'end', label: t('更新画布', 'Update canvas'), shape: 'end' }
      ],
      edges: [
        link('exit', 'ok'),
        link('ok', 'next', t('是', 'Yes')),
        link('ok', 'block', t('否', 'No')),
        link('next', 'end'),
        link('block', 'end')
      ]
    },
    sequence: {
      kind: 'sequence',
      title: t('一次命令的调用顺序', 'Executing a command'),
      nodes: [step('ui', web), step('run', run), step('pty', terminal)],
      edges: [
        link('ui', 'run', t('启动流程', 'Start workflow')),
        link('run', 'run', t('选择节点', 'Select nodes')),
        link('run', 'pty', t('启动命令', 'Run command')),
        link('pty', 'ui', t('终端输出', 'Terminal output')),
        link('pty', 'run', exit),
        link('run', 'ui', t('广播快照', 'Publish snapshot'))
      ]
    },
    'mind-map': {
      kind: 'mind-map',
      title: t('工作流知识地图', 'Workflow concepts'),
      nodes: [
        step('root', t('终端工作流', 'Workflow')),
        step('model', t('定义', 'Definition')),
        step('run', t('运行', 'Runtime')),
        step('status', t('反馈', 'Feedback')),
        step('deps', t('依赖', 'Dependencies')),
        step('sessions', terminal),
        step('plan', t('计划', 'Plan')),
        step('output', t('输出', 'Output')),
        step('service', t('服务就绪', 'Readiness'))
      ],
      edges: [
        link('root', 'model'),
        link('root', 'run'),
        link('root', 'status'),
        link('model', 'deps'),
        link('run', 'sessions'),
        link('model', 'plan'),
        link('status', 'output'),
        link('run', 'service')
      ]
    },
    state: {
      kind: 'state',
      title: t('会话生命周期', 'Session lifecycle'),
      nodes: [
        { id: 'start', label: t('初态', 'Initial'), shape: 'start' },
        step('idle', t('等待', 'Waiting')),
        step('run', t('运行中', 'Running')),
        step('stop', t('已停止', 'Stopped')),
        { id: 'end', label: t('终态', 'Final'), shape: 'end' }
      ],
      edges: [
        link('start', 'idle'),
        link('idle', 'run', t('启动', 'Start')),
        link('run', 'run', t('收到输出', 'Output')),
        link('run', 'stop', t('退出', 'Exit')),
        link('stop', 'idle', t('重试', 'Retry')),
        link('stop', 'end', t('清理', 'Release'))
      ]
    },
    er: {
      kind: 'er',
      title: t('工作区及会话数据模型', 'Workspaces and sessions'),
      nodes: [
        {
          id: 'ws',
          label: 'Workspace',
          fields: [
            { name: 'id', type: 'uuid', key: 'PK' },
            { name: 'name', type: 'text' }
          ]
        },
        {
          id: 'session',
          label: 'Session',
          fields: [
            { name: 'id', type: 'uuid', key: 'PK' },
            { name: 'workspace_id', type: 'uuid', key: 'FK' },
            { name: 'started_at', type: 'timestamp' }
          ]
        },
        {
          id: 'event',
          label: 'Event',
          fields: [
            { name: 'id', type: 'uuid', key: 'PK' },
            { name: 'session_id', type: 'uuid', key: 'FK' },
            { name: 'payload', type: 'text' }
          ]
        }
      ],
      edges: [
        {
          ...link('ws', 'session', t('包含', 'Contains')),
          fromCardinality: '1',
          toCardinality: '0..*'
        },
        {
          ...link('session', 'event', t('产生', 'Emits')),
          fromCardinality: '1',
          toCardinality: '1..*'
        }
      ]
    },
    class: {
      kind: 'class',
      title: t('会话类型与实现', 'Session types'),
      nodes: [
        {
          id: 'base',
          label: 'Session',
          fields: [{ name: '+id', type: 'string' }],
          methods: ['+start(): void', '+stop(): void']
        },
        {
          id: 'local',
          label: 'LocalSession',
          fields: [{ name: '-pid', type: 'number' }],
          methods: ['+start(): void']
        },
        {
          id: 'remote',
          label: 'RemoteSession',
          fields: [{ name: '-host', type: 'string' }],
          methods: ['+start(): void']
        }
      ],
      edges: [
        { ...link('local', 'base'), relation: 'inheritance' },
        { ...link('remote', 'base'), relation: 'realization' }
      ]
    },
    swimlane: {
      kind: 'swimlane',
      title: t('跨角色交接', 'Role handoffs'),
      nodes: [
        step('ask', t('提交请求', 'Submit request'), web),
        step('schedule', t('检查依赖', 'Check dependencies'), run),
        step('exec', t('运行命令', 'Run command'), session),
        step('done', t('处理退出', 'Handle exit'), run),
        step('show', t('显示结果', 'Show result'), web)
      ],
      edges: [
        link('ask', 'schedule'),
        link('schedule', 'exec'),
        link('exec', 'done', exit),
        link('done', 'show')
      ]
    },
    timeline: {
      title: t('发布事件时间线', 'Release timeline'),
      kind: 'timeline',
      edges: [],
      nodes: [
        {
          id: 'merge',
          label: t('合并改动', 'Merge changes'),
          timing: { basis: 'illustrative', startMs: 0 }
        },
        {
          id: 'check',
          label: t('通过检查', 'Checks passed'),
          timing: { basis: 'illustrative', startMs: 8600 }
        },
        {
          id: 'release',
          label: t('发布完成', 'Released'),
          timing: { basis: 'illustrative', startMs: 12500 }
        }
      ]
    },
    waterfall: {
      title: t('一次请求的耗时分布', 'Request durations'),
      kind: 'waterfall',
      edges: [],
      nodes: [
        {
          id: 'request',
          label: t('接收请求', 'Request'),
          timing: { basis: 'illustrative', startMs: 0, durationMs: 140 }
        },
        {
          id: 'cache',
          label: t('读取缓存', 'Cache read'),
          timing: { basis: 'illustrative', startMs: 18, durationMs: 26 }
        },
        {
          id: 'sql',
          label: t('查询数据库', 'Query database'),
          timing: { basis: 'illustrative', startMs: 46, durationMs: 78 }
        },
        {
          id: 'reply',
          label: t('返回结果', 'Response'),
          timing: { basis: 'illustrative', startMs: 127, durationMs: 13 }
        }
      ]
    },
    dependency: {
      kind: 'dependency',
      title: t('模块依赖与循环', 'Module dependencies and cycles'),
      nodes: [
        step('app', 'workbench'),
        step('core', 'scheduler'),
        step('ui', 'renderer'),
        step('pty', 'terminal'),
        step('types', 'contracts')
      ],
      edges: [
        link('app', 'core'),
        link('app', 'ui'),
        link('core', 'pty'),
        link('pty', 'core'),
        link('ui', 'types'),
        link('pty', 'types')
      ]
    }
  }
}

export const terminalWorkflow: DiagramContent = {
  kind: 'architecture',
  title: '终端工作流架构与数据流',
  nodes: [
    {
      id: 'action',
      label: '画布操作',
      group: '界面',
      shape: 'client',
      tag: 'UI',
      subtitle: '工作区'
    },
    { id: 'canvas', label: '画布状态与终端输出', group: '界面', shape: 'client' },
    { id: 'ipc', label: 'Electron IPC', group: '平台', shape: 'service' },
    {
      id: 'graph',
      label: 'BlockGraph',
      group: '工作流定义',
      shape: 'database',
      subtitle: '依赖图'
    },
    { id: 'plan', label: '不可变执行计划', group: '工作流定义', shape: 'document' },
    { id: 'scheduler', label: '工作流调度器', group: 'Run', shape: 'service' },
    { id: 'state', label: 'WorkflowRun', group: 'Run', shape: 'document', subtitle: '状态机' },
    {
      id: 'pty',
      label: '终端会话与 PTY',
      group: '本地执行',
      shape: 'process',
      tag: 'PTY',
      subtitle: '终端进程'
    }
  ],
  edges: [
    { from: 'action', to: 'ipc', label: '提交操作', variant: 'primary' },
    { from: 'ipc', to: 'graph', label: '保存配置和连线', variant: 'primary' },
    { from: 'graph', to: 'plan', label: '裁剪并排序', variant: 'primary' },
    { from: 'plan', to: 'scheduler', label: '提供节点与依赖', variant: 'primary' },
    { from: 'scheduler', to: 'pty', label: '并行启动命令', variant: 'primary' },
    { from: 'ipc', to: 'scheduler', label: '启动或停止' },
    { from: 'scheduler', to: 'state', label: '更新节点状态' },
    { from: 'state', to: 'scheduler', label: '返回可运行节点', variant: 'return' },
    { from: 'pty', to: 'scheduler', label: '输出与退出码', variant: 'return' },
    { from: 'state', to: 'canvas', label: '广播运行快照', variant: 'async' },
    { from: 'pty', to: 'canvas', label: '推送原始输出', variant: 'return' }
  ]
}
