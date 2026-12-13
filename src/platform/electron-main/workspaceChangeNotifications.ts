import { BrowserWindow } from 'electron'
import type { DiagramChange } from '../../contexts/canvas-diagram/application/CanvasDiagrams'
import { diagramChannels } from '../ipc/diagramChannels'
import { todoChannels } from '../ipc/todoChannels'
import { consoleLogger } from '../logging/ConsoleLogSink'

// A window can close between enumeration and send. A committed write still succeeded.
function publish(channel: string, change: unknown) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed() || window.webContents.isDestroyed()) continue
    try {
      window.webContents.send(channel, change)
    } catch {
      consoleLogger.warn({
        scope: 'workspace',
        operation: 'notifyChange',
        outcome: 'failure',
        details: { channel }
      })
    }
  }
}
export function notifyDiagramChange(change: DiagramChange) {
  publish(diagramChannels.changed, change)
}
export function notifyTodoChange(projectId: string) {
  publish(todoChannels.changed, projectId)
}
