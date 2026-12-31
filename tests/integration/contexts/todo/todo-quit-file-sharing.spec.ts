import type * as FileSystem from 'node:fs/promises'
import { mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { ProjectTodos } from '../../../../src/contexts/todo/application/ProjectTodos'
import { FileTodoRepository } from '../../../../src/contexts/todo/infrastructure/FileTodoRepository'
import { blankTodo, TodoSession } from '../../../../src/contexts/todo/presentation/TodoSession'

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof FileSystem>()
  return { ...fs, readFile: vi.fn(fs.readFile), rename: vi.fn(fs.rename) }
})

const locked = (code: string) => Object.assign(new Error('File in use'), { code })
const initial = { ...blankTodo(), text: 'initial' }
let root: string
const reopen = () => new ProjectTodos(new FileTodoRepository(root)).list('p')

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cc-todo-quit-'))
  await new ProjectTodos(new FileTodoRepository(root)).save('p', initial)
})

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  await rm(root, { recursive: true, force: true })
})

it.each([
  ['EPERM', 'last edit'],
  ['EBUSY', 'initial'],
  ['EACCES', 'last edit']
])('drains the final edit across a temporary Windows %s lock', async (code, text) => {
  vi.stubGlobal('process', { ...process, platform: 'win32' })
  const repo = new FileTodoRepository(root)
  const todos = new ProjectTodos(repo)
  const session = new TodoSession(
    {
      listTodos: () => todos.list('p'),
      readTodoImage: vi.fn(),
      saveTodo: (cmd) =>
        todos.save(
          'p',
          'draft' in cmd ? cmd.draft : cmd.drafts,
          cmd.images,
          cmd.orders,
          cmd.bases,
          cmd.preceding
        )
    },
    'p'
  )
  session.start()
  await vi.waitFor(() => expect(session.snapshot().loading).toBe(false))
  vi.mocked(readFile).mockRejectedValueOnce(locked(code))
  vi.mocked(rename)
    .mockClear()
    .mockRejectedValueOnce(locked(code))
    .mockRejectedValueOnce(locked(code))
  session.change({ ...initial, text: 'first edit' })
  session.change({ ...initial, text })
  session.flushOnPageHide()
  await repo.drain()

  expect(await reopen()).toMatchObject([{ text, revision: 3 }])
  // Retries must keep the first write's temp file and never reapply the draft.
  const files = vi.mocked(rename).mock.calls.map(([source]) => source)
  expect(files).toHaveLength(4)
  expect(new Set(files.slice(0, 3)).size).toBe(1)
  expect(files[3]).not.toBe(files[0])
})

it.each([
  ['win32', 'EPERM', 6],
  ['win32', 'ENOSPC', 1],
  ['darwin', 'EACCES', 1],
  ['linux', 'EBUSY', 1]
] as const)(
  'surfaces persistent %s %s without losing the committed list',
  async (platform, code, attempts) => {
    vi.stubGlobal('process', { ...process, platform })
    vi.mocked(rename).mockClear().mockRejectedValue(locked(code))
    const todos = new ProjectTodos(new FileTodoRepository(root))
    await expect(todos.save('p', { ...initial, text: 'last edit' })).rejects.toMatchObject({ code })
    expect(rename).toHaveBeenCalledTimes(attempts)
    const dir = dirname(String(vi.mocked(rename).mock.calls[0]![1]))
    expect(await readdir(dir)).toEqual(['list.json'])
    expect(await reopen()).toMatchObject([{ text: 'initial', revision: 1 }])
  }
)
