import { act, render, screen, fireEvent } from '@testing-library/react'
import {
  diagramKinds,
  type DiagramContent
} from '../../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import { layoutDiagram } from '../../../../src/contexts/canvas-diagram/application/diagramLayout'
import * as traces from '../../../../src/contexts/canvas-diagram/application/diagramTrace'
import * as notation from '../../../../src/contexts/canvas-diagram/presentation/DiagramNotation'
import { DiagramView } from '../../../../src/contexts/canvas-diagram/presentation/DiagramView'
import { DiagramReviewContext } from '../../../../src/contexts/canvas-diagram/presentation/diagramReviewContext'
import { diagramSamples } from '../../../fixtures/contexts/canvas-diagram/diagramSamples'
const samples = diagramSamples(false)
// Animate UI observes viewport visibility. jsdom has no layout or observer.
beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function draw(content: DiagramContent) {
  const diagram = { ...content, position: { x: 0, y: 0 }, id: 'd', agentId: 'a', revision: 1 }
  return render(
    <DiagramView
      diagram={diagram}
      scene={layoutDiagram(content)}
      navigate={vi.fn()}
      recipients={[]}
      remove={vi.fn()}
      openSource={vi.fn()}
    />
  ).container
}

function openReview(readSource: (path: string) => Promise<string>) {
  const diagram = {
    ...samples.architecture,
    position: { x: 0, y: 0 },
    id: 'd',
    agentId: 'a',
    revision: 2,
    nodes: samples.architecture.nodes.map((node) => ({
      ...node,
      source: { path: 'src/' + node.id + '.ts' }
    }))
  }
  render(
    <DiagramReviewContext value={async () => []}>
      <DiagramView
        diagram={diagram}
        previous={{ ...diagram, revision: 1 }}
        scene={layoutDiagram(diagram)}
        readSource={readSource}
        navigate={vi.fn()}
        recipients={[]}
        remove={vi.fn()}
        openSource={vi.fn()}
      />
    </DiagramReviewContext>
  )
  const button = (name: string) => screen.getByRole('button', { name })
  fireEvent.click(button('图解工具'))
  fireEvent.click(button('核对静态依赖'))
  return button
}

it('distinguishes unreadable files from an empty check and lets the user retry in place', async () => {
  const read = vi.fn().mockRejectedValue(new Error('unavailable'))
  const button = openReview(read)
  expect(await screen.findByText('以下文件未能读取或解析。')).toBeVisible()
  expect(screen.getByText('未核对 4')).toBeVisible()
  expect(screen.queryByText('未识别到文件间导入')).toBeNull()
  read.mockResolvedValue('')
  fireEvent.click(button('重新核对'))
  expect(await screen.findByText('未识别到文件间导入')).toBeVisible()
  expect(screen.queryByText('未核对 4')).toBeNull()
  fireEvent.click(button('关闭结果'))
  expect(button('核对静态依赖')).toHaveFocus()
  expect(screen.queryByRole('region', { name: '静态依赖' })).toBeNull()
})

it('keeps a late import check from replacing a comparison or reopening a dismissed result', async () => {
  let finish!: (source: string) => void
  const read = vi.fn(
    () =>
      new Promise<string>((resolve) => {
        finish = resolve
      })
  )
  const button = openReview(read)
  expect(screen.getByText('正在核对…')).toBeVisible()
  fireEvent.click(button('对比上一版'))
  await act(async () => finish(''))
  expect(screen.getByText('图中没有差异')).toBeVisible()
  fireEvent.click(button('核对静态依赖'))
  fireEvent.keyDown(screen.getByRole('region', { name: '静态依赖' }), { key: 'Escape' })
  await act(async () => finish(''))
  expect(button('核对静态依赖')).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('region', { name: '静态依赖' })).toBeNull()
  expect(read).toHaveBeenCalledTimes(2)
})
it.each([...diagramKinds])(
  'keeps the interactive shapes, relationships and keyboard dismissal in %s',
  (kind) => {
    const content = samples[kind]
    const root = draw(content)
    const shape = root.querySelector<HTMLButtonElement>('.diagram-shape')!
    expect(root.querySelectorAll('.diagram-connection')).toHaveLength(content.edges.length)
    expect(root.querySelectorAll('.diagram-shape')).toHaveLength(content.nodes.length)
    expect(screen.getByRole('region')).toHaveAccessibleDescription(/图 · /)
    fireEvent.click(shape)
    expect(screen.getByText('追问')).toBeVisible()
    fireEvent.keyDown(shape, { key: 'Escape' })
    expect(shape).toHaveFocus()
  }
)
it('makes key roles, types and both endpoints of an ER relation readable', () => {
  draw(samples.er)
  expect(screen.getAllByText('PK')).toHaveLength(3)
  expect(screen.getAllByText('FK')).toHaveLength(2)
  expect(screen.getByText('workspace_id')).toBeVisible()
  expect(screen.getByText('timestamp')).toBeVisible()
  expect(screen.getByRole('img', { name: /Workspace.*1.*Session.*0\.\.\*/ })).toBeInTheDocument()
})
it('distinguishes class signatures, inheritance and interface realization', () => {
  draw(samples.class)
  expect(screen.getByText('-pid')).toBeVisible()
  expect(screen.getByText('+stop(): void')).toBeVisible()
  expect(screen.getByRole('img', { name: /LocalSession.*继承/ })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: /RemoteSession.*实现/ })).toBeInTheDocument()
})
it.each([false, true])(
  'labels each cycle once and describes only its members (self=%s)',
  (self) => {
    const sample = samples.dependency
    draw({
      ...sample,
      edges: self ? [...sample.edges, { from: 'ui', to: 'ui' }] : sample.edges
    })
    expect(screen.getAllByText('循环依赖')).toHaveLength(self ? 2 : 1)
    for (const { id, label } of sample.nodes) {
      const member = id === 'core' || id === 'pty' || (self && id === 'ui')
      const button = screen.getByRole('button', { name: label })
      if (member) expect(button).toHaveAccessibleDescription('循环依赖')
      else expect(button).not.toHaveAccessibleDescription(/循环依赖/)
    }
  }
)
it('traces upstream and downstream through cycles and highlights the shortest directed path without moving cards', () => {
  const root = draw({
    ...samples.architecture,
    nodes: [...samples.architecture.nodes, { id: 'other', label: 'Other', shape: 'database' }]
  })
  const shape = (id: string) => root.querySelector<HTMLButtonElement>('[data-id="' + id + '"]')!
  const open = screen.getByRole('button', { name: '图解工具' })
  fireEvent.click(shape('state'))
  fireEvent.click(screen.getByRole('button', { name: '全部上游' }))
  expect(shape('ui')).toHaveAttribute('data-related', 'true')
  expect(shape('other')).toHaveAttribute('data-related', 'false')
  fireEvent.click(shape('ui'))
  fireEvent.click(screen.getByRole('button', { name: '全部下游' }))
  expect(shape('state')).toHaveAttribute('data-related', 'true')
  fireEvent.click(screen.getByRole('button', { name: '查找路径' }))
  fireEvent.click(shape('pty'))
  expect(root.querySelectorAll('.diagram-connection[data-linked="true"]')).toHaveLength(2)
  expect(screen.getByRole('status')).toHaveTextContent('终端会话')
  expect(shape('state')).toHaveAttribute('data-related', 'false')
  fireEvent.click(open)
  fireEvent.click(screen.getByRole('button', { name: '蓝图' }))
  expect(root.querySelector('.canvas-diagram')).toHaveAttribute('data-preset', 'blueprint')
  fireEvent.click(screen.getByRole('button', { name: '数据库' }))
  expect(shape('ui')).not.toBeVisible()
  expect(shape('other')).toBeVisible()
  fireEvent.keyDown(screen.getByRole('button', { name: '蓝图' }), { key: 'Escape' })
  expect(open).toHaveFocus()
})
it('explains unreachable directed destinations and lets Escape cancel picking', () => {
  const root = draw(samples.flow)
  fireEvent.click(screen.getByText('更新画布'))
  fireEvent.click(screen.getByRole('button', { name: '查找路径' }))
  fireEvent.click(root.querySelector('[data-id="exit"]')!)
  expect(screen.getByText('没有可达的有向路径')).toBeVisible()
})
it('skips drawing and tracing on viewport changes but updates for path selection and playback', () => {
  const renderNode = vi.spyOn(notation, 'DiagramContents')
  const trace = vi.spyOn(traces, 'traceDiagram')
  const diagram = {
    ...samples.sequence,
    position: { x: 0, y: 0 },
    id: 'd',
    agentId: 'a',
    revision: 1
  }
  const scene = layoutDiagram(diagram)
  const area = { x: 0, y: 0, width: 1200, height: 800 }
  const safeArea = () => area
  const view = (x: number, zoom: number) => (
    <DiagramView
      diagram={diagram}
      scene={scene}
      viewport={{ ...area, x, zoom, safeArea }}
      navigate={vi.fn()}
      recipients={[]}
      remove={vi.fn()}
      openSource={vi.fn()}
    />
  )
  const { container, rerender } = render(view(0, 1))
  function move(x: number, zoom: number) {
    expect(renderNode).toHaveBeenCalled()
    renderNode.mockClear()
    trace.mockClear()
    rerender(view(x, zoom))
    expect(renderNode).not.toHaveBeenCalled()
    expect(trace).not.toHaveBeenCalled()
  }
  move(30, 1)
  fireEvent.click(container.querySelector('[data-id="ui"]')!)
  fireEvent.click(screen.getByRole('button', { name: '查找路径' }))
  expect(trace).toHaveBeenCalled()
  move(30, 0.8)
  fireEvent.click(container.querySelector('[data-id="pty"]')!)
  expect(container.querySelectorAll('.diagram-connection[data-linked="true"]')).toHaveLength(2)
  move(40, 0.8)
  fireEvent.click(screen.getByRole('button', { name: '图解工具' }))
  fireEvent.click(screen.getByRole('button', { name: '播放讲解' }))
  move(60, 0.9)
  fireEvent.click(screen.getByRole('button', { name: '下一步' }))
  expect(container.querySelectorAll('.diagram-connection')[1]).toHaveAttribute(
    'data-linked',
    'true'
  )
  move(60, 1)
})
it('walks a finite explanation in message order and can be paused and stepped manually', () => {
  const root = draw(samples.sequence)
  fireEvent.click(screen.getByRole('button', { name: '图解工具' }))
  fireEvent.click(screen.getByRole('button', { name: '播放讲解' }))
  expect(root.querySelector('.diagram-connection')).toHaveAttribute('data-linked', 'true')
  fireEvent.click(screen.getByRole('button', { name: '暂停' }))
  fireEvent.click(screen.getByRole('button', { name: '下一步' }))
  expect(root.querySelectorAll('.diagram-connection')[1]).toHaveAttribute('data-linked', 'true')
  fireEvent.click(screen.getByRole('button', { name: '结束讲解' }))
  expect(root.querySelector('[data-tracing=true]')).toBeNull()
})

it('replays a single unconnected node without replacing its button or changing focus', () => {
  const root = draw({
    ...samples.architecture,
    nodes: [{ id: 'only', label: '终端', shape: 'process' }],
    edges: []
  })
  const node = root.querySelector('.diagram-shape')!
  fireEvent.click(screen.getByRole('button', { name: '图解工具' }))
  fireEvent.click(screen.getByRole('button', { name: '播放讲解' }))
  const stroke = node.querySelector('svg g path')
  expect(stroke).toBeInTheDocument()
  const replay = screen.getByRole('button', { name: '重播' })
  replay.focus()
  fireEvent.click(replay)
  expect(stroke).not.toBeInTheDocument()
  expect(node.querySelector('svg g path')).toBeInTheDocument()
  expect(replay).toHaveFocus()
})
