import {
  diagramKinds,
  type DiagramContent
} from '../../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import * as layout from '../../../../src/contexts/canvas-diagram/application/diagramLayout'
import { layoutDiagram } from '../../../../src/contexts/canvas-diagram/application/diagramLayout'
import {
  diagramSamples,
  terminalWorkflow
} from '../../../fixtures/contexts/canvas-diagram/diagramSamples'
const samples = diagramSamples(false)
function placements(content: DiagramContent) {
  const { nodes } = layoutDiagram(content)
  return Object.fromEntries(nodes.map((n) => [n.item.id, n]))
}
function checkDrawing(content: DiagramContent) {
  const layout = layoutDiagram(content)
  expect(layout).toEqual(layoutDiagram(content))
  expect(layout.nodes.map((n) => n.item.id).sort()).toEqual(content.nodes.map((n) => n.id).sort())
  expect(layout.links.map((l) => l.edge)).toEqual(content.edges)
  for (const [i, a] of layout.nodes.entries()) {
    expect(
      a.x >= 0 && a.y >= 0 && a.x + a.width <= layout.width && a.y + a.height <= layout.height
    ).toBe(true)
    for (const b of layout.nodes.slice(i + 1))
      expect(
        a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y
      ).toBe(true)
  }
  for (const link of layout.links) {
    expect(link.route.length).toBeGreaterThan(1)
    for (const point of link.route)
      for (let i = 0; i < point.length; i += 2) {
        const x = point[i]!,
          y = point[i + 1]! + (layout.offset ?? 0)
        expect(x >= 0 && x <= layout.width && y >= 0 && y <= layout.height).toBe(true)
      }
  }
}
it.each([...diagramKinds])(
  'preserves all %s shapes and relationships in bounds, including cyclic and disconnected input',
  (kind) => {
    checkDrawing(samples[kind])
    checkDrawing({
      kind,
      title: 'Mixed',
      nodes: ['root', 'b', 'c', 'd', 'isolated'].map((id) => ({ id, label: id })),
      edges: [
        { from: 'root', to: 'b' },
        { from: 'b', to: 'root' },
        { from: 'b', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'd' },
        { from: 'c', to: 'd' }
      ]
    })
  }
)
it('draws process decisions down the page with alternatives on the same row', () => {
  const { exit, ok, next, block, end } = placements(samples.flow)
  expect(ok!.y).toBeGreaterThan(exit!.y)
  expect(next!.y).toBe(block!.y)
  expect(next!.x).toBeLessThan(block!.x)
  expect(end!.y).toBeGreaterThan(block!.y)
})
it.each([false, true])('keeps short fork labels off the vertical arrows (en=%s)', (en) => {
  const scene = layoutDiagram(diagramSamples(en).flow)
  for (const { edge, x } of scene.links.filter((link) => link.edge.from === 'ok')) {
    const centers = [edge.from, edge.to].map((id) => {
      const node = scene.nodes.find((n) => n.item.id === id)!
      return node.x + node.width / 2
    })
    expect(x).toBeGreaterThan(Math.min(...centers))
    expect(x).toBeLessThan(Math.max(...centers))
  }
})
it.each(['mind-map', 'state', 'swimlane', 'dependency'] as const)(
  'leaves more room for long %s names without stretching short ones',
  (kind) => {
    const content = samples[kind]
    const verbose = {
      ...content,
      nodes: content.nodes.map((item) => ({ ...item, label: 'WorkspaceSessionCoordinator' }))
    }
    expect(layoutDiagram(content).width).toBeLessThan(layoutDiagram(verbose).width)
    checkDrawing(verbose)
  }
)
it('places the main topic between its branches and keeps their children on the same side', () => {
  const { root, model, run, deps, sessions } = placements(samples['mind-map'])
  expect((model!.x - root!.x) * (run!.x - root!.x)).toBeLessThan(0)
  expect((model!.x - root!.x) * (deps!.x - model!.x)).toBeGreaterThan(0)
  expect((run!.x - root!.x) * (sessions!.x - run!.x)).toBeGreaterThan(0)
})
it('uses a compact initial state, separate event loops and a final state', () => {
  const { start, idle, end } = placements(samples.state)
  expect(start!.width).toBeLessThan(idle!.width)
  expect(start!.width).toBe(end!.width)
  expect(end!.x).toBeGreaterThan(idle!.x)
})
it('sizes entities to their fields and places base classes above derived classes', () => {
  const { ws, session } = placements(samples.er)
  expect(session!.height).toBeGreaterThan(ws!.height)
  const { base, local, remote } = placements(samples.class)
  expect(base!.y).toBeLessThan(local!.y)
  expect(local!.y).toBe(remote!.y)
})
it('places handoffs in actor lanes in chronological order', () => {
  const { ask, schedule, exec, done, show } = placements(samples.swimlane)
  expect(ask!.y).toBe(show!.y)
  expect(schedule!.y).toBe(done!.y)
  expect(new Set([ask!.y, schedule!.y, exec!.y]).size).toBe(3)
  expect([ask, schedule, exec, done, show].every((n, i, all) => !i || n!.x > all[i - 1]!.x)).toBe(
    true
  )
})
it('keeps mutually dependent modules in one tier, with shared dependencies below them', () => {
  const { app, core, pty, types } = placements(samples.dependency)
  expect(app!.y).toBeLessThan(core!.y)
  expect(core!.y).toBe(pty!.y)
  expect(types!.y).toBeGreaterThan(pty!.y)
})
it('keeps aligned modules connected vertically when other dependencies join them', () => {
  const { links } = layoutDiagram(samples.dependency)
  const merged = links.filter((l) => l.edge.to === 'types')
  expect(new Set(merged.map((l) => l.route.at(-1)![0])).size).toBe(2)
  const straight = merged.find((l) => l.edge.from === 'pty')!
  expect(straight.route.every((p) => p[0] === straight.route[0]![0])).toBe(true)
})
it('keeps a direct return between neighboring components local instead of using the skyline', () => {
  const scene = layoutDiagram(samples.architecture)
  const back = scene.links.find(({ edge }) => edge.from === 'pty' && edge.to === 'run')!
  expect(back.y).toBeGreaterThanOrEqual(scene.nodes.find((n) => n.item.id === 'run')!.y)
})
it('separates an overhead return from an outgoing call on the same component', () => {
  const scene = layoutDiagram(samples.architecture)
  const call = scene.links.find(({ edge }) => edge.from === 'ui')!
  const result = scene.links.find(({ edge }) => edge.to === 'ui')!
  const [x, y] = call.route[0]!
  const end = result.route.at(-1)!
  expect(Math.hypot(end.at(-2)! - x, end.at(-1)! - y)).toBeGreaterThan(12)
})
it('keeps self transitions outside the incoming path and separates opposing state arrows', () => {
  const scene = layoutDiagram(samples.state)
  const running = scene.nodes.find((n) => n.item.id === 'run')!
  const loop = scene.links.find((l) => l.edge.from === 'run' && l.edge.to === 'run')!
  expect(loop.y).toBeLessThan(running.y)
  const retry = scene.links.find((l) => l.edge.from === 'stop' && l.edge.to === 'idle')!
  expect(retry.route[0]![1]).toBeGreaterThanOrEqual(running.y + running.height)
  const pair = layoutDiagram({
    kind: 'state',
    title: 'Switch',
    nodes: [
      { id: 'a', label: 'On' },
      { id: 'b', label: 'Off' }
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a' }
    ]
  })
  expect(pair.links[0]!.route[0]![1]).not.toEqual(pair.links[1]!.route[0]![1])
})
it('attaches mind map twigs to the visible baseline of leaf labels', () => {
  const scene = layoutDiagram(samples['mind-map'])
  for (const id of ['sessions', 'plan']) {
    const leaf = scene.nodes.find((n) => n.item.id === id)!
    const twig = scene.links.find((l) => l.edge.to === id)!
    expect(Math.abs(twig.route.at(-1)!.at(-1)! - leaf.y - leaf.height)).toBeLessThanOrEqual(2)
  }
})
it('keeps direct calls and returns within their own subsystem when stacked', () => {
  const scene = layoutDiagram({
    ...samples.architecture,
    edges: [...samples.architecture.edges, { from: 'state', to: 'run', label: 'Ready' }]
  })
  const group = scene.groups.find((g) => g.label === 'Run')!
  const back = scene.links.at(-1)!
  expect(back.y).toBeGreaterThan(group.y)
  expect(back.y).toBeLessThan(group.y + group.height)
})

it('lays out the one side of a table relationship before the collection in either direction', () => {
  const er = samples.er
  const inverse = {
    ...er,
    edges: er.edges.map(({ from, to, fromCardinality, toCardinality }) => ({
      from: to,
      to: from,
      fromCardinality: toCardinality,
      toCardinality: fromCardinality
    }))
  }
  const { ws, session, event } = placements(inverse)
  expect(ws!.x).toBeLessThan(session!.x)
  expect(session!.x).toBeLessThan(event!.x)
  expect(layoutDiagram(inverse).links.map((l) => l.edge)).toEqual(inverse.edges)
})

it.each([...diagramKinds])(
  'projects a %s child scope without losing isolated siblings or mixing edges',
  (kind) => {
    const sample = samples[kind]
    const nested = {
      ...sample,
      nodes: [
        { id: 'overview', label: 'Overview' },
        ...sample.nodes.map((n) => ({ ...n, parentId: 'overview' }))
      ]
    }
    const detail = layoutDiagram(nested, 'overview')
    expect(detail.nodes.map((n) => n.item.id).sort()).toEqual(sample.nodes.map((n) => n.id).sort())
    expect(detail.links.map((l) => l.edge)).toEqual(sample.edges)
    expect(layoutDiagram(nested).links).toHaveLength(0)
  }
)
it.each([false, true])(
  'fits titles and puts the primary route through a fork on one baseline (en=%s)',
  (en) => {
    const title = en ? 'WorkspaceSessionCoordinator' : '工作区终端会话调度服务'
    const scene = layoutDiagram({
      title,
      nodes: [
        { id: 'a', label: 'UI' },
        { id: 'b', label: 'db' },
        { id: 'c', label: title, subtitle: 'Terminal', tag: 'IPC' }
      ],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'c', variant: 'primary' }
      ]
    })
    const [first, , last] = ['a', 'b', 'c'].map((id) => scene.nodes.find((n) => n.item.id === id)!)
    expect(last!.width).toBeGreaterThan(first!.width)
    expect(first!.y + first!.height / 2).toEqual(last!.y + last!.height / 2)
  }
)
it('keeps long feedback around the workflow on both available sides without cutting through modules', () => {
  const ids = ['ui', 'ipc', 'plan', 'run', 'pty', 'out']
  const scene = layoutDiagram({
    title: '终端工作流',
    nodes: ids.map((id) => ({ id, label: id })),
    edges: [
      ...ids.slice(1).map((to, i) => ({ from: ids[i]!, to, variant: 'primary' as const })),
      { from: 'out', to: 'ipc', label: '运行快照' },
      { from: 'pty', to: 'ui', label: '输出与退出码' }
    ]
  })
  const top = Math.min(...scene.nodes.map((n) => n.y)),
    bottom = Math.max(...scene.nodes.map((n) => n.y + n.height))
  expect(scene.links.some((l) => l.y < top)).toBe(true)
  expect(scene.links.some((l) => l.y > bottom)).toBe(true)
  for (const link of scene.links)
    for (const node of scene.nodes) {
      if ([link.edge.from, link.edge.to].includes(node.item.id)) continue
      let last = link.route[0]!
      for (const p of link.route.slice(1)) {
        const [x, y] = last.slice(-2) as [number, number],
          [u, v] = p.slice(-2) as [number, number]
        expect(
          Math.max(x, u) <= node.x ||
            Math.min(x, u) >= node.x + node.width ||
            Math.max(y, v) <= node.y ||
            Math.min(y, v) >= node.y + node.height
        ).toBe(true)
        last = p
      }
    }
})
it('reports the affected IDs when a label cannot fit, including a nested diagram', () => {
  const issues = layout.diagramLayoutIssues({
    title: 'Overview',
    nodes: [
      { id: 'root', label: 'Root' },
      { id: 'nested', label: '长'.repeat(96), parentId: 'root' }
    ],
    edges: []
  })
  expect(issues).toContain('node-text:nested')
})
it.each(['timeline', 'waterfall'] as const)(
  'separates %s labels with shared midpoints including repeated, reverse and self links',
  (kind) => {
    const content = {
      title: 'Overlapping spans',
      kind,
      nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id })),
      edges: [
        { from: 'a', to: 'd', label: 'Total' },
        { from: 'b', to: 'c', label: 'Fetch' },
        { from: 'c', to: 'b', label: 'Return' },
        { from: 'b', to: 'c', status: 'proposed' as const },
        { from: 'b', to: 'b', label: 'Retry' },
        { from: 'b', to: 'b', label: 'Backoff' }
      ]
    }
    checkDrawing(content)
    expect(layout.diagramLayoutIssues(content)).toEqual([])
    const scene = layoutDiagram(content)
    for (const [i, link] of scene.links.entries()) {
      expect(link.x - link.labelWidth / 2).toBeGreaterThanOrEqual(0)
      expect(link.x + link.labelWidth / 2).toBeLessThanOrEqual(scene.nodes[0]!.x)
      expect(link.y).toBeGreaterThanOrEqual(12)
      expect(link.y).toBeLessThanOrEqual(scene.height - 12)
      for (const other of scene.links.slice(i + 1))
        expect(
          Math.abs(link.y - other.y) >= 24 ||
            Math.abs(link.x - other.x) >= (link.labelWidth + other.labelWidth) / 2
        ).toBe(true)
    }
  }
)
it('keeps the timeline connectors clear of timestamps on both ends', () => {
  const scene = layoutDiagram({
    ...samples.timeline,
    edges: [
      { from: 'merge', to: 'release', label: 'Release' },
      { from: 'release', to: 'check', label: 'Retry' }
    ]
  })
  for (const { edge, route } of scene.links) {
    for (const [id, y] of [
      [edge.from, route[0]![1]],
      [edge.to, route.at(-1)!.at(-1)!]
    ] as const) {
      const node = scene.nodes.find((n) => n.item.id === id)!
      expect(Math.abs(y - (node.y + node.height / 2))).toBeGreaterThan(12)
    }
  }
})
it('orders events by reported time and scales overlapping spans with a shared clock', () => {
  const nodes = [
    {
      id: 'late',
      label: 'Cache',
      timing: { basis: 'measured' as const, startMs: 10, durationMs: 20 }
    },
    {
      id: 'early',
      label: 'API',
      timing: { basis: 'measured' as const, startMs: 0, durationMs: 40 }
    }
  ]
  const content = { title: 'trace', nodes, edges: [] }
  const timeline = layoutDiagram({ ...content, kind: 'timeline' })
  expect(timeline.nodes.map((n) => n.item.id)).toEqual(['early', 'late'])
  const [early, late] = layoutDiagram({ ...content, kind: 'waterfall' }).nodes.map((n) => n.clock!)
  expect(late!.x).toBeCloseTo(early!.x + early!.width / 4)
  expect(late!.width).toBeCloseTo(early!.width / 2)
})

it('routes the terminal workflow without colliding with cards or labels and aligns the forward chain', () => {
  checkDrawing(terminalWorkflow)
  expect(layout.diagramLayoutIssues(terminalWorkflow)).toEqual([])
  const n = placements(terminalWorkflow)
  expect(n.action!.x).toBeLessThan(n.ipc!.x)
  expect(n.ipc!.x).toBeLessThan(n.graph!.x)
  expect(n.graph!.x).toBeLessThan(n.scheduler!.x)
  expect(n.scheduler!.x).toBeLessThan(n.pty!.x)
})

it.each(['ui', 'run', 'pty'])(
  'keeps repeated self calls beside the %s lifeline and within the scene',
  (id) => {
    const content: DiagramContent = {
      ...samples.sequence,
      edges: [
        { from: id, to: id, label: '选择节点' },
        { from: id, to: id, label: 'Find the next available worker'.repeat(2), status: 'proposed' },
        { from: id, to: id },
        { from: 'run', to: 'pty', label: '启动命令' }
      ]
    }
    checkDrawing(content)
    const { nodes, links, width } = layoutDiagram(content)
    const actor = nodes.find((n) => n.item.id === id)!
    const axis = actor.x + actor.width / 2
    const next = nodes.find((n) => n.x > actor.x)
    const limit = next ? next.x + next.width / 2 : width
    for (const [i, loop] of links.slice(0, 3).entries()) {
      const [x, start] = loop.route[0]!
      const end = loop.route.at(-1)!.at(-1)!
      expect(x).toBe(axis)
      expect(end).toBeGreaterThan(start)
      expect(loop.y).toBe((start + end) / 2)
      expect(loop.x - loop.labelWidth / 2).toBeGreaterThan(axis)
      expect(loop.x + loop.labelWidth / 2).toBeLessThan(limit)
      expect(end).toBeLessThan(links[i + 1]!.y)
    }
    const message = links[3]!
    expect(message.route.at(-1)!.at(-1)).toBe(message.route[0]![1])
  }
)
