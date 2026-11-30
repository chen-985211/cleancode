import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProjectTodos } from '../../../../src/contexts/todo/application/ProjectTodos'
import {
  todoOrderAfterMove,
  todosInStatus
} from '../../../../src/contexts/todo/domain/ProjectTodoList'
import { FileTodoRepository } from '../../../../src/contexts/todo/infrastructure/FileTodoRepository'
const first = '1697984e-7f02-42ef-b620-9d21f12911b3'
const second = '268e4874-2271-4a62-8ce9-60ca0076788c'
const image = '31614eff-f39f-4bca-b5b6-410026f23de1'
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6qUAAAAASUVORK5CYII='
const draft = { id: first, text: '', note: '', links: [], images: [image], status: 'todo' as const }
describe('project to-do persistence', () => {
  let directory: string
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'cc-todos-'))
  })
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })
  const load = () => new ProjectTodos(new FileTodoRepository(directory))
  it('moves only within the status group and restores manual order independently of completion time', async () => {
    const todos = load()
    const rows = ['A', 'B', 'C', 'outside'].map((text, i) => ({
      ...draft,
      id: crypto.randomUUID(),
      images: [],
      text,
      status: i < 3 ? ('done' as const) : ('active' as const)
    }))
    await todos.save('p', rows)
    const before = await todos.list('p')
    const [a, b, c, outside] = before
    const order = todoOrderAfterMove(before, a.id, c.id, 'before')!
    expect(todoOrderAfterMove(before, outside.id, a.id, 'after')).toBeNull()
    await todos.save('p', [], [], [order])
    await todos.save('p', { ...b, note: 'ordinary edit' })
    const restored = await load().list('p')
    expect(todosInStatus(restored, 'done').map((row) => row.text)).toEqual(['A', 'C', 'B'])
    expect(
      restored.map(({ id, completedAt, statusOrder }) => [id, completedAt, statusOrder])
    ).toEqual(before.map(({ id, completedAt, statusOrder }) => [id, completedAt, statusOrder]))
    expect(restored.find((row) => row.id === outside.id)).toEqual(outside)
    await todos.save('p', { ...outside, status: 'done' })
    await todos.save('p', { ...b, status: 'active' })
    await todos.save('p', b)
    // A delayed repeat of the old order cannot move an item which re-entered the group.
    await todos.save('p', [], [], [order])
    expect(todosInStatus(await load().list('p'), 'done').map((row) => row.text)).toEqual([
      'B',
      'outside',
      'A',
      'C'
    ])
  })
  it('prepares only the selected owned attachment, including both passes for a bitmap', async () => {
    const todos = load()
    const links = ['https://example.org/first', 'https://example.org/second']
    const bitmap = { id: second, data: 'data:image/bmp;base64,AQE=' }
    await todos.save(
      'p',
      { ...draft, text: 'siblings', note: 'note', links, images: [image, second] },
      [{ id: image, data: png }, bitmap]
    )
    const link = { kind: 'link' as const, url: links[1] }
    expect(await todos.prepareForAgent('p', first, [], link)).toEqual({
      title: '',
      note: '',
      links: [links[1]],
      imagePaths: []
    })
    const selection = { kind: 'image' as const, id: second }
    expect(await todos.prepareForAgent('p', first, [], selection)).toEqual({
      title: '',
      note: '',
      links: [],
      imagePaths: [],
      imagesForPng: [bitmap]
    })
    const ready = await todos.prepareForAgent('p', first, [{ id: second, data: png }], selection)
    expect(ready.imagePaths).toHaveLength(1)
    expect(await readFile(ready.imagePaths[0], 'base64')).toBe(png.split(',')[1])
    await expect(
      todos.prepareForAgent('p', first, [{ id: image, data: png }], selection)
    ).rejects.toThrow()
    await todos.save('p', { ...draft, links: [links[0]] })
    await expect(todos.prepareForAgent('p', first, [], link)).rejects.toThrow()
    await expect(todos.prepareForAgent('p', first, [], selection)).rejects.toThrow()
  })
  it.each(['bmp', 'avif'])(
    'hands off an older %s as PNG and retains the original attachment',
    async (format) => {
      const original = 'data:image/' + format + ';base64,AQE='
      await load().save('project', draft, [{ id: image, data: original }])
      const todos = load()
      expect(await todos.prepareForAgent('project', first)).toMatchObject({
        imagesForPng: [{ id: image, data: original }]
      })
      const ready = await todos.prepareForAgent('project', first, [{ id: image, data: png }])
      expect(ready.imagesForPng).toBeUndefined()
      expect(ready.imagePaths[0]).toMatch(/\.png$/)
      expect(await readFile(ready.imagePaths[0]!, 'base64')).toBe(png.split(',')[1])
      expect(await todos.image('project', image)).toBe(original)
      await expect(
        todos.prepareForAgent('project', first, [{ id: second, data: png }])
      ).rejects.toThrow()
    }
  )
  it.each(['links', 'images'] as const)('prepares a to-do consisting only of %s', async (field) => {
    const todos = load()
    const links = field === 'links' ? ['https://example.org/path?q=1#ref'] : []
    const images = field === 'images' ? [image] : []
    await todos.save(
      'project',
      { ...draft, links, images },
      images.map((id) => ({ id, data: png }))
    )
    const content = await todos.prepareForAgent('project', first)
    expect(content).toMatchObject({ title: '', note: '', links })
    expect(content.imagePaths).toHaveLength(images.length)
  })
  it('prepares the whole saved item with readable original images in attachment order', async () => {
    const todos = load()
    const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
    const item = {
      ...draft,
      text: '改标题',
      note: '第一行\n第二行',
      links: ['https://example.org/a?q=1#b'],
      images: [second, image]
    }
    await todos.save('project', item, [
      { id: image, data: png },
      { id: second, data: gif }
    ])
    const content = await todos.prepareForAgent('project', item.id)
    expect(content).toMatchObject({ title: item.text, note: item.note, links: item.links })
    expect(content.imagePaths).toHaveLength(2)
    for (const [index, data] of [gif, png].entries()) {
      expect(await readFile(content.imagePaths[index]!, 'base64')).toBe(data.split(',')[1])
    }
    expect(content.imagePaths[0]).toMatch(/\.gif$/)
    expect(content.imagePaths[1]).toMatch(/\.png$/)
    expect(await load().prepareForAgent('project', item.id)).toEqual(content)
    await expect(todos.prepareForAgent('other', item.id)).rejects.toThrow()
    expect(await todos.list('project')).toMatchObject([item])
    await todos.save('project', { ...draft, images: [] })
    await todos.list('project')
    expect(await readFile(content.imagePaths[1]!, 'base64')).toBe(png.split(',')[1])
    await load().list('project')
    await expect(readFile(content.imagePaths[1]!)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('finishes writes accepted after shutdown starts waiting for a project', async () => {
    const repository = new FileTodoRepository(directory)
    const todos = new ProjectTodos(repository)
    const item = { ...draft, text: 'first', images: [] }
    const firstWrite = todos.save('project', item)
    const draining = repository.drain()
    let lastWriteFinished = false
    const lastWrite = todos.save('project', { ...item, text: 'last' }).then(() => {
      lastWriteFinished = true
    })
    await draining
    const finishedAtShutdown = lastWriteFinished
    await Promise.all([firstWrite, lastWrite])
    expect(finishedAtShutdown).toBe(true)
    expect(await load().list('project')).toMatchObject([{ text: 'last' }])
  })
  it('serializes overlapping edits, restores images, and isolates projects', async () => {
    const todos = load()
    await todos.save('first', draft, [{ id: image, data: png }])
    await Promise.all([
      todos.save('first', { ...draft, text: 'first edit' }),
      todos.save('first', { ...draft, id: second, text: 'another item', images: [] }),
      todos.save('first', { ...draft, text: 'latest', status: 'done' })
    ])
    const restored = load()
    expect(await restored.list('other')).toEqual([])
    expect(await restored.list('first')).toMatchObject([
      { id: first, text: 'latest', status: 'done', completedAt: expect.any(Number) },
      { id: second }
    ])
    expect(await restored.image('first', image)).toBe(png)
    await expect(restored.image('other', image)).rejects.toThrow()
  })
  it('keeps the committed item when its replacement references a missing image', async () => {
    const todos = load()
    await todos.save('first', { ...draft, text: 'original', images: [] })
    await expect(todos.save('first', draft)).rejects.toThrow()
    expect(await todos.list('first')).toMatchObject([{ text: 'original', images: [] }])
  })
  it('persists the time of a later offline completion through a retry and restart', async () => {
    const todos = load()
    const done = {
      ...draft,
      images: [],
      text: '复核',
      status: 'done' as const,
      statusOrder: 1,
      completedAt: 10
    }
    await todos.save('first', done)
    const completedAgain = { ...done, statusOrder: 4, completedAt: 22 }
    await todos.save('first', completedAgain)
    await load().save('first', completedAgain)
    expect(await load().list('first')).toMatchObject([{ statusOrder: 4, completedAt: 22 }])
  })
  it('restores the last arrival first in each status after ordinary edits and reopening', async () => {
    const todos = load()
    const [a, b, c] = ['甲', '乙', '丙'].map((text) => ({
      ...draft,
      id: crypto.randomUUID(),
      text,
      images: []
    }))
    await todos.save('project', [a, b, c])
    await todos.save('project', { ...a, status: 'active' })
    await todos.save('project', { ...c, status: 'active' })
    await todos.save('project', { ...a, status: 'active', note: 'edited' })
    expect(todosInStatus(await load().list('project'), 'active').map((item) => item.id)).toEqual([
      c.id,
      a.id
    ])
    await todos.save('project', { ...c, status: 'done' })
    await todos.save('project', { ...a, status: 'done' })
    expect(todosInStatus(await load().list('project'), 'done').map((item) => item.id)).toEqual([
      a.id,
      c.id
    ])
    await todos.save('project', a)
    expect(todosInStatus(await load().list('project'), 'todo').map((item) => item.id)).toEqual([
      a.id,
      b.id
    ])
  })
  it('publishes a whole numbered capture in one write and retains its original on failure', async () => {
    const todos = load()
    const original = { ...draft, text: '1. first\n2. second', images: [] }
    await todos.save('first', original)
    const parts = [
      { ...original, text: 'second' },
      { ...original, id: second, text: 'first' }
    ]
    await expect(
      todos.save('first', [parts[0], { ...parts[1], images: [image] }])
    ).rejects.toThrow()
    expect(await todos.list('first')).toMatchObject([{ text: original.text }])
    await todos.save('first', parts)
    await todos.save('first', parts)
    expect((await load().list('first')).reverse().map((item) => item.text)).toEqual([
      'first',
      'second'
    ])
  })
  it('keeps the list readable when a saved order reaches the integer limit', async () => {
    const todos = load()
    const original = {
      ...draft,
      text: 'existing',
      images: [],
      statusOrder: Number.MAX_SAFE_INTEGER
    }
    await todos.save('project', original)
    await todos.save('project', { ...draft, id: second, text: 'new', images: [] })
    const items = await load().list('project')
    expect(todosInStatus(items, 'todo').map((item) => item.id)).toEqual([second, first])
  })
})
