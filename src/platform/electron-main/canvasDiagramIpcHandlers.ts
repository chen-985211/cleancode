import {
  isDiagramId,
  isDiagramPoint,
  type DiagramApi
} from '../../contexts/canvas-diagram/application/CanvasDiagrams'
import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import { diagramChannels } from '../ipc/diagramChannels'
import { createIpcError } from '../ipc/IpcError'
import type { Logger } from '../logging/Logger'

function invalid(): never {
  throw createIpcError('INVALID_IPC_COMMAND', 'Invalid canvas diagram command.')
}
function valid(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 512
}
export function registerDiagramIpc(
  ipcMain: IpcMainLike,
  logger: Logger,
  api: Pick<DiagramApi, 'restore' | 'move' | 'remove'>
) {
  for (const operation of ['restore', 'move', 'remove'] as const) {
    registerIpcHandler<unknown, unknown>({
      ipcMain,
      logger,
      scope: 'canvas-diagram',
      operation,
      channel: diagramChannels[operation],
      handler: async (value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
        const { projectId, workspaceId, id, position } = value as Record<string, unknown>
        const count = Object.keys(value).length
        if (!valid(projectId) || !valid(workspaceId)) return invalid()
        if (operation === 'restore')
          return count === 2 ? api.restore({ projectId, workspaceId }) : invalid()
        if (!isDiagramId(id)) return invalid()
        if (operation === 'remove')
          return count === 3 ? api.remove({ projectId, workspaceId, id }) : invalid()
        if (count !== 4 || !isDiagramPoint(position)) return invalid()
        return api.move({ projectId, workspaceId, id, position })
      }
    })
  }
}
