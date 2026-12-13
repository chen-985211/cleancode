import { notifyDiagramChange } from './workspaceChangeNotifications'
import {
  CanvasDiagrams,
  type DiagramScope
} from '../../contexts/canvas-diagram/application/CanvasDiagrams'
import { FileDiagramRepository } from '../../contexts/canvas-diagram/infrastructure/FileDiagramRepository'
import type { AgentDiagramToolPort } from '../../contexts/agent/application/ports/AgentDiagramToolPort'
import type { IpcMainLike } from '../ipc/registerIpcHandler'
import type { Logger } from '../logging/Logger'
import { registerDiagramIpc } from './canvasDiagramIpcHandlers'
import { registerCanvasImageRuntime } from './canvasImageIpcHandlers'

export function registerCanvasAssets(ipcMain: IpcMainLike, logger: Logger, directory: string) {
  const images = registerCanvasImageRuntime(ipcMain, logger, directory)
  const repository = new FileDiagramRepository(directory)
  const diagrams = new CanvasDiagrams(repository, notifyDiagramChange)
  registerDiagramIpc(ipcMain, logger, diagrams)
  const tools: AgentDiagramToolPort = {
    restore: (scope) => diagrams.restore(scope),
    read: (target) => diagrams.read(target),
    update: (scope, change, permission) => diagrams.update(scope, change, permission),
    create: async (scope, author, content, regions, permission) =>
      diagrams.create(
        scope,
        author,
        content,
        [...regions, ...(await images.listRegions(scope))],
        permission
      )
  }
  return {
    tools,
    listImageIds: images.listIds,
    listDiagramIds: async (scope: DiagramScope) => {
      const result = await diagrams.restore(scope)
      return [...result.diagrams.map((d) => d.id), ...result.unreadableIds]
    },
    drain: () => Promise.all([repository.drain(), images.drain()])
  }
}
