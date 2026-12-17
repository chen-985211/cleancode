import { render, screen, fireEvent } from '@testing-library/react'
import {
  diagramKinds,
  type DiagramContent
} from '../../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import { layoutDiagram } from '../../../../src/contexts/canvas-diagram/application/diagramLayout'
import { DiagramView } from '../../../../src/contexts/canvas-diagram/presentation/DiagramView'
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
