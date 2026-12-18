import '@xyflow/react/dist/style.css'
import { ReactFlow } from '@xyflow/react'
import { createRef, useState } from 'react'
import { diagramSamples, terminalWorkflow } from '../contexts/canvas-diagram/diagramSamples'
import { createWorkbenchSnapshot } from './appShellFixtures'
import {
  WorkspaceFilesControl,
  type WorkspaceFilesTarget
} from '../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import type { WorkspaceFilesApi } from '../../../src/contexts/project/application/dto/WorkspaceFiles'
import { layoutDiagram } from '../../../src/contexts/canvas-diagram/application/diagramLayout'
import brandCatalog from '../../../src/contexts/canvas-diagram/presentation/diagramBrands.json'
import { createRoot } from 'react-dom/client'
import '../../../src/platform/renderer-bootstrap/renderer.css'
import '../../../src/presentation/app-shell/shell/AppShell.css'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { DiagramReviewContext } from '../../../src/contexts/canvas-diagram/presentation/diagramReviewContext'
import { readStaticImports } from '../../../src/contexts/canvas-diagram/infrastructure/readStaticImports'
import { DiagramNode } from '../../../src/presentation/app-shell/workbench/nodes/diagram/DiagramNode'
import { useDiagramAgent } from '../../../src/presentation/app-shell/workbench/nodes/diagram/diagramRecipients'
import type { Diagram } from '../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import type { CanvasDiagramFlowNode } from '../../../src/presentation/app-shell/types/canvasDiagramFlowNode'
import type { AgentSessionSnapshot } from '../../../src/contexts/agent/application/dto/AgentSessionProtocol'

const theme = new URLSearchParams(location.search).get('theme') ?? 'light'
document.documentElement.dataset.theme = theme
const en = theme === 'dark'
const scope = { projectId: 'p', workspaceId: 'w' }
const source = {
  path: 'src/contexts/canvas-image/infrastructure/FileCanvasImageRepository.ts',
  symbol: 'create',
  line: 126,
  endLine: 134
}
const diagram: Diagram = {
  id: 'diagram-test',
  revision: 1,
  agentId: 'Alice',
  title: en ? 'From clipboard to canvas' : '图片如何从剪贴板进入画布',
  position: { x: 0, y: 0 },
  nodes: [
    {
      id: 'clipboard',
      label: en ? 'Clipboard' : '剪贴板',
      shape: 'client',
      note: en ? 'Read the pasted image.' : '读取粘贴的图片。',
      status: 'implemented'
    },
    {
      id: 'workbench',
      label: en ? 'Canvas image' : '画布图片',
      shape: 'service',
      status: 'implemented'
    },
    {
      id: 'assets',
      label: en ? 'Asset store' : '图片存储',
      shape: 'database',
      group: en ? 'Workspace' : '工作区',
      note: en
        ? 'Write the PNG and its metadata together.'
        : '原图和编辑信息写入临时目录后，一起移至目标位置。',
      source,
      status: 'implemented'
    },
    {
      id: 'cache',
      label: en ? 'Thumbnail cache' : '缩略图缓存',
      shape: 'document',
      group: en ? 'Workspace' : '工作区',
      status: 'proposed'
    },
    {
      id: 'png',
      label: en ? 'Write PNG' : '写入 PNG',
      parentId: 'assets',
      shape: 'document',
      status: 'implemented'
    },
    {
      id: 'metadata',
      label: en ? 'Write metadata' : '写入元数据',
      parentId: 'assets',
      shape: 'document',
      status: 'implemented'
    },
    {
      id: 'move',
      label: en ? 'Move directory' : '移动目录',
      parentId: 'assets',
      shape: 'process',
      status: 'implemented'
    }
  ],
  edges: [
    { from: 'clipboard', to: 'workbench', label: en ? 'Paste' : '粘贴' },
    { from: 'workbench', to: 'assets', label: en ? 'Save' : '保存' },
    {
      from: 'assets',
      to: 'cache',
      label: en
        ? 'Persist the generated thumbnail in the cache'
        : '写入持久化缩略图缓存并清理过期条目',
      status: 'proposed'
    },
    { from: 'png', to: 'metadata' },
    { from: 'metadata', to: 'move' }
  ]
}
const sequence: Diagram = {
  ...diagram,
  kind: 'sequence',
  nodes: diagram.nodes.slice(0, 3).map(({ id, label, shape }) => ({ id, label, shape })),
  edges: [
    ...diagram.edges.slice(0, 2),
    { from: 'assets', to: 'assets', label: '写入原图' },
    { from: 'assets', to: 'workbench', label: '返回图片 ID' },
    { from: 'workbench', to: 'workbench', label: '渲染图片' }
  ]
}
const dense: Diagram = {
  ...diagram,
  title: en ? 'Native MCP architecture' : 'CleanCode 原生 MCP 实现架构',
  nodes: [
    {
      id: 'session',
      shape: 'start',
      label: en ? 'Agent session' : 'Agent 会话服务',
      group: en ? 'Session & client' : '会话与客户端',
      status: 'implemented',
      source: {
        path: 'src/contexts/agent/application/use-cases/AgentSessionService.ts',
        line: 652,
        endLine: 668,
        symbol: 'registerMcpEndpoint'
      },
      note: en
        ? 'Register the endpoint and bind the tool handler before starting the CLI. Release it when the session ends.'
        : 'AgentSessionService 先注册端点并绑定工具执行回调，再启动 CLI。会话结束时释放端点。'
    },
    {
      id: 'cli',
      shape: 'client',
      label: 'Provider CLI',
      group: en ? 'Session & client' : '会话与客户端',
      status: 'implemented'
    },
    {
      id: 'http',
      shape: 'service',
      label: en ? 'Local HTTP auth' : '本机 HTTP 鉴权',
      group: en ? 'Infrastructure' : 'Agent 基础设施',
      status: 'implemented'
    },
    {
      id: 'rpc',
      shape: 'process',
      label: en ? 'JSON-RPC bridge' : 'JSON-RPC 工具桥',
      group: en ? 'Infrastructure' : 'Agent 基础设施',
      status: 'implemented'
    },
    {
      id: 'dispatch',
      shape: 'queue',
      label: en ? 'Dispatch & review' : '调用调度与审批',
      group: en ? 'Application' : 'Agent 应用层',
      status: 'implemented'
    },
    {
      id: 'execute',
      shape: 'service',
      label: en ? 'Execution & audit' : '工具执行与审计',
      group: en ? 'Application' : 'Agent 应用层',
      status: 'implemented'
    },
    {
      id: 'canvas',
      shape: 'process',
      label: en ? 'Canvas & diagrams' : '画布 · 终端与图解',
      status: 'implemented'
    },
    {
      id: 'todo',
      shape: 'document',
      label: en ? 'Project tasks' : 'TODO · 项目清单',
      status: 'implemented'
    },
    {
      id: 'peer',
      shape: 'client',
      label: en ? 'Agent collaboration' : 'Agent 协作',
      status: 'implemented'
    },
    { id: 'endpoint', parentId: 'session', label: en ? 'Create endpoint' : '注册端点' },
    { id: 'launch', parentId: 'session', label: en ? 'Start CLI' : '启动 CLI' }
  ],
  edges: [
    { from: 'session', to: 'cli', label: en ? 'Configure' : '注入配置并启动' },
    { from: 'session', to: 'http', label: en ? 'Register' : '注册端点' },
    { from: 'cli', to: 'http', label: en ? 'Request' : '携令牌请求' },
    { from: 'http', to: 'rpc', label: 'tools/call' },
    { from: 'rpc', to: 'dispatch', label: en ? 'Submit' : '提交命令' },
    { from: 'dispatch', to: 'execute', label: en ? 'Dispatch' : '调度执行' },
    { from: 'execute', to: 'canvas', label: en ? 'Canvas' : '画布端口' },
    { from: 'execute', to: 'todo', label: en ? 'Tasks' : '待办端口' },
    { from: 'execute', to: 'peer', label: en ? 'Internal' : '内部调用' },
    { from: 'endpoint', to: 'launch' }
  ]
}
const query = new URLSearchParams(location.search)
interface ReviewSample {
  diagram: Pick<Diagram, 'nodes' | 'edges' | 'title' | 'kind'>
  sources: Record<string, string>
}
const reviewSample = query.has('imports')
  ? (window as Window & { reviewSample?: ReviewSample }).reviewSample
  : undefined
const files = createRef<WorkspaceFilesTarget>()
const project = createWorkbenchSnapshot('/work/fixture', 'fixture').project
const extra = query.has('large') ? 2048 : 0
// The same five-line implementation is exercised in both editor rendering modes.
const example =
  '\n'.repeat(extra + 10) +
  'export function createLaunchPlan() {' +
  '\n'.repeat(37) +
  `  const config = getConfig()
  const plan = {
    executable,
    args,
    cleancodeMcp: {
      bearerToken: session.bearerToken,
      tools: config.tools,
      serverUrl: session.url
    }
  }

  return start(plan)
}

export function stopSession(id: string) {
  return sessions.delete(id)
}` +
  '\n'.repeat(36)
const fileApi: WorkspaceFilesApi = {
  list: async () => [{ kind: 'file', path: 'AgentProviderLaunchPlanFactory.ts' }],
  search: async () => ({ paths: [], truncated: false }),
  read: async () => ({ kind: 'text', text: example, revision: 'fixture' }),
  watch: async () => () => {},
  save: async () => {
    throw new Error('Unexpected save')
  }
}
const readerDiagram: Diagram = {
  ...dense,
  nodes: dense.nodes.slice(0, 4).map((n) => {
    if (n.id === 'cli')
      return {
        ...n,
        note: en
          ? 'Pass the local endpoint and enabled tools to the CLI.'
          : '把本机服务地址和当前会话可用的工具传给 CLI。',
        source: {
          path: 'AgentProviderLaunchPlanFactory.ts',
          line: extra + 11,
          endLine: extra + 60,
          symbol: 'createLaunchPlan',
          focus: { line: extra + 52, endLine: extra + 56 }
        }
      }
    return n
  }),
  edges: dense.edges.slice(0, 4)
}
const compact: Diagram = {
  ...diagram,
  title: '保存选中对象的工作区状态与关联代码并更新本地元数据（FileCanvasImageRepository）',
  nodes: [
    {
      ...diagram.nodes[2]!,
      label: '工作区中原始图片的持久化与元数据存储',
      note: '将原图和编辑信息一起写入工作区，在临时目录完成校验后更新引用。'.repeat(8)
    },
    { id: 'child', label: '写入工作区', parentId: 'assets' }
  ],
  edges: []
}
const brands: Diagram = {
  ...diagram,
  title: '智能助手 · 请求链路',
  nodes: [
    { id: 'web', label: 'React 客户端', shape: 'client', group: '接入层' },
    { id: 'auth', label: '身份认证', shape: 'service', group: '接入层' },
    { id: 'api', label: 'Node.js API', shape: 'service', group: '应用层' },
    { id: 'redis', label: 'Redis 缓存', shape: 'database', group: '应用层' },
    { id: 'primary', label: 'OpenAI API', group: '模型服务' },
    { id: 'secondary', label: 'Claude', group: '模型服务' }
  ],
  edges: [
    { from: 'web', to: 'auth', label: '登录' },
    { from: 'web', to: 'api', label: '发送消息' },
    { from: 'api', to: 'redis', label: '读取上下文' },
    { from: 'api', to: 'primary', label: '主模型' },
    { from: 'api', to: 'secondary', label: '备用模型' }
  ]
}
function sampleDiagram(): Diagram {
  if (reviewSample) return { ...diagram, ...reviewSample.diagram }
  if (query.has('workflow')) return { ...diagram, ...terminalWorkflow }
  const kind = query.get('kind')
  const example = Object.values(diagramSamples(en)).find((content) => content.kind === kind)
  if ((kind === 'timeline' || kind === 'waterfall') && query.has('nestedSpans'))
    return {
      ...diagram,
      ...diagramSamples(en).waterfall,
      kind,
      edges: [
        { from: 'request', to: 'reply', label: en ? 'Full response' : '完整响应' },
        { from: 'cache', to: 'sql', label: en ? 'Cache miss' : '未命中缓存' }
      ]
    }
  if (example && query.has('review'))
    return {
      ...diagram,
      ...example,
      revision: 2,
      nodes: example.nodes.map((n) => ({ ...n, source: { path: 'src/' + n.id + '.ts' } }))
    }
  if (example && query.has('longNames'))
    return {
      ...diagram,
      ...example,
      nodes: example.nodes.map((node) => ({
        ...node,
        label: node.label + ' · WorkspaceSessionCoordinator',
        status: 'proposed'
      }))
    }
  if (example && query.has('proposal'))
    return {
      ...diagram,
      ...example,
      nodes: example.nodes.map((node) =>
        node.shape === 'start' || node.shape === 'end' ? { ...node, status: 'proposed' } : node
      )
    }
  if (example) return { ...diagram, ...example }
  if (query.has('source')) return readerDiagram
  const catalog = query.get('catalog')
  if (catalog === 'svgl' || catalog === 'lobe') {
    const nodes = Object.entries(brandCatalog[catalog]).map(([id, names]) => ({
      id,
      label: names[0]
    }))
    return { ...diagram, nodes, edges: [] }
  }
  if (query.has('brands')) return brands
  if (query.has('compact')) return compact
  if (query.has('dense')) return dense
  if (query.has('sequence')) return sequence
  return diagram
}
const sample = sampleDiagram()
const nodeTypes = { diagram: DiagramNode }
function createNode(
  parentId: string | undefined,
  navigate: (id?: string) => void,
  selected: boolean
): CanvasDiagramFlowNode {
  const scene = layoutDiagram(sample, parentId)
  return {
    ...scene.size,
    style: { pointerEvents: 'none' },
    id: diagram.id,
    type: 'diagram',
    position: diagram.position,
    selected,
    selectable: false,
    draggable: false,
    data: {
      diagram: sample,
      previous: query.has('review')
        ? {
            ...sample,
            revision: 1,
            nodes: sample.nodes.map((n) => (n.id === 'run' ? { ...n, label: '原调度器' } : n))
          }
        : undefined,
      readSource: async (path) => {
        if (!reviewSample) return path === 'src/ui.ts' ? "import {run} from './run'" : ''
        const source = reviewSample.sources[path]
        if (source === undefined) throw new Error('Missing fixture source')
        return source
      },
      scene,
      navigate,
      identity: { ...scope, objectId: diagram.id, objectKind: 'diagram' },
      move: async () => {},
      remove: async () => {},
      openSource: (source) => {
        files.current?.open(source)
        return true
      },
      revealAgent: (id) => {
        document.body.dataset.drafted = id
      }
    }
  }
}
function useSession(agentId: string) {
  const session = {
    ...scope,
    agentId,
    sessionId: agentId,
    runtime: {
      terminal: { status: 'running' },
      launch: { status: 'running', launchId: 'test', generation: 1 }
    }
  } as AgentSessionSnapshot
  useDiagramAgent('p', agentId, session, { current: async () => {} })
}
// eslint-disable-next-line react-refresh/only-export-components
function Fixture() {
  useSession('Bob')
  useSession('Alice')
  const [parent, setParent] = useState<string>()
  const [selected, select] = useState(true)
  const node = createNode(parent, setParent, selected)
  const diagramSize = node.data.scene.size
  const zoom = Math.min(
    en ? 0.82 : 1,
    (innerWidth - 44) / diagramSize.width,
    (innerHeight - 100) / diagramSize.height
  )
  const x = (innerWidth - diagramSize.width * zoom) / 2,
    y = (innerHeight - diagramSize.height * zoom) / 2
  return (
    <div
      className={query.has('source') ? 'app-shell' : undefined}
      style={{ position: 'fixed', inset: 0, background: 'var(--cc-canvas)' }}
    >
      <div className="canvas-surface" style={{ width: '100%', height: '100%' }}>
        <ReactFlow
          nodes={[node]}
          onPaneClick={() => select(false)}
          onNodeClick={() => select(true)}
          nodeTypes={nodeTypes}
          defaultViewport={{ x, y, zoom }}
          zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: true }}
        />
        {query.has('source') && (
          <div style={{ position: 'absolute', bottom: 12, left: 16 }}>
            <WorkspaceFilesControl
              ref={files}
              api={fileApi}
              project={project}
              workspace={project.workspaces[0]!}
            />
          </div>
        )}
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <I18nProvider initialLocale={en ? 'en' : 'zh-CN'}>
    <DiagramReviewContext.Provider value={readStaticImports}>
      <Fixture />
    </DiagramReviewContext.Provider>
  </I18nProvider>
)
