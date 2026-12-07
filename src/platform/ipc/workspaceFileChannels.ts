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
  finishUnload: 'cleancode:finish-workspace-file-unload'
} as const

export interface WorkspaceFileWatchEvent {
  readonly id: string
  readonly changes: readonly WorkspaceFileChange[] | null
}

export interface WorkspaceFileExitApi {
  onPrepare(listener: () => Promise<boolean>): () => void
  prepare(): Promise<boolean>
  finishUnload(allow: boolean): Promise<void>
}
