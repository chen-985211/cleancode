import { FileCanvasImageRepository } from '../../contexts/canvas-image/infrastructure/FileCanvasImageRepository'
import {
  CanvasImages,
  type CanvasImageApi,
  type ImageScope
} from '../../contexts/canvas-image/application/CanvasImages'
import {
  isImageId,
  isImagePoint,
  isRecord,
  validImageEdit,
  validImageSize
} from '../../contexts/canvas-image/domain/CanvasImage'
import { createIpcError } from '../ipc/IpcError'
import { canvasImageChannels } from '../ipc/canvasImageChannels'
import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import type { Logger } from '../logging/Logger'

function invalid(): never {
  throw createIpcError('INVALID_IPC_COMMAND', 'Invalid canvas image command.')
}
function scope(value: Record<string, unknown>): ImageScope {
  const { projectId, workspaceId } = value
  if (
    typeof projectId !== 'string' ||
    !projectId.trim() ||
    projectId.length > 512 ||
    typeof workspaceId !== 'string' ||
    !workspaceId.trim() ||
    workspaceId.length > 512
  )
    return invalid()
  return { projectId, workspaceId }
}
function target(value: Record<string, unknown>) {
  if (!isImageId(value.id)) return invalid()
  return { ...scope(value), id: value.id }
}
export function registerCanvasImages(ipcMain: IpcMainLike, logger: Logger, api: CanvasImageApi) {
  function handle(
    operation: keyof CanvasImageApi,
    run: (command: Record<string, unknown>) => Promise<unknown>
  ) {
    registerIpcHandler({
      ipcMain,
      logger,
      operation,
      scope: 'canvas-image',
      channel: canvasImageChannels[operation],
      handler: (command) => (isRecord(command) ? run(command) : invalid())
    })
  }
  handle('list', (value) => api.list(scope(value)))
  handle('restore', (value) => api.restore(scope(value)))
  handle('read', (value) => api.read(target(value)))
  handle('remove', (value) => api.remove(target(value)))
  handle('create', (value) => {
    const { width, height, scale, position, png } = value
    if (
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      !validImageSize(width, height) ||
      typeof png !== 'string' ||
      !png.startsWith('data:image/png;base64,iVBORw0KGgo') ||
      typeof scale !== 'number' ||
      !(scale > 0 && scale <= 1) ||
      !isImagePoint(position)
    )
      return invalid()
    return api.create({ ...target(value), width, height, scale, position, png })
  })
  handle('move', (value) =>
    isImagePoint(value.position)
      ? api.move({ ...target(value), position: value.position })
      : invalid()
  )
  handle('edit', (value) => {
    if (
      typeof value.revision !== 'number' ||
      !Number.isSafeInteger(value.revision) ||
      value.revision < 0 ||
      !validImageEdit(value.edit, 16384, 16384)
    )
      return invalid()
    return api.edit({ ...target(value), revision: value.revision, edit: value.edit })
  })
}

export function registerCanvasImageRuntime(
  ipcMain: IpcMainLike,
  logger: Logger,
  directory: string
) {
  const repository = new FileCanvasImageRepository(directory)
  const images = new CanvasImages(repository)
  registerCanvasImages(ipcMain, logger, images)
  return {
    listRegions: async (scope: ImageScope) =>
      (await images.list(scope)).map(({ position, scale, edit }) => ({
        position,
        size: { width: edit.crop.width * scale, height: edit.crop.height * scale }
      })),
    drain: () => repository.drain(),
    listIds: (scope: ImageScope) => images.listIds(scope)
  }
}
