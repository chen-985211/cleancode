import { registerCanvasImages } from '../../../../src/platform/electron-main/canvasImageIpcHandlers'
import { canvasImageChannels } from '../../../../src/platform/ipc/canvasImageChannels'
import type { IpcMainLike } from '../../../../src/platform/ipc/registerIpcHandler'
import type { CanvasImageApi } from '../../../../src/contexts/canvas-image/application/CanvasImages'

it('passes scoped image requests and rejects invalid targets before accessing storage', async () => {
  const handlers = new Map<string, Parameters<IpcMainLike['handle']>[1]>()
  const api: CanvasImageApi = {
    list: vi.fn(async () => []),
    restore: vi.fn(async () => ({ images: [], unreadableIds: ['damaged'] })),
    read: vi.fn(),
    create: vi.fn(),
    move: vi.fn(),
    remove: vi.fn(),
    edit: vi.fn()
  }
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  registerCanvasImages(
    {
      handle: (key, fn) => {
        handlers.set(key, fn)
      }
    },
    logger,
    api
  )
  const scope = { projectId: 'one', workspaceId: 'default' }
  expect(await handlers.get(canvasImageChannels.list)!({}, scope)).toMatchObject({
    ok: true,
    value: []
  })
  expect(api.list).toHaveBeenCalledWith(scope)
  expect(await handlers.get(canvasImageChannels.restore)!({}, scope)).toMatchObject({
    ok: true,
    value: { images: [], unreadableIds: ['damaged'] }
  })
  expect(api.restore).toHaveBeenCalledWith(scope)
  const target = { ...scope, id: crypto.randomUUID() }
  expect(await handlers.get(canvasImageChannels.remove)!({}, target)).toMatchObject({ ok: true })
  expect(api.remove).toHaveBeenCalledExactlyOnceWith(target)
  for (const [channel, command] of [
    [canvasImageChannels.read, { ...scope, id: '../image' }],
    [canvasImageChannels.remove, { ...scope, id: '../image' }],
    [
      canvasImageChannels.move,
      { ...scope, id: crypto.randomUUID(), position: { x: Infinity, y: 0 } }
    ],
    [canvasImageChannels.create, {}],
    [canvasImageChannels.edit, { ...scope, id: crypto.randomUUID(), revision: -2, edit: {} }]
  ] as const) {
    expect(await handlers.get(channel)!({}, command)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_IPC_COMMAND' }
    })
  }
  for (const operation of [api.read, api.move, api.create, api.edit])
    expect(operation).not.toHaveBeenCalled()
  expect(api.remove).toHaveBeenCalledTimes(1)
})
