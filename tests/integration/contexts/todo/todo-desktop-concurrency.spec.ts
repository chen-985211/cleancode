import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileTodoRepository } from '../../../../src/contexts/todo/infrastructure/FileTodoRepository'
import { ProjectTodos, type TodoApi } from '../../../../src/contexts/todo/application/ProjectTodos'
import { TodoTools } from '../../../../src/contexts/todo/application/TodoTools'
import { blankTodo, TodoSession } from '../../../../src/contexts/todo/presentation/TodoSession'
import { todosInStatus } from '../../../../src/contexts/todo/domain/ProjectTodoList'

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'todo-drafts-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const repository = new FileTodoRepository(root)
  const desktop = new ProjectTodos(repository)
  const tools = new TodoTools(repository)
  const a = { ...blankTodo(), text: 'A' },
    b = { ...blankTodo(), text: 'B', status: 'active' as const }
  await desktop.save('p', [a, b])
  let acknowledge!: () => void
  const gate = new Promise<void>((resolve) => {
    acknowledge = resolve
  })
  const saveTodo = vi.fn<TodoApi['saveTodo']>(async (command) => {
    await desktop.save(
      'p',
      'draft' in command ? command.draft : command.drafts,
      command.images,
      command.orders,
      command.bases,
      command.preceding
    )
    await gate
  })
  const list = () => desktop.list('p')
  const session = new TodoSession({ saveTodo, listTodos: list, readTodoImage: vi.fn() }, 'p')
  session.start()
  await vi.waitFor(() => expect(session.snapshot().loading).toBe(false))
  async function finish(saves = 2) {
    acknowledge()
    await vi.waitFor(() => expect(saveTodo).toHaveBeenCalledTimes(saves))
    await repository.drain()
    return list()
  }
  return { a, b, desktop, tools, session, finish, list, repository }
}

it('saves a replacement typed before the empty capture is acknowledged', async () => {
  const { a, session, finish } = await setup()
  session.change({ ...a, text: '' })
  session.change({ ...a, text: 'replacement' })
  expect(await finish()).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: a.id, text: 'replacement' })])
  )
})
it('hands a reverted field to the project queue even before the first acknowledgement', async () => {
  const { a, session, finish } = await setup()
  session.change({ ...a, text: 'B' })
  session.change(a)
  session.flushOnPageHide()
  expect((await finish()).find((row) => row.id === a.id)?.text).toBe('A')
})
it('replaces a pending local note contribution without losing an Agent edit', async () => {
  const { a, tools, session, finish } = await setup()
  await tools.update('p', { items: [{ id: a.id, revision: 1, note: 'remote' }] })
  session.change({ ...a, note: 'o' })
  session.change({ ...a, note: 'ok' })
  expect((await finish()).find((row) => row.id === a.id)?.note).toBe('remote\n\nok')
})
it('replaces the last local note contribution even when the Agent appended another paragraph', async () => {
  const { a, session, tools, repository, list, finish } = await setup()
  await tools.update('p', { items: [{ id: a.id, revision: 1, note: 'remote' }] })
  session.change({ ...a, note: 'o' })
  await repository.drain()
  const committed = (await list()).find((row) => row.id === a.id)!
  await tools.update('p', {
    items: [{ id: a.id, revision: committed.revision!, note: committed.note + '\n\nfollow-up' }]
  })
  session.change({ ...a, note: 'ok' })
  expect((await finish()).find((row) => row.id === a.id)?.note).toBe('remote\n\nok\n\nfollow-up')
})
it('treats explicit removal as one operation even when a note has arrived', async () => {
  const { a, tools, session, finish } = await setup()
  await tools.update('p', { items: [{ id: a.id, revision: 1, note: 'remote' }] })
  session.change({ ...a, text: '' })
  expect((await finish(1)).map((row) => row.id)).not.toContain(a.id)
})
it('keeps a drag queued behind a transition whose committed entry rank was advanced by MCP', async () => {
  const { a, b, session, tools, finish } = await setup()
  await tools.create('p', { items: [{ text: 'another row' }] })
  session.change({ ...a, status: 'active' })
  session.move(a.id, b.id, 'after')
  expect(todosInStatus(await finish(), 'active').map((row) => row.id)).toEqual([b.id, a.id])
})
it('ignores a pending reorder when the row genuinely left and re-entered the group', async () => {
  const { a, b, session, tools, finish, repository, list } = await setup()
  session.change({ ...a, status: 'active' })
  session.move(a.id, b.id, 'after')
  await repository.drain()
  const saved = (await list()).find((row) => row.id === a.id)!
  const moved = await tools.update('p', {
    items: [{ id: a.id, revision: saved.revision!, status: 'todo' }]
  })
  await tools.update('p', {
    items: [{ id: a.id, revision: moved.items[0]!.revision, status: 'active' }]
  })
  expect(todosInStatus(await finish(), 'active').map((row) => row.id)).toEqual([a.id, b.id])
})
it('edits the first link in place', async () => {
  const { a, desktop, list } = await setup()
  const base = { ...a, text: '', links: ['https://a.test/', 'https://b.test/'] }
  await desktop.save('p', base)
  await desktop.save('p', { ...base, links: ['https://c.test/', base.links[1]!] }, [], [], [base])
  expect((await list()).find((row) => row.id === a.id)?.links).toEqual([
    'https://c.test/',
    'https://b.test/'
  ])
})
