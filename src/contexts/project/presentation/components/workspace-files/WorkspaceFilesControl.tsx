import type { WorkspaceSourceLocation } from './workspaceSourceLocation'
import {
  useImperativeHandle,
  type Ref,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { FilesIcon } from '@phosphor-icons/react/dist/csr/Files'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type { ProjectSnapshot } from '../../../application/dto/ProjectSnapshot'
import type { WorkspaceFilesApi } from '../../../application/dto/WorkspaceFiles'
import type { WorkspaceGitApi } from '../../../application/dto/WorkspaceGit'
import { pendingWorkspaceFileDocuments } from './WorkspaceFileDocument'
import {
  WorkspaceFilesPanel,
  type WorkspaceFileTabs,
  type WorkspaceFilesPanelLayout
} from './WorkspaceFilesPanel'
import { useWorkspaceFilesSize } from './useWorkspaceFilesSize'
import '../../styles/workspace-files.css'
import '../../styles/workspace-git.css'

export interface WorkspaceFilesTarget {
  open(location: WorkspaceSourceLocation): void
}
export function WorkspaceFilesControl({
  ref,
  api,
  gitApi,
  project,
  workspace,
  minimumCanvasWidth,
  onPanelLayoutChange
}: {
  readonly ref?: Ref<WorkspaceFilesTarget>
  readonly api: WorkspaceFilesApi
  readonly gitApi?: WorkspaceGitApi
  readonly project: ProjectSnapshot
  readonly workspace: ProjectSnapshot['workspaces'][number]
  readonly minimumCanvasWidth?: number
  readonly onPanelLayoutChange?: (layout: WorkspaceFilesPanelLayout | null) => void
}) {
  const { t } = useI18n()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<WorkspaceFilesTarget & { close: () => void }>(null)
  const [host, setHost] = useState<Element | null>(null)
  const [tabsByWorkspace] = useState(() => new Map<string, WorkspaceFileTabs>())
  const workspaceKey = JSON.stringify([
    project.id,
    project.directory,
    workspace.workspaceId,
    workspace.directory,
    workspace.gitBranch
  ])
  const rememberTabs = useCallback(
    (snapshot: WorkspaceFileTabs) => {
      if (snapshot.tabs.length || snapshot.sourceModes.markdown || snapshot.sourceModes.svg)
        tabsByWorkspace.set(workspaceKey, snapshot)
      else tabsByWorkspace.delete(workspaceKey)
    },
    [tabsByWorkspace, workspaceKey]
  )
  const size = useWorkspaceFilesSize(host, minimumCanvasWidth)
  const scope = useMemo(
    () => ({
      projectDirectory: project.directory,
      workspaceId: workspace.workspaceId,
      gitBranch: workspace.gitBranch
    }),
    [project.directory, workspace.workspaceId, workspace.gitBranch]
  )
  useLayoutEffect(() => {
    for (const doc of pendingWorkspaceFileDocuments(api, scope)) doc.resume()
    return () => {
      for (const doc of pendingWorkspaceFileDocuments(api, scope)) doc.suspend()
    }
  }, [api, scope])
  const pending = useRef<{ key: string; location: WorkspaceSourceLocation } | null>(null)
  useLayoutEffect(() => {
    const request = pending.current
    pending.current = null
    if (host && request?.key === workspaceKey) panel.current?.open(request.location)
  }, [host, workspaceKey])
  useImperativeHandle(
    ref,
    () => ({
      open(location) {
        if (panel.current) return panel.current.open({ ...location })
        pending.current = { key: workspaceKey, location: { ...location } }
        setHost(trigger.current?.closest('.app-shell') ?? null)
      }
    }),
    [workspaceKey]
  )
  const close = () => {
    setHost(null)
    trigger.current?.focus({ preventScroll: true })
  }
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="workspace-files-trigger"
        aria-expanded={Boolean(host)}
        aria-controls={host ? 'workspace-files-panel' : undefined}
        title={t('workspaceFiles.title')}
        onClick={(event) =>
          host ? panel.current?.close() : setHost(event.currentTarget.closest('.app-shell'))
        }
      >
        <FilesIcon size={15} aria-hidden="true" />
        {t('workspaceFiles.button')}
      </button>
      {host &&
        createPortal(
          <WorkspaceFilesPanel
            ref={panel}
            key={workspaceKey}
            initialTabs={tabsByWorkspace.get(workspaceKey)}
            onTabsChange={rememberTabs}
            api={api}
            gitApi={gitApi}
            scope={scope}
            size={size}
            workspaceName={
              workspace.directory.split(/[/\\]/).filter(Boolean).at(-1) ?? project.name
            }
            onClose={close}
            onPanelLayoutChange={onPanelLayoutChange}
          />,
          host
        )}
    </>
  )
}
