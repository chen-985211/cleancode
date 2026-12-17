import { registerDiagramIpc } from '../../../../src/platform/electron-main/canvasDiagramIpcHandlers'
import type { IpcMainLike } from '../../../../src/platform/ipc/registerIpcHandler'
import { diagramChannels } from '../../../../src/platform/ipc/diagramChannels'

it('limits renderer changes to scoped movement and removal', async () => {
  const handlers = new Map<string, Parameters<IpcMainLike['handle']>[1]>()
  const service = { restore: vi.fn(), move: vi.fn(), remove: vi.fn() }
  registerDiagramIpc(
    {
      handle: (key, fn) => {
        handlers.set(key, fn)
      }
    },
    { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
    service
  )
  const scope = { projectId: 'p', workspaceId: 'w' }
  const target = { ...scope, id: 'diagram-' + crypto.randomUUID() }
  const previous = [{ ...target, revision: 1 }]
  service.restore.mockResolvedValue({ diagrams: [], previous, unreadableIds: [] })
  const move = { ...target, position: { x: 3, y: 5 } }
  for (const [channel, input] of [
    [diagramChannels.restore, {}],
    [diagramChannels.move, { ...target, position: { x: Infinity, y: 5 } }],
    [diagramChannels.remove, { ...scope, id: '../a' }],
    [diagramChannels.move, { ...move, nodes: [] }]
  ] as const) {
    expect(await handlers.get(channel)!({}, input)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_IPC_COMMAND' }
    })
  }
  for (const [key, input] of [
    ['restore', scope],
    ['move', move],
    ['remove', target]
  ] as const) {
    expect(await handlers.get(diagramChannels[key])!({}, input)).toMatchObject({
      ok: true,
      ...(key === 'restore' ? { value: { previous } } : {})
    })
    expect(service[key]).toHaveBeenCalledExactlyOnceWith(input)
  }
})
