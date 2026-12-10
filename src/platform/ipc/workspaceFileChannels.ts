import type { WorkspaceFileChange } from '../../contexts/project/application/dto/WorkspaceFiles'
import { createIpcError } from './IpcError'

export const workspaceGitChannels = {
  overview: 'cleancode:workspace-git-overview',
  history: 'cleancode:workspace-git-history',
  commitFiles: 'cleancode:workspace-git-commit-files',
  diff: 'cleancode:workspace-git-diff'
} as const

export function parseWorkspaceFileScope(command: Record<string, unknown>) {
  const { projectDirectory, workspaceId, gitBranch } = command
  if (
    typeof projectDirectory !== 'string' ||
    !projectDirectory.trim() ||
    projectDirectory.length > 4096 ||
    typeof workspaceId !== 'string' ||
    !workspaceId.trim() ||
    workspaceId.length > 512 ||
    (gitBranch !== undefined &&
      gitBranch !== null &&
      (typeof gitBranch !== 'string' || gitBranch.length > 4096))
  )
    throw createIpcError('INVALID_IPC_COMMAND', 'Invalid workspace file scope.')
  return { projectDirectory, workspaceId, ...(gitBranch === undefined ? {} : { gitBranch }) }
}

export const workspaceFileChannels = {
  watch: 'cleancode:watch-workspace-files',
  unwatch: 'cleancode:unwatch-workspace-files',
  changed: 'cleancode:workspace-files-changed',
  list: 'cleancode:list-workspace-files',
  search: 'cleancode:search-workspace-files',
  cancelSearch: 'cleancode:cancel-workspace-file-search',
  read: 'cleancode:read-workspace-file',
  save: 'cleancode:save-workspace-file',
  setDraftPending: 'cleancode:set-workspace-file-draft-pending',
  editingState: 'cleancode:workspace-file-editing-state',
  prepareExit: 'cleancode:prepare-workspace-file-exit',
  preparedExit: 'cleancode:workspace-file-exit-prepared',
  finishUnload: 'cleancode:finish-workspace-file-unload'
} as const

export interface WorkspaceFileWatchEvent {
  readonly id: string
  readonly changes: readonly WorkspaceFileChange[] | null
}

export interface WorkspaceFileExitApi {
  onEditingState(listener: (state: WorkspaceFileEditingState) => void): () => void
  onPrepare(listener: () => Promise<boolean>): () => void
  prepare(): Promise<boolean>
  finishUnload(allow: boolean): Promise<void>
}

export interface WorkspaceFileEditingState {
  readonly paused: boolean
  readonly timedOut: boolean
}
