import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DiagramError, isDiagramId, validateDiagram, type Diagram } from '../domain/Diagram'
import type {
  DiagramRepository,
  DiagramScope,
  DiagramTarget,
  DiagramRestore
} from '../application/ports/DiagramRepository'

function pathFor(dir: string, id: string) {
  if (!isDiagramId(id)) throw new DiagramError('CANVAS_DIAGRAM_INVALID', 'Invalid diagram ID.')
  return join(dir, id + '.json')
}
async function snapshot(
  dir: string,
  id: string
): Promise<{ diagram: Diagram; previous?: Diagram }> {
  const path = pathFor(dir, id)
  try {
    const data = JSON.parse(await readFile(path, 'utf8'))
    if (data?.version === 1 && data.diagram?.id === id) {
      const diagram = validateDiagram(data.diagram)
      if (data.previous?.id === id && data.previous?.revision === diagram.revision - 1) {
        try {
          return { diagram, previous: validateDiagram(data.previous) }
        } catch {
          // A damaged comparison must not make the live drawing unreadable.
          return { diagram }
        }
      }
      return { diagram }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      throw new DiagramError('CANVAS_DIAGRAM_MISSING', 'Diagram does not exist in this workspace.')
  }
  throw new DiagramError('CANVAS_DIAGRAM_UNREADABLE', 'Diagram could not be restored.')
}
async function restore(dir: string): Promise<DiagramRestore> {
  const files = await readdir(dir).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return []
    throw err
  })
  const diagrams: Diagram[] = []
  const previous: Diagram[] = []
  const unreadableIds: string[] = []
  for (const file of files.sort()) {
    const id = file.slice(0, -5)
    if (!file.endsWith('.json') || !isDiagramId(id)) continue
    try {
      const entry = await snapshot(dir, id)
      diagrams.push(entry.diagram)
      if (entry.previous) previous.push(entry.previous)
    } catch {
      unreadableIds.push(id)
    }
  }
  return { diagrams, unreadableIds, ...(previous.length ? { previous } : {}) }
}
async function save(dir: string, diagram: Diagram, permission?: AbortSignal, previous?: Diagram) {
  const file = pathFor(dir, diagram.id)
  const temporary = file + '.' + randomUUID() + '.tmp'
  await mkdir(dir, { recursive: true })
  try {
    await writeFile(temporary, JSON.stringify({ version: 1, diagram, previous }), {
      flag: 'wx',
      flush: true
    })
    permission?.throwIfAborted()
    await rename(temporary, file)
    return diagram
  } finally {
    await rm(temporary, { force: true })
  }
}
export class FileDiagramRepository implements DiagramRepository {
  private readonly queues = new Map<string, Promise<unknown>>()
  constructor(private readonly root: string) {}
  private enqueue<T>(scope: DiagramScope, run: (dir: string) => Promise<T>) {
    const dir = join(
      this.root,
      'canvas-diagrams',
      createHash('sha256')
        .update(JSON.stringify([scope.projectId, scope.workspaceId]))
        .digest('hex')
    )
    const next = (this.queues.get(dir) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => run(dir))
    this.queues.set(dir, next)
    return next.finally(() => {
      if (this.queues.get(dir) === next) this.queues.delete(dir)
    })
  }
  async drain() {
    while (this.queues.size) await Promise.allSettled(this.queues.values())
  }
  restore(scope: DiagramScope) {
    return this.enqueue(scope, restore)
  }
  read(target: DiagramTarget) {
    return this.enqueue(target, async (dir) => (await snapshot(dir, target.id)).diagram)
  }
  create(
    scope: DiagramScope,
    make: (id: string, existing: readonly Diagram[]) => Diagram,
    permission?: AbortSignal
  ) {
    return this.enqueue(scope, async (dir) =>
      save(dir, make('diagram-' + randomUUID(), (await restore(dir)).diagrams), permission)
    )
  }
  update(target: DiagramTarget, apply: (value: Diagram) => Diagram, permission?: AbortSignal) {
    return this.enqueue(target, async (dir) => {
      const { diagram, previous } = await snapshot(dir, target.id)
      const next = apply(diagram)
      return save(dir, next, permission, next.revision === diagram.revision ? previous : diagram)
    })
  }
  remove(target: DiagramTarget) {
    return this.enqueue(target, (dir) => rm(pathFor(dir, target.id), { force: true }))
  }
}
