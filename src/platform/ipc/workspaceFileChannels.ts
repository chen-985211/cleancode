import type { WorkspaceFileChange } from '../../contexts/project/application/dto/WorkspaceFiles'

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
