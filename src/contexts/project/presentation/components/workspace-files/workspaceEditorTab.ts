import type { WorkspaceGitSelection } from '../../../application/dto/WorkspaceGit'

export type WorkspaceEditorTab = string | WorkspaceGitSelection

export function editorTabPath(tab: WorkspaceEditorTab): string {
  return typeof tab === 'string' ? tab : tab.change.path
}

export function editorTabId(tab: WorkspaceEditorTab): string {
  if (typeof tab === 'string') return 'file:' + tab
  const revision = typeof tab.comparison === 'string' ? tab.comparison : tab.comparison.commit
  return revision + ':' + tab.change.path
}
