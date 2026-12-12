import { isWorkspaceFilePath } from '../../contexts/project/application/dto/WorkspaceFiles'
import {
  isGitObjectId,
  isWorkspaceGitStatus,
  type WorkspaceGitApi
} from '../../contexts/project/application/dto/WorkspaceGit'
import { createIpcError } from '../ipc/IpcError'
import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import { parseWorkspaceFileScope, workspaceGitChannels } from '../ipc/workspaceFileChannels'
import type { Logger } from '../logging/Logger'

function invalid(): never {
  throw createIpcError('INVALID_IPC_COMMAND', 'Invalid workspace Git query.')
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}

function oid(value: unknown) {
  return isGitObjectId(value) ? value : invalid()
}

export function registerWorkspaceGitHandlers(
  ipcMain: IpcMainLike,
  logger: Logger,
  git: WorkspaceGitApi
) {
  for (const operation of ['overview', 'history', 'commitFiles', 'diff'] as const) {
    registerIpcHandler<unknown, unknown>({
      ipcMain,
      logger,
      operation,
      scope: 'project.git',
      channel: workspaceGitChannels[operation],
      handler: (command) => {
        const input = record(command)
        const scope = parseWorkspaceFileScope(input)
        if (operation === 'overview') return git.overview(scope)
        if (operation === 'history') {
          const { skip, originMain } = input
          if (typeof skip !== 'number' || !Number.isSafeInteger(skip) || skip < 0) return invalid()
          return git.history({
            ...scope,
            head: oid(input.head),
            skip,
            ...(originMain === undefined ? {} : { originMain: oid(originMain) })
          })
        }
        if (operation === 'commitFiles')
          return git.commitFiles({ ...scope, commit: oid(input.commit) })
        const { path, previousPath, status } = record(input.change)
        if (
          !isWorkspaceFilePath(path) ||
          !isWorkspaceGitStatus(status) ||
          (previousPath !== undefined &&
            (!isWorkspaceFilePath(previousPath) || (status !== 'R' && status !== 'C')))
        )
          return invalid()
        const comparison =
          input.comparison === 'working' || input.comparison === 'staged'
            ? input.comparison
            : { commit: oid(record(input.comparison).commit) }
        return git.diff({
          ...scope,
          comparison,
          change: { path, status, ...(previousPath === undefined ? {} : { previousPath }) }
        })
      }
    })
  }
}
