import { lazy, Suspense, useCallback } from 'react'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type { WorkspaceFileScope } from '../../../application/dto/WorkspaceFiles'
import type {
  WorkspaceGitApi,
  WorkspaceGitChange,
  WorkspaceGitOverview,
  WorkspaceGitSelection
} from '../../../application/dto/WorkspaceGit'
import { FileRequest, FileRequestContent } from './FileRequest'
import type { FileRequestResult } from './useFileRequest'

const WorkspaceGitPatch = lazy(() => import('./WorkspaceGitPatch'))

interface DiffProps {
  readonly api: WorkspaceGitApi
  readonly scope: WorkspaceFileScope
  readonly selection: WorkspaceGitSelection
}

export function WorkspaceGitDiff({
  overview,
  ...props
}: DiffProps & {
  readonly overview: FileRequestResult<WorkspaceGitOverview>
}) {
  const { t } = useI18n()
  const { comparison, change } = props.selection
  if (typeof comparison === 'object') return <DiffContent {...props} />
  return (
    <FileRequestContent kind="git" result={overview}>
      {(status) => {
        if (status.kind === 'non-repository')
          return <p className="workspace-files__notice">{t('workspaceGit.notRepository')}</p>
        const current = status[comparison].find((entry) => entry.path === change.path)
        return current ? (
          <DiffContent
            {...props}
            key={JSON.stringify([current.status, current.previousPath])}
            selection={{ comparison, change: current }}
          />
        ) : (
          <p className="workspace-files__notice">{t('workspaceGit.clean')}</p>
        )
      }}
    </FileRequestContent>
  )
}

function DiffContent({ api, scope, selection: { comparison, change } }: DiffProps) {
  const { t } = useI18n()
  const { path, status, previousPath } = change
  const load = useCallback(() => {
    const target: WorkspaceGitChange = { path, status, ...(previousPath && { previousPath }) }
    return api.diff({ ...scope, comparison, change: target })
  }, [api, scope, comparison, path, status, previousPath])
  return (
    <div className="workspace-git-diff">
      <FileRequest load={load} kind={typeof comparison === 'object' ? 'revision' : 'git'}>
        {(diff) =>
          diff.kind === 'patch' ? (
            <Suspense
              fallback={
                <p className="workspace-files__notice" role="status">
                  {t('workspaceFiles.loading')}
                </p>
              }
            >
              <WorkspaceGitPatch text={diff.text} path={path} />
            </Suspense>
          ) : (
            <p className="workspace-files__notice">
              {t(diff.kind === 'binary' ? 'workspaceGit.binary' : 'workspaceGit.tooLarge')}
            </p>
          )
        }
      </FileRequest>
    </div>
  )
}
