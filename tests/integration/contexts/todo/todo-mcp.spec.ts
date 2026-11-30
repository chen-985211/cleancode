import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileTodoRepository } from '../../../../src/contexts/todo/infrastructure/FileTodoRepository'
import { ProjectTodos } from '../../../../src/contexts/todo/application/ProjectTodos'
import { TodoTools } from '../../../../src/contexts/todo/application/TodoTools'

describe('one desktop and MCP TODO list', () => {
  let root: string
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'todo-mcp-'))
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })
  function open() {
    const repository = new FileTodoRepository(root)
    return { desktop: new ProjectTodos(repository), tools: new TodoTools(repository) }
  }
  const image = randomUUID()
  const png = 'data:image/png;base64,AQ=='
  function row(text: string) {
    return {
      id: randomUUID(),
      text,
      note: '',
      links: [],
      images: [],
      status: 'todo' as const,
      createdAt: 1,
      completedAt: null
    }
  }
  it('migrates every old list and its attachments once, retaining the original files', async () => {
    const a = { ...row('A'), images: [image] },
      b = row('B')
    for (const [key, item] of [
      ['a', a],
      ['b', b]
    ] as const) {
      const dir = join(root, 'todos', key.repeat(64))
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'list.json'), JSON.stringify({ version: 1, items: [item] }))
      if (item.images.length) await writeFile(join(dir, image + '.image'), png)
    }
    const { desktop, tools } = open()
    expect((await tools.inspect({})).items.map((item) => item.id).sort()).toEqual(
      [a.id, b.id].sort()
    )
    expect(await desktop.image(image)).toBe(png)
    await tools.update({ items: [{ id: a.id, revision: 1, text: 'updated' }] })
    expect((await open().desktop.list()).find((item) => item.id === a.id)?.text).toBe('updated')
    expect(await readFile(join(root, 'todos', 'a'.repeat(64), 'list.json'), 'utf8')).toContain(
      '"A"'
    )
  })
  it('retries an incomplete legacy import without losing either copy of colliding rows and images', async () => {
    const a = { ...row('old first'), images: [image] }
    const b = { ...a, text: 'old second' }
    const first = join(root, 'todos', 'a'.repeat(64)),
      second = join(root, 'todos', 'b'.repeat(64))
    await mkdir(first, { recursive: true })
    await mkdir(second, { recursive: true })
    await writeFile(join(first, 'list.json'), JSON.stringify({ version: 1, items: [a] }))
    await writeFile(join(second, 'list.json'), JSON.stringify({ version: 1, items: [b] }))
    await writeFile(join(first, image + '.image'), png)
    const { desktop } = open()
    await expect(desktop.list()).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(join(root, 'todos', 'shared', 'list.json'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    const other = 'data:image/png;base64,Ag=='
    await writeFile(join(second, image + '.image'), other)
    const [firstRow, secondRow] = await desktop.list()
    expect(firstRow!.id).toBe(a.id)
    expect(secondRow!.id).not.toBe(a.id)
    expect(secondRow!.images[0]).not.toBe(image)
    expect(await desktop.image(firstRow!.images[0]!)).toBe(png)
    expect(await desktop.image(secondRow!.images[0]!)).toBe(other)
    expect(await open().desktop.list()).toEqual([firstRow, secondRow])
  })
  it('applies only changed desktop fields, protecting concurrent edits and absorbed rows', async () => {
    const { desktop, tools } = open()
    const a = row('A'),
      b = row('B')
    await desktop.save([a, b])
    const before = await desktop.list()
    await tools.update({ items: [{ id: a.id, revision: 1, text: 'AI title', status: 'active' }] })
    await desktop.save({ ...before[0]!, note: 'editor note' }, [], [], before)
    const updated = (await desktop.list())[0]!
    expect(updated).toMatchObject({ text: 'AI title', note: 'editor note', status: 'active' })
    await tools.merge({
      items: [
        { id: a.id, revision: updated.revision! },
        { id: b.id, revision: 1 }
      ]
    })
    await desktop.save({ ...b, note: 'late autosave' }, [], [], [b])
    expect(await desktop.list()).toMatchObject([
      { id: a.id, note: expect.stringContaining('late autosave') }
    ])
  })
  it('creates and reorders batches, paginates summaries and rejects an all-empty update', async () => {
    const { desktop, tools } = open()
    const { items } = await tools.create({
      items: [{ text: 'first' }, { text: 'second' }, { text: 'third' }]
    })
    const ordered = await tools.reorder({ status: 'todo', items })
    expect(await tools.inspect({ limit: 2 })).toMatchObject({
      total: 3,
      nextOffset: 2,
      items: [{ text: 'first' }, { text: 'second' }]
    })
    expect((await tools.inspect({ offset: 2 })).items.map((x) => x.text)).toEqual(['third'])
    await expect(tools.update({ items: [{ ...ordered.items[0]!, text: '' }] })).rejects.toThrow(
      'retain some content'
    )
    expect((await desktop.list()).length).toBe(3)
  })
  it('retries a batch with stable IDs without duplicating tasks or overwriting later edits', async () => {
    const { tools } = open()
    const input = {
      items: [
        { id: randomUUID(), text: 'A' },
        { id: randomUUID(), text: 'B' }
      ]
    }
    expect(await tools.create(input)).toEqual(await tools.create(input))
    await tools.update({ items: [{ id: input.items[0]!.id, revision: 1, text: 'edited' }] })
    await expect(tools.create(input)).rejects.toThrow()
    expect(await tools.inspect({})).toMatchObject({ total: 2 })
  })
  it('keeps summary small, updates requested fields and merges a selection atomically with lineage', async () => {
    const { desktop, tools } = open()
    const a = {
      ...row('Design'),
      status: 'active' as const,
      note: 'Requirements',
      links: ['https://example.org/'],
      images: [image]
    }
    const b = { ...row('Test'), status: 'done' as const, note: 'Check output', links: a.links }
    const c = row('Release')
    await desktop.save([a, b, c], [{ id: image, data: png }])
    expect((await tools.inspect({})).items.map((x) => x.id).sort()).toEqual([a.id, c.id].sort())
    expect((await tools.inspect({})).items[0]).not.toHaveProperty('note')
    const refs = [a, b].map(({ id }) => ({ id, revision: 1 }))
    const result = await tools.merge({ items: refs, text: 'Design and test' })
    expect(result.items[0]?.id).toBe(a.id)
    const merged = (await tools.inspect({ id: a.id })).items[0]
    expect(merged).toMatchObject({
      text: 'Design and test',
      status: 'active',
      links: a.links,
      images: [image],
      mergedFrom: [b.id]
    })
    expect(merged).toHaveProperty('note', expect.stringContaining('Check output'))
    expect(merged).toHaveProperty('note', expect.stringContaining('Requirements'))
    expect((await desktop.list()).map((x) => x.id)).toEqual([a.id, c.id])
    await expect(
      tools.update({ items: [{ id: a.id, revision: 1, text: 'stale' }] })
    ).rejects.toThrow()
    await expect(
      tools.update({
        items: [
          { id: c.id, revision: 1, text: 'changed' },
          { id: b.id, revision: 1, text: 'gone' }
        ]
      })
    ).rejects.toThrow()
    expect((await desktop.list()).find((x) => x.id === c.id)?.text).toBe('Release')
    await tools.merge({
      items: [
        { id: c.id, revision: 1 },
        { id: a.id, revision: merged!.revision }
      ]
    })
    expect((await tools.inspect({ id: c.id })).items[0]).toMatchObject({ mergedFrom: [a.id, b.id] })
  })
})
