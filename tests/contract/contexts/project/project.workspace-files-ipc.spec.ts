import { FakeIpcMain } from '../../../support/fakeIpcMain'
import type { WorkspaceGitOverview } from '../../../../src/contexts/project/application/dto/WorkspaceGit'
import { EventEmitter } from 'node:events'
import type {
  WorkspaceFileChangeListener,
  WorkspaceFilesApi
} from '../../../../src/contexts/project/application/dto/WorkspaceFiles'
import { workspaceFileChannels } from '../../../../src/platform/ipc/workspaceFileChannels'
import type { WorkspaceFileSearch } from '../../../../src/contexts/project/application/dto/WorkspaceFiles'
import { createDeferred } from '../../../fixtures/deferred'

const bridge = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  sendSync: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: bridge.exposeInMainWorld },
  ipcRenderer: {
    invoke: bridge.invoke,
    sendSync: bridge.sendSync,
    on: bridge.on,
    removeListener: bridge.removeListener
  },
  webUtils: { getPathForFile: vi.fn() }
}))
import '../../../../src/platform/electron-preload/preload'

const scope = { projectDirectory: '/work/project', workspaceId: 'linked', gitBranch: 'feature' }
const unusedGitQueries = {
  overview: vi.fn(),
  history: vi.fn(),
  commitFiles: vi.fn(),
  diff: vi.fn()
}

it('exposes read-only Git queries for the selected workspace and validates paths and revisions', async () => {
  const api = bridge.exposeInMainWorld.mock.calls[0]?.[1].workspaceGit
  expect(api).toBeDefined()
  const { registerWorkspaceGitHandlers } =
    await import('../../../../src/platform/electron-main/workspaceGitIpcHandlers')
  const ipc = new FakeIpcMain()
  const git = {
    overview: vi.fn(async (): Promise<WorkspaceGitOverview> => ({ kind: 'non-repository' })),
    history: vi.fn(async () => ({ commits: [], more: false })),
    commitFiles: vi.fn(async () => []),
    diff: vi.fn(async () => ({ kind: 'patch' as const, text: '' }))
  }
  registerWorkspaceGitHandlers(
    ipc,
    { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    git
  )
  bridge.invoke.mockImplementation((channel, command) => ipc.invoke(channel, command))
  const commit = 'a'.repeat(40)
  const originMain = 'b'.repeat(40)
  const comparison = { id: originMain, shared: [commit], shallow: false }
  const target = { ...scope, comparison: { commit }, change: { path: 'src/a.ts', status: 'M' } }
  await expect(api.overview(scope)).resolves.toEqual({ kind: 'non-repository' })
  const tracked = {
    kind: 'repository' as const,
    head: commit,
    branch: scope.gitBranch,
    staged: [],
    working: [],
    upstream: { name: 'origin/feature', id: commit },
    originMain
  }
  git.overview.mockResolvedValueOnce(tracked)
  await expect(api.overview(scope)).resolves.toEqual(tracked)
  await api.history({ ...scope, head: commit, skip: 0 })
  await api.commitFiles({ ...scope, commit })
  await api.diff(target)
  expect(git.overview).toHaveBeenCalledWith(scope)
  expect(git.history).toHaveBeenCalledWith({ ...scope, head: commit, skip: 0 })
  const pinned = { ...scope, head: commit, skip: 0, originMain }
  const page = { commits: [], more: false, originMain: comparison }
  git.history.mockResolvedValueOnce(page)
  await expect(api.history(pinned)).resolves.toEqual(page)
  expect(git.history).toHaveBeenLastCalledWith(pinned)
  for (const invalid of ['origin/main', '--all', 'abc', null, {}]) {
    await expect(api.history({ ...pinned, originMain: invalid })).rejects.toMatchObject({
      code: 'INVALID_IPC_COMMAND'
    })
  }
  expect(git.history).toHaveBeenCalledTimes(2)
  expect(git.commitFiles).toHaveBeenCalledWith({ ...scope, commit })
  expect(git.diff).toHaveBeenCalledWith(target)
  for (const path of ['../other', '.git/HEAD', '/outside']) {
    await expect(api.diff({ ...target, change: { path, status: 'M' } })).rejects.toMatchObject({
      code: 'INVALID_IPC_COMMAND'
    })
  }
  await expect(api.commitFiles({ ...scope, commit: 'HEAD' })).rejects.toMatchObject({
    code: 'INVALID_IPC_COMMAND'
  })
  await expect(api.history({ ...scope, head: commit, skip: -1 })).rejects.toMatchObject({
    code: 'INVALID_IPC_COMMAND'
  })
  expect(git.diff).toHaveBeenCalledTimes(1)
})

it('exposes scoped browsing and version-checked saves through the preload bridge', async () => {
  const api = bridge.exposeInMainWorld.mock.calls[0]?.[1].workspaceFiles
  expect(api).toBeDefined()
  const { registerWorkspaceFileHandlers } =
    await import('../../../../src/platform/electron-main/workspaceFileIpcHandlers')
  const sender = new EventEmitter()
  const ipc = Object.assign(new FakeIpcMain(() => ({ sender })), { on: vi.fn() })
  const files = {
    ...unusedGitQueries,
    watch: vi.fn(),
    list: vi.fn(async () => [{ path: 'hello.ts', kind: 'file' as const }]),
    search: vi.fn(async () => ({ paths: ['hello.ts'], truncated: false })),
    read: vi.fn<WorkspaceFilesApi['read']>(async () => ({
      kind: 'text',
      text: 'hello',
      revision: 'a'.repeat(64)
    })),
    save: vi.fn(async () => ({ kind: 'saved' as const, revision: 'b'.repeat(64) }))
  }
  registerWorkspaceFileHandlers(
    ipc,
    { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    files
  )
  bridge.invoke.mockImplementation((channel, command) => ipc.invoke(channel, command))

  await expect(api.list({ ...scope, path: '' })).resolves.toEqual([
    { path: 'hello.ts', kind: 'file' }
  ])
  await expect(api.search({ ...scope, query: 'hel' })).resolves.toEqual({
    paths: ['hello.ts'],
    truncated: false
  })
  await expect(api.read({ ...scope, path: 'hello.ts' })).resolves.toEqual({
    kind: 'text',
    text: 'hello',
    revision: 'a'.repeat(64)
  })
  const edit = { ...scope, path: 'hello.ts', expectedRevision: 'a'.repeat(64), text: 'changed' }
  await expect(api.save(edit)).resolves.toEqual({ kind: 'saved', revision: 'b'.repeat(64) })
  expect(files.save).toHaveBeenCalledWith(edit)
  for (const change of [
    { expectedRevision: '' },
    { text: 123 },
    { path: '../outside' },
    { gitBranch: undefined },
    { gitBranch: null, detachedHead: 'short' },
    { gitBranch: 'feature', detachedHead: 'a'.repeat(40) }
  ]) {
    await expect(api.save({ ...edit, ...change })).rejects.toMatchObject({
      code: 'INVALID_IPC_COMMAND'
    })
  }
  expect(files.save).toHaveBeenCalledOnce()
  const detachedEdit = { ...edit, gitBranch: null, detachedHead: 'a'.repeat(40) }
  await api.save(detachedEdit)
  expect(files.save).toHaveBeenLastCalledWith(detachedEdit)
  expect(files.read).toHaveBeenCalledWith({ ...scope, path: 'hello.ts' })
  for (const path of ['', '../outside', '/absolute', 'C:/outside', 'dir/../file', 'dir\\file']) {
    await expect(api.read({ ...scope, path })).rejects.toMatchObject({
      code: 'INVALID_IPC_COMMAND'
    })
  }
  await expect(api.list({ ...scope, workspaceId: '', path: '' })).rejects.toMatchObject({
    code: 'INVALID_IPC_COMMAND'
  })
  await expect(api.search({ ...scope, query: ' ' })).rejects.toMatchObject({
    code: 'INVALID_IPC_COMMAND'
  })
  expect(files.read).toHaveBeenCalledTimes(1)
  const bytes = new TextEncoder().encode('%PDF-1.7').buffer
  files.read.mockResolvedValueOnce({
    kind: 'media',
    bytes,
    mimeType: 'application/pdf',
    revision: 'b'.repeat(64)
  })
  const media = await api.read({ ...scope, path: 'report.pdf' })
  expect(media).toMatchObject({ kind: 'media', mimeType: 'application/pdf' })
  expect(new Uint8Array(media.bytes)).toEqual(new Uint8Array(bytes))
})

it('registers draft transitions synchronously and acknowledges each exit request with its original id', async () => {
  const api = bridge.exposeInMainWorld.mock.calls[0]?.[1]
  const target = { ...scope, path: 'notes' }
  bridge.sendSync.mockReturnValue({ ok: true, value: true })
  expect(api.workspaceFiles.setDraftPending(target, true)).toBe(true)
  expect(bridge.sendSync).toHaveBeenCalledWith(workspaceFileChannels.setDraftPending, {
    ...target,
    pending: true
  })
  const events = new EventEmitter()
  bridge.on.mockImplementation((name, fn) => events.on(name, fn))
  bridge.removeListener.mockImplementation((name, fn) => events.off(name, fn))
  bridge.invoke.mockResolvedValue({ ok: true, value: undefined })
  const prepare = vi.fn().mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(true)
  const stop = api.workspaceFileExit.onPrepare(prepare)
  events.emit(workspaceFileChannels.prepareExit, {}, 'first')
  events.emit(workspaceFileChannels.prepareExit, {}, 'retry')
  await vi.waitFor(() => {
    expect(bridge.invoke).toHaveBeenCalledWith(workspaceFileChannels.preparedExit, {
      id: 'first',
      allow: false
    })
    expect(bridge.invoke).toHaveBeenCalledWith(workspaceFileChannels.preparedExit, {
      id: 'retry',
      allow: true
    })
  })
  stop()
  expect(events.listenerCount(workspaceFileChannels.prepareExit)).toBe(0)
})

it('stops only the owning window search on replacement, cancellation or navigation', async () => {
  const { registerWorkspaceFileHandlers } =
    await import('../../../../src/platform/electron-main/workspaceFileIpcHandlers')
  const first = new EventEmitter(),
    second = new EventEmitter()
  const ipc = Object.assign(new FakeIpcMain(), { on: vi.fn() })
  const gate = createDeferred<void>()
  const signals = new Map<string, AbortSignal>()
  const search = async (target: WorkspaceFileSearch, signal?: AbortSignal) => {
    signals.set(target.query, signal!)
    await gate.promise
    return { paths: [], truncated: false }
  }
  registerWorkspaceFileHandlers(
    ipc,
    { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    { ...unusedGitQueries, search, list: vi.fn(), watch: vi.fn(), read: vi.fn(), save: vi.fn() }
  )
  const start = (query: string, sender: EventEmitter) =>
    ipc.invoke(workspaceFileChannels.search, { ...scope, query, requestId: query }, { sender })
  const cancel = (id: string, sender: EventEmitter) =>
    ipc.invoke(workspaceFileChannels.cancelSearch, id, { sender })
  const messages = [start('first', first), start('other window', second), start('second', first)]
  try {
    expect(signals.get('first')?.aborted).toBe(true)
    await cancel('first', first)
    await cancel('second', second)
    expect(signals.get('second')?.aborted).toBe(false)
    await cancel('second', first)
    expect(signals.get('second')?.aborted).toBe(true)
    expect(signals.get('other window')?.aborted).toBe(false)
    second.emit('did-navigate')
    expect(signals.get('other window')?.aborted).toBe(true)
  } finally {
    gate.resolve()
    await Promise.all(messages)
  }
  expect(first.listenerCount('destroyed')).toBe(0)
  expect(second.listenerCount('did-navigate')).toBe(0)
})

it('routes file notifications to their owning subscription and releases replaced, stopped and reloaded watches', async () => {
  const events = new EventEmitter()
  bridge.on.mockImplementation((name, fn) => events.on(name, fn))
  bridge.removeListener.mockImplementation((name, fn) => events.off(name, fn))
  const sender = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send: (name: string, payload: unknown) => events.emit(name, {}, payload)
  })
  const ipc = Object.assign(new FakeIpcMain(() => ({ sender })), { on: vi.fn() })
  const subscriptions: WorkspaceFileChangeListener[] = []
  const releases = [vi.fn(), vi.fn(), vi.fn()]
  let finishFirst!: (stop: () => void) => void
  const watch = vi.fn(async (_scope, notify: WorkspaceFileChangeListener) => {
    subscriptions.push(notify)
    return subscriptions.length === 1
      ? new Promise<() => void>((resolve) => {
          finishFirst = resolve
        })
      : releases[subscriptions.length - 1]!
  })
  const { registerWorkspaceFileHandlers } =
    await import('../../../../src/platform/electron-main/workspaceFileIpcHandlers')
  registerWorkspaceFileHandlers(
    ipc,
    { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    { ...unusedGitQueries, list: vi.fn(), search: vi.fn(), read: vi.fn(), save: vi.fn(), watch }
  )
  bridge.invoke.mockImplementation((channel, command) => ipc.invoke(channel, command))
  const api = bridge.exposeInMainWorld.mock.calls[0]?.[1].workspaceFiles
  const oldListener = vi.fn(),
    currentListener = vi.fn()
  const first = api.watch(scope, oldListener)
  await vi.waitFor(() => expect(watch).toHaveBeenCalledTimes(1))
  const stopCurrent = await api.watch(scope, currentListener)
  finishFirst(releases[0]!)
  const stopOld = await first
  await stopOld()
  const changes = [{ path: 'file.ts', kind: 'content' }] as const
  subscriptions[0]!(changes)
  subscriptions[1]!(changes)
  expect(oldListener).not.toHaveBeenCalled()
  expect(currentListener).toHaveBeenCalledExactlyOnceWith(changes)
  expect(releases[0]).toHaveBeenCalledOnce()
  expect(releases[1]).not.toHaveBeenCalled()
  await stopCurrent()
  expect(releases[1]).toHaveBeenCalledOnce()
  expect(events.listenerCount(workspaceFileChannels.changed)).toBe(0)
  await api.watch(scope, vi.fn())
  sender.emit('did-navigate')
  expect(releases[2]).toHaveBeenCalledOnce()
  await expect(
    ipc.invoke(workspaceFileChannels.watch, { id: '', ...scope })
  ).resolves.toMatchObject({ ok: false, error: { code: 'INVALID_IPC_COMMAND' } })
})
