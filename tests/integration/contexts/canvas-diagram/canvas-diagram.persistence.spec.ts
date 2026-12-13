// @vitest-environment node
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { layoutDiagram } from '../../../../src/contexts/canvas-diagram/application/diagramLayout'
import { CanvasDiagrams } from '../../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import { FileDiagramRepository } from '../../../../src/contexts/canvas-diagram/infrastructure/FileDiagramRepository'

const scope = { projectId: 'p', workspaceId: 'w' }
const content = {
  title: 'System',
  nodes: [
    { id: 'ui', label: 'UI' },
    { id: 'db', label: 'DB' }
  ],
  edges: [{ from: 'ui', to: 'db' }]
}
async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'diagrams-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const changes = vi.fn()
  const open = () => new CanvasDiagrams(new FileDiagramRepository(dir), changes)
  return { open, dir, changes }
}
it('serializes placement and edits, preserves a moved diagram on restart and isolates workspaces', async () => {
  const { open, changes } = await setup()
  const service = open()
  const [a, b] = await Promise.all([
    service.create(scope, 'agent', content, []),
    service.create(scope, 'other', content, [])
  ])
  expect(a.position).not.toEqual(b.position)
  const target = { ...scope, id: a.id }
  const position = { x: -70, y: 80 }
  await Promise.all([
    service.move({ ...target, position }),
    service.update(scope, {
      id: a.id,
      revision: a.revision,
      nodes: [{ id: 'db', label: 'Storage' }]
    })
  ])
  const stored = {
    ...a,
    position,
    revision: a.revision + 1,
    nodes: [content.nodes[0], { id: 'db', label: 'Storage' }]
  }
  expect(await open().read(target)).toEqual(stored)
  await expect(
    service.update(scope, { id: a.id, revision: a.revision, title: 'stale' })
  ).rejects.toMatchObject({ code: 'CANVAS_DIAGRAM_CHANGED' })
  await expect(
    service.update(scope, {
      id: a.id,
      revision: stored.revision,
      edges: [{ from: 'missing', to: 'db' }]
    })
  ).rejects.toMatchObject({ code: 'CANVAS_DIAGRAM_INVALID' })
  expect(changes).toHaveBeenCalledTimes(4)
  expect(await service.read(target)).toEqual(stored)
  for (const other of [
    { ...scope, workspaceId: 'x' },
    { ...scope, projectId: 'q' }
  ]) {
    expect((await service.restore(other)).diagrams).toEqual([])
    await expect(service.read({ ...other, id: a.id })).rejects.toThrow()
  }
  await service.remove(target)
  expect((await open().restore(scope)).diagrams).toEqual([b])
})
it('places a new diagram beyond the actual footprint of an existing long chain', async () => {
  const { open } = await setup()
  const service = open()
  const nodes = Array.from({ length: 9 }, (_, i) => ({ id: String(i), label: 'Step ' + i }))
  const edges = nodes.slice(1).map((node, i) => ({ from: String(i), to: node.id }))
  const long = { ...content, nodes, edges }
  const first = await service.create(scope, 'a', long, [])
  const second = await service.create(scope, 'b', content, [])
  expect(second.position.x).toBeGreaterThanOrEqual(first.position.x + layoutDiagram(long).width)
})

it('isolates broken files and never overwrites them on attempted updates', async () => {
  const { open, dir } = await setup()
  const service = open()
  const a = await service.create(scope, 'a', content, [])
  const b = await service.create(scope, 'a', content, [])
  const root = join(dir, 'canvas-diagrams')
  const [folder] = await readdir(root)
  await writeFile(join(root, folder!, a.id + '.json'), '{')
  expect(await open().restore(scope)).toEqual({ diagrams: [b], unreadableIds: [a.id] })
  await expect(service.move({ ...scope, id: a.id, position: { x: 1, y: 2 } })).rejects.toThrow()
})
