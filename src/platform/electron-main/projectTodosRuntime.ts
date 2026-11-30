import {
  parseTodoImageData,
  ProjectTodos,
  type TodoAttachmentSelection,
  type TodoImage
} from '../../contexts/todo/application/ProjectTodos'
import {
  httpLink,
  isTodoDraft,
  isTodoGroupOrder,
  isTodoId,
  type TodoDraft
} from '../../contexts/todo/domain/ProjectTodoList'
import { TodoTools } from '../../contexts/todo/application/TodoTools'
import { FileTodoRepository } from '../../contexts/todo/infrastructure/FileTodoRepository'
import { createIpcError } from '../ipc/IpcError'
import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import { todoChannels } from '../ipc/todoChannels'
import type { Logger } from '../logging/Logger'
const invalid = (): never => {
  throw createIpcError('INVALID_IPC_COMMAND', 'Invalid to-do command.')
}
function project(value: unknown): string {
  return typeof value === 'string' && value.trim() && value.length <= 512 ? value : invalid()
}
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function draftHistory(value: unknown, ids: Set<string>): TodoDraft[] | undefined {
  if (value === undefined) return
  if (
    !Array.isArray(value) ||
    !value.every(isTodoDraft) ||
    value.some((row) => !ids.has(row.id)) ||
    new Set(value.map((row) => row.id)).size !== value.length
  )
    return invalid()
  return value
}
function isImage(value: unknown): value is TodoImage {
  const image = record(value)
  return isTodoId(image.id) && !!parseTodoImageData(image.data)
}
function attachment(value: unknown): TodoAttachmentSelection | undefined {
  if (value === undefined) return
  const { kind, id, url } = record(value)
  if (kind === 'image' && isTodoId(id)) return { kind, id }
  if (kind === 'link' && typeof url === 'string' && httpLink(url)) return { kind, url }
  return invalid()
}
interface TodoIpcMain extends IpcMainLike {
  on(
    channel: string,
    listener: (event: { returnValue: unknown }, command?: unknown) => void
  ): unknown
}

export function registerProjectTodos(
  directory: string,
  ipcMain: TodoIpcMain,
  logger: Logger,
  changed?: (projectId: string) => void
) {
  const repository = new FileTodoRepository(directory, changed)
  const todos = new ProjectTodos(repository)
  const base = { ipcMain, logger, scope: 'todo' }
  registerIpcHandler({
    ...base,
    channel: todoChannels.drain,
    operation: 'finishTodoWritesBeforeUnload',
    ipcMain: {
      handle(channel, handle) {
        ipcMain.on(channel, (event, command) => {
          void handle(event, command).then((result) => {
            event.returnValue = result
          })
        })
      }
    },
    handler: async (command) => {
      if (command !== undefined) return invalid()
      await repository.drain()
      return true
    }
  })
  registerIpcHandler({
    ...base,
    channel: todoChannels.list,
    operation: 'listTodos',
    handler: (value) => todos.list(project(value))
  })
  registerIpcHandler({
    ...base,
    channel: todoChannels.prepareForAgent,
    operation: 'prepareTodoForAgent',
    handler: (value) => {
      const { projectId, id, selection, pngImages = [] } = record(value)
      if (!isTodoId(id)) return invalid()
      if (
        !Array.isArray(pngImages) ||
        !pngImages.every(
          (image) => isImage(image) && image.data.startsWith('data:image/png;base64,iVBORw0KGgo')
        )
      )
        return invalid()
      return todos.prepareForAgent(project(projectId), id, pngImages, attachment(selection))
    }
  })
  registerIpcHandler({
    ...base,
    channel: todoChannels.image,
    operation: 'readTodoImage',
    handler: (value) => {
      const { projectId, id } = record(value)
      if (!isTodoId(id)) return invalid()
      return todos.image(project(projectId), id)
    }
  })
  registerIpcHandler({
    ...base,
    channel: todoChannels.save,
    operation: 'saveTodo',
    handler: (value) => {
      const command = record(value)
      const { projectId, images = [], orders = [] } = command
      if ('draft' in command === 'drafts' in command) return invalid()
      const drafts = 'draft' in command ? [command.draft] : command.drafts
      if (
        !Array.isArray(orders) ||
        !orders.every(isTodoGroupOrder) ||
        new Set(orders.map((order) => order.status)).size !== orders.length
      )
        return invalid()
      if (
        !Array.isArray(drafts) ||
        (!drafts.length && !orders.length) ||
        !drafts.every(isTodoDraft)
      )
        return invalid()
      const ids = new Set(drafts.map((draft) => draft.id))
      if (ids.size !== drafts.length) return invalid()
      const referenced = new Set(drafts.flatMap((draft) => draft.images))
      if (
        !Array.isArray(images) ||
        !images.every(isImage) ||
        !images.every((image) => referenced.has(image.id))
      )
        return invalid()
      return todos.save(
        project(projectId),
        drafts,
        images,
        orders,
        draftHistory(command.bases, ids),
        draftHistory(command.preceding, ids)
      )
    }
  })
  return { tools: new TodoTools(repository), drain: () => repository.drain() }
}
