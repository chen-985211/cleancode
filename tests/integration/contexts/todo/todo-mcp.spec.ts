import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileTodoRepository } from '../../../../src/contexts/todo/infrastructure/FileTodoRepository'
import { ProjectTodos } from '../../../../src/contexts/todo/application/ProjectTodos'
import { TodoTools } from '../../../../src/contexts/todo/application/TodoTools'

describe('project TODO lists shared by desktop and MCP', () => {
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
  it('shares editable branch metadata with desktop while keeping task delivery content-only', async () => {
    const { desktop, tools } = open()
    const id = randomUUID()
    const readBranch = () => open().tools.inspect('p', { id, includeBranchName: true })
    await tools.create('p', { items: [{ id, text: 'Fix timeout', branchName: 'fix/timeout' }] })
    const [displayed] = await desktop.list('p')
    expect(displayed.branchName).toBe('fix/timeout')
    await tools.update('p', { items: [{ id, revision: 1, branchName: 'fix/session' }] })
    await desktop.save('p', { ...displayed, note: 'Check logs' }, [], [], [displayed])
    expect((await readBranch()).items[0]).toMatchObject({ branchName: 'fix/session', revision: 3 })
    for (const query of [{}, { id }]) {
      expect((await tools.inspect('p', query)).items[0]).not.toHaveProperty('branchName')
    }
    expect(await desktop.prepareForAgent('p', id)).toEqual({
      title: 'Fix timeout',
      note: 'Check logs',
      links: [],
      imagePaths: []
    })
    await expect(
      tools.update('p', { items: [{ id, revision: 1, branchName: '' }] })
    ).rejects.toMatchObject({ code: 'TODO_CHANGED' })
    await desktop.save('p', { ...row('Fix timeout'), id, note: 'Check logs' })
    expect((await readBranch()).items[0]).toMatchObject({ branchName: 'fix/session', revision: 3 })
    await tools.update('p', { items: [{ id, revision: 3, branchName: '' }] })
    expect((await readBranch()).items[0]).toMatchObject({ branchName: '', revision: 4 })
  })
  it('opens each existing project in place even when row and image IDs coincide', async () => {
    const a = { ...row('A'), images: [image] }
    const b = { ...a, text: 'B' }
    const otherPng = 'data:image/png;base64,Ag=='
    const directory = (projectId: string) =>
      join(root, 'todos', createHash('sha256').update(projectId).digest('hex'))
    for (const [projectId, item, data] of [
      ['p', a, png],
      ['q', b, otherPng]
    ] as const) {
      const dir = directory(projectId)
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'list.json'), JSON.stringify({ version: 1, items: [item] }))
      await writeFile(join(dir, image + '.image'), data)
    }
    const unassigned = join(root, 'todos', 'shared')
    const unassignedList = JSON.stringify({ version: 1, items: [row('unassigned')] })
    await mkdir(unassigned)
    await writeFile(join(unassigned, 'list.json'), unassignedList)
    const { desktop, tools } = open()
    expect(await desktop.list('p')).toEqual([a])
    expect(await desktop.list('q')).toEqual([b])
    expect(await desktop.list('empty')).toEqual([])
    expect(await desktop.image('p', image)).toBe(png)
    expect(await desktop.image('q', image)).toBe(otherPng)
    await expect(desktop.image('empty', image)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await tools.inspect('p', { id: a.id })).toMatchObject({ items: [{ text: 'A' }] })
    await tools.update('p', { items: [{ id: a.id, revision: 1, text: 'updated' }] })
    expect(await open().desktop.list('p')).toMatchObject([{ id: a.id, text: 'updated' }])
    expect(await open().desktop.list('q')).toEqual([b])
    expect(await readFile(join(directory('q'), 'list.json'), 'utf8')).toBe(
      JSON.stringify({ version: 1, items: [b] })
    )
    expect(await readFile(join(unassigned, 'list.json'), 'utf8')).toBe(unassignedList)
  })
  it('invalidates old edit and merge references after a UUID is deleted and recreated, across restarts', async () => {
    const { desktop, tools } = open()
    const a = row('old'),
      b = row('keep')
    const { items } = await tools.create('p', { items: [a, b] })
    await tools.previewMerge('p', { items })
    await desktop.save('p', { ...a, text: '' })
    const reopened = open()
    await reopened.tools.create('p', { items: [{ id: a.id, text: 'new incarnation' }] })
    await expect(reopened.tools.merge('p', { items })).rejects.toMatchObject({
      code: 'TODO_CHANGED'
    })
    await expect(
      reopened.tools.update('p', { items: [{ ...items[0]!, note: 'stale' }] })
    ).rejects.toMatchObject({ code: 'TODO_CHANGED' })
    expect(await reopened.desktop.list('p')).toHaveLength(2)
  })
  it('treats UUID letter case consistently for create, inspection, changes and absorbed IDs', async () => {
    const { tools } = open()
    const a = 'aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa',
      b = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
    const created = await tools.create('p', {
      items: [
        { id: a.toUpperCase(), text: 'A' },
        { id: b, text: 'B' }
      ]
    })
    expect(
      await tools.create('p', {
        items: [
          { id: a, text: 'A' },
          { id: b.toUpperCase(), text: 'B' }
        ]
      })
    ).toEqual(created)
    expect(await tools.inspect('p', { id: a.toUpperCase() })).toMatchObject({ items: [{ id: a }] })
    await expect(
      tools.merge('p', {
        items: [
          { id: a, revision: 1 },
          { id: a.toUpperCase(), revision: 1 }
        ]
      })
    ).rejects.toThrow()
    await tools.update('p', { items: [{ id: b.toUpperCase(), revision: 1, note: 'note' }] })
    await tools.merge('p', {
      items: [
        { id: a.toUpperCase(), revision: 1 },
        { id: b.toUpperCase(), revision: 2 }
      ]
    })
    expect(await tools.inspect('p', { id: a })).toMatchObject({ items: [{ mergedFrom: [b] }] })
    await expect(
      tools.create('p', { items: [{ id: b.toUpperCase(), text: 'retry' }] })
    ).rejects.toMatchObject({ code: 'TODO_CHANGED' })
  })
  it('resolves earlier on-disk UUID spellings without creating a second row', async () => {
    const { desktop, tools } = open()
    const legacy = { ...row('Legacy'), id: 'AAAAAAAA-AAAA-4AAA-BAAA-AAAAAAAAAAAA' }
    await desktop.save('p', legacy)
    const id = legacy.id.toLowerCase()
    expect(await tools.create('p', { items: [{ id, text: 'Legacy' }] })).toMatchObject({
      items: [{ id: legacy.id }]
    })
    expect(
      await tools.update('p', { items: [{ id, revision: 1, note: 'updated' }] })
    ).toMatchObject({ items: [{ id: legacy.id, revision: 2 }] })
    expect(await tools.inspect('p', { id })).toMatchObject({ items: [{ note: 'updated' }] })
    expect(await desktop.list('p')).toHaveLength(1)
  })
  it('leaves both legacy rows untouched if different spellings already collide', async () => {
    const { desktop, tools } = open()
    const id = 'aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa'
    await desktop.save('p', [
      { ...row('A'), id },
      { ...row('B'), id: id.toUpperCase() }
    ])
    for (const spelling of [id, id.toUpperCase()]) {
      await expect(
        tools.update('p', { items: [{ id: spelling, revision: 1, text: 'overwrite' }] })
      ).rejects.toMatchObject({ code: 'TODO_INVALID_EDIT' })
    }
    expect((await desktop.list('p')).map((row) => row.text)).toEqual(['A', 'B'])
  })
  it('previews note, domain and image references for sources without titles', async () => {
    const { desktop, tools } = open()
    const notes = { ...row(''), note: 'Review note\nmore' },
      link = { ...row(''), links: ['https://example.org/a'] },
      shot = { ...row(''), images: [image] }
    await desktop.save('p', [notes, link, shot], [{ id: image, data: png }])
    const preview = await tools.previewMerge('p', {
      items: [notes, link, shot].map(({ id }) => ({ id, revision: 1 }))
    })
    expect(preview.rows).toMatchObject([
      { text: '', label: 'Review note' },
      { text: '', label: 'example.org' },
      { text: '', imageCount: 1 }
    ])
  })
  it('applies only changed desktop fields, protecting concurrent edits and absorbed rows', async () => {
    const { desktop, tools } = open()
    const a = { ...row('A'), branchName: 'feat/a' },
      b = { ...row('B'), branchName: 'feat/b' }
    await desktop.save('p', [a, b])
    const before = await desktop.list('p')
    await tools.update('p', {
      items: [{ id: a.id, revision: 1, text: 'AI title', status: 'active' }]
    })
    await desktop.save('p', { ...before[0]!, note: 'editor note' }, [], [], before)
    const updated = (await desktop.list('p'))[0]!
    expect(updated).toMatchObject({ text: 'AI title', note: 'editor note', status: 'active' })
    await tools.merge('p', {
      items: [
        { id: a.id, revision: updated.revision! },
        { id: b.id, revision: 1 }
      ]
    })
    await desktop.save('p', { ...b, note: 'late autosave', branchName: 'feat/late' }, [], [], [b])
    expect(await desktop.list('p')).toMatchObject([
      { id: a.id, note: expect.stringContaining('late autosave'), branchName: 'feat/a' }
    ])
  })
  it('creates and reorders batches, paginates summaries and rejects an all-empty update', async () => {
    const { desktop, tools } = open()
    const { items } = await tools.create('p', {
      items: [{ text: 'first' }, { text: 'second' }, { text: 'third' }]
    })
    const ordered = await tools.reorder('p', { status: 'todo', items })
    expect(await tools.inspect('p', { limit: 2 })).toMatchObject({
      total: 3,
      nextOffset: 2,
      items: [{ text: 'first' }, { text: 'second' }]
    })
    expect((await tools.inspect('p', { offset: 2 })).items.map((x) => x.text)).toEqual(['third'])
    await expect(
      tools.update('p', { items: [{ ...ordered.items[0]!, text: '' }] })
    ).rejects.toThrow('retain some content')
    expect((await desktop.list('p')).length).toBe(3)
  })
  it('retries a batch with stable IDs without duplicating tasks or overwriting later edits', async () => {
    const { tools } = open()
    const input = {
      items: [
        { id: randomUUID(), text: 'A' },
        { id: randomUUID(), text: 'B' }
      ]
    }
    expect(await tools.create('p', input)).toEqual(await tools.create('p', input))
    await tools.update('p', { items: [{ id: input.items[0]!.id, revision: 1, text: 'edited' }] })
    await expect(tools.create('p', input)).rejects.toThrow()
    expect(await tools.inspect('p', {})).toMatchObject({ total: 2 })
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
    await desktop.save('p', [a, b, c], [{ id: image, data: png }])
    expect((await tools.inspect('p', {})).items.map((x) => x.id).sort()).toEqual(
      [a.id, c.id].sort()
    )
    expect((await tools.inspect('p', {})).items[0]).not.toHaveProperty('note')
    const refs = [a, b].map(({ id }) => ({ id, revision: 1 }))
    const result = await tools.merge('p', { items: refs, text: 'Design and test' })
    expect(result.items[0]?.id).toBe(a.id)
    const merged = (await tools.inspect('p', { id: a.id })).items[0]
    expect(merged).toMatchObject({
      text: 'Design and test',
      status: 'active',
      links: a.links,
      images: [image],
      mergedFrom: [b.id]
    })
    expect(merged).toHaveProperty('note', expect.stringContaining('Check output'))
    expect(merged).toHaveProperty('note', expect.stringContaining('Requirements'))
    expect((await desktop.list('p')).map((x) => x.id)).toEqual([a.id, c.id])
    await expect(
      tools.update('p', { items: [{ id: a.id, revision: 1, text: 'stale' }] })
    ).rejects.toThrow()
    await expect(
      tools.update('p', {
        items: [
          { id: c.id, revision: 1, text: 'changed' },
          { id: b.id, revision: 1, text: 'gone' }
        ]
      })
    ).rejects.toThrow()
    expect((await desktop.list('p')).find((x) => x.id === c.id)?.text).toBe('Release')
    await tools.merge('p', {
      items: [
        { id: c.id, revision: 1 },
        { id: a.id, revision: merged!.revision }
      ]
    })
    expect((await tools.inspect('p', { id: c.id })).items[0]).toMatchObject({
      mergedFrom: [a.id, b.id]
    })
  })
})
