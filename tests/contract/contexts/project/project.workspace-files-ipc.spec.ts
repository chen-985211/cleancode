import { FakeIpcMain } from '../../../support/fakeIpcMain'

const bridge = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn()
}))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: bridge.exposeInMainWorld },
  ipcRenderer: { invoke: bridge.invoke, on: vi.fn(), removeListener: vi.fn() },
  webUtils: { getPathForFile: vi.fn() }
}))
import '../../../../src/platform/electron-preload/preload'

const scope = { projectDirectory: '/work/project', workspaceId: 'linked' }

it('exposes only scoped listing, filename search and preview through the preload bridge', async () => {
  const api = bridge.exposeInMainWorld.mock.calls[0]?.[1].workspaceFiles
  expect(api).toBeDefined()
  const { registerWorkspaceFileHandlers } =
    await import('../../../../src/platform/electron-main/workspaceFileIpcHandlers')
  const ipc = new FakeIpcMain()
  const files = {
    list: vi.fn(async () => [{ path: 'hello.ts', kind: 'file' as const }]),
    search: vi.fn(async () => ({ paths: ['hello.ts'], truncated: false })),
    read: vi.fn(async () => ({ kind: 'text' as const, text: 'hello' }))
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
    text: 'hello'
  })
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
})
