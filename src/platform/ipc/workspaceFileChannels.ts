import type { WorkspaceFileChange } from '../../contexts/project/application/dto/WorkspaceFiles'

export const workspaceFileChannels = {
  watch: 'cleancode:watch-workspace-files',
  unwatch: 'cleancode:unwatch-workspace-files',
  changed: 'cleancode:workspace-files-changed',
  list: 'cleancode:list-workspace-files',
  search: 'cleancode:search-workspace-files',
  read: 'cleancode:read-workspace-file',
  save: 'cleancode:save-workspace-file'
} as const

export interface WorkspaceFileWatchEvent {
  readonly id: string
  readonly changes: readonly WorkspaceFileChange[] | null
}
