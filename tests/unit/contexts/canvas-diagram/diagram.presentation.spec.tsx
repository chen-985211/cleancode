import { useState, type ComponentProps } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Diagram } from '../../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import { DiagramView as DiagramContentView } from '../../../../src/contexts/canvas-diagram/presentation/DiagramView'
import { layoutDiagram } from '../../../../src/contexts/canvas-diagram/application/diagramLayout'
function DiagramView(props: Omit<ComponentProps<typeof DiagramContentView>, 'scene' | 'navigate'>) {
  const [parent, setParent] = useState<string>()
  return (
    <DiagramContentView
      {...props}
      scene={layoutDiagram(props.diagram, parent)}
      navigate={setParent}
    />
  )
}
const source = { path: 'src/save.ts', symbol: 'save', line: 5, endLine: 10 }
const diagram: Diagram = {
  id: 'diagram-test',
  title: 'Architecture',
  agentId: 'origin',
  position: { x: 0, y: 0 },
  revision: 2,
  nodes: [
    { id: 'a', label: 'Input' },
    { id: 'b', label: 'Storage', group: 'Data', status: 'implemented', source },
    { id: 'c', label: 'Cache', group: 'Data', status: 'proposed' },
    { id: 'd', parentId: 'b', label: 'Save' }
  ],
  edges: [
    { from: 'a', to: 'b', label: 'write' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'a', status: 'proposed' },
    { from: 'c', to: 'c' }
  ]
}
it('routes loops and grouped branches deterministically, with sequence messages in order', () => {
  const layout = layoutDiagram(diagram)
  expect(layout).toEqual(layoutDiagram(diagram))
  expect(layout.nodes.map((n) => n.item.id)).toEqual(['a', 'b', 'c'])
  expect(new Set(layout.nodes.map((n) => [n.x, n.y].join())).size).toBe(3)
  expect(layout.groups[0]?.label).toBe('Data')
  expect(layout.links).toHaveLength(4)
  for (const link of layout.links) expect(JSON.stringify(link.route)).not.toMatch(/undefined|NaN/)
  const seq = layoutDiagram({ ...diagram, kind: 'sequence' })
  expect(seq.links[3]!.y).toBeGreaterThan(seq.links[2]!.y)
  expect(layoutDiagram(diagram, 'b').nodes.map((n) => n.item.id)).toEqual(['d'])
})
it('keeps fan-out labels closer to their own destination than adjacent branches', () => {
  const children = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: id }))
  for (const n of [3, 4, 5]) {
    const targets = children.slice(0, n)
    const layout = layoutDiagram({
      ...diagram,
      nodes: [{ id: 'root', label: 'Source' }, ...targets],
      edges: targets.map(({ id }) => ({ from: 'root', to: id, label: id }))
    })
    for (const { edge, y } of layout.links) {
      const target = layout.nodes.find((node) => node.item.id === edge.to)!
      expect(y).toBeGreaterThanOrEqual(target.y)
      expect(y).toBeLessThanOrEqual(target.y + target.height)
    }
  }
})
it('gives crossing labels separate rows, keeps long chains at native scale and lays out isolated shapes in rows', () => {
  const nodes = Array.from({ length: 8 }, (_, n) => ({ id: String(n), label: 'Item ' + n }))
  const layout = layoutDiagram({
    ...diagram,
    nodes: nodes.slice(0, 4),
    edges: [
      { from: '0', to: '3', label: 'writes' },
      { from: '1', to: '2', label: 'reads' }
    ]
  })
  expect(Math.abs(layout.links[0]!.y - layout.links[1]!.y)).toBeGreaterThanOrEqual(22)
  const isolated = layoutDiagram({ ...diagram, nodes, edges: [] })
  expect(new Set(isolated.nodes.map((n) => n.x)).size).toBeGreaterThan(1)
  const chain = {
    ...diagram,
    nodes,
    edges: nodes.slice(1).map((node, i) => ({ from: String(i), to: node.id }))
  }
  render(<DiagramView diagram={chain} openSource={vi.fn()} recipients={[]} remove={vi.fn()} />)
  expect(screen.queryByRole('button', { name: '放大图解' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Item 7' }).closest('.nowheel')).toBeNull()
  expect(screen.queryByText(/选择图形查看/)).toBeNull()
  expect(layoutDiagram(chain).width).toBeGreaterThan(1000)
})
it('names the text-only drag handle after the current diagram view and keeps back separate', () => {
  const { container } = render(
    <DiagramView diagram={diagram} openSource={vi.fn()} recipients={[]} remove={vi.fn()} />
  )
  const handle = screen.getByRole('button', { name: '拖动图解「Architecture」' })
  expect(handle).toHaveAttribute('title', '拖动图解「Architecture」')
  expect(handle).toHaveTextContent('Architecture')
  expect(container.querySelector('header > svg')).toBeNull()
  expect(handle.querySelector('svg')).toBeNull()
  fireEvent.click(screen.getByText('Storage'))
  fireEvent.click(screen.getByText(/展开/))
  expect(screen.getByRole('button', { name: '拖动图解「Architecture / Storage」' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '返回上一级' }))
  expect(screen.getByRole('button', { name: '拖动图解「Architecture」' })).toBeVisible()
})
it('keeps the overview and expanded view free of status badges and locate controls', () => {
  const sample: Diagram = {
    ...diagram,
    nodes: diagram.nodes.map((n) => ({ ...n, status: 'implemented' })),
    edges: [{ from: 'a', to: 'b', status: 'implemented' }]
  }
  const { rerender } = render(
    <DiagramView diagram={sample} openSource={vi.fn()} recipients={[]} remove={vi.fn()} />
  )
  expect(screen.queryByText('已实现')).toBeNull()
  expect(screen.queryByRole('button', { name: '定位图解' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Storage' })).toHaveAttribute(
    'title',
    'Storage · 已实现'
  )
  expect(screen.getByRole('img', { name: /Input.*Storage.*已实现/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '直接查看源码' })).toBeNull()
  expect(screen.queryByRole('button', { name: '展开子图' })).toBeNull()
  expect(screen.queryByRole('button', { name: '追问' })).toBeNull()
  fireEvent.click(screen.getByText('Storage'))
  fireEvent.click(screen.getByText(/展开/))
  expect(screen.getByText('Save')).toBeVisible()
  expect(screen.queryByText('已实现')).toBeNull()
  expect(screen.queryByRole('button', { name: '定位图解' })).toBeNull()
  expect(screen.getByRole('button', { name: '删除图解' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '返回上一级' }))
  rerender(<DiagramView diagram={diagram} openSource={vi.fn()} recipients={[]} remove={vi.fn()} />)
  expect(screen.queryByText('已实现')).toBeNull()
  expect(screen.getByRole('button', { name: /Cache.*提议/ })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Input' })).toBeVisible()
})
const alice = { id: 'origin', name: 'Alice', fill: vi.fn(async () => {}) },
  bob = { id: 'peer', name: 'Bob', fill: vi.fn(async () => {}) }
function setup(recipients = [bob, alice]) {
  const openSource = vi.fn(() => true)
  const view = render(
    <DiagramView
      diagram={diagram}
      openSource={openSource}
      recipients={recipients}
      remove={vi.fn()}
    />
  )
  fireEvent.click(screen.getByText('Storage'))
  return { openSource, view }
}
it('opens source references, distinguishes proposals and drills into a local subgraph', () => {
  const { openSource } = setup()
  expect(screen.getAllByText('提议').length).toBeGreaterThan(0)
  const link = screen.getByRole('button', { name: /src\/save.ts:5–10 · save/ })
  expect(link.textContent).toContain('save.ts:5–10')
  expect(link.textContent).not.toContain('src/')
  fireEvent.click(link)
  expect(openSource).toHaveBeenCalledWith(source)
  fireEvent.click(screen.getByText(/展开/))
  expect(screen.getByText('Save')).toBeVisible()
  expect(screen.queryByText('Input')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '返回上一级' }))
  expect(screen.getByText('Input')).toBeVisible()
})
it('restores focus after drill-down and dismisses details on Escape or canvas deselection', async () => {
  const { view } = setup()
  fireEvent.click(screen.getByText(/展开/))
  fireEvent.click(screen.getByRole('button', { name: '返回上一级' }))
  const origin = screen.getByRole('button', { name: /Storage/ })
  await waitFor(() => expect(origin).toHaveFocus())
  expect(origin).toHaveAttribute('aria-pressed', 'true')
  fireEvent.keyDown(screen.getByText('追问'), { key: 'Escape' })
  expect(screen.queryByText('追问')).toBeNull()
  fireEvent.click(origin)
  view.rerender(
    <DiagramView
      diagram={diagram}
      selected={false}
      openSource={vi.fn()}
      recipients={[]}
      remove={vi.fn()}
    />
  )
  expect(screen.queryByText('追问')).toBeNull()
  expect(origin).toHaveAttribute('aria-pressed', 'false')
})
it('returns from agent choice without losing the active shape or its keyboard focus', async () => {
  setup()
  fireEvent.click(screen.getByText('追问'))
  const author = screen.getByRole('button', { name: /Alice/ })
  await waitFor(() => expect(author).toHaveFocus())
  fireEvent.keyDown(author, { key: 'Escape' })
  await waitFor(() => expect(screen.getByText('追问').closest('button')).toHaveFocus())
})
it('moves selection between neighbors using arrow keys and cancels deletion on selecting another node', () => {
  setup()
  const storage = screen.getByRole('button', { name: /Storage/ })
  fireEvent.keyDown(storage, { key: 'ArrowDown' })
  const cache = screen.getByRole('button', { name: /Cache/ })
  expect(cache).toHaveFocus()
  expect(cache).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: '删除图解' }))
  expect(screen.getByRole('alert')).toBeVisible()
  fireEvent.click(storage)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByText('追问')).toBeVisible()
})

it('prefers the creator and lets the user explicitly pick a different recipient', async () => {
  setup()
  fireEvent.click(screen.getByText('追问'))
  expect(screen.getByRole('button', { name: /Alice/ })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: /Bob/ }))
  fireEvent.click(screen.getByText('填入草稿'))
  await waitFor(() => expect(bob.fill).toHaveBeenCalledOnce())
  expect(bob.fill).toHaveBeenCalledWith(
    expect.stringMatching(/diagram-test.*Storage.*src\/save.ts/)
  )
  expect(alice.fill).not.toHaveBeenCalled()
})
it('never silently falls back to a peer when the author is unavailable', () => {
  setup([bob])
  fireEvent.click(screen.getByText('追问'))
  expect(screen.getByRole('button', { name: '填入草稿' })).toBeDisabled()
})
