import { useId, useState } from 'react'
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type { WorkspaceFileScope } from '../../../application/dto/WorkspaceFiles'
import type {
  WorkspaceGitApi,
  WorkspaceGitChange,
  WorkspaceGitOverview,
  WorkspaceGitSelection
} from '../../../application/dto/WorkspaceGit'
import { WorkspaceGitFiles } from './WorkspaceGitFiles'
import { WorkspaceGitHistory } from './WorkspaceGitHistory'
import { WorkspaceFileLayoutToggle, type WorkspaceFileLayout } from './WorkspaceFileLayoutToggle'

interface Props {
  readonly api: WorkspaceGitApi
  readonly overview: WorkspaceGitOverview
  readonly scope: WorkspaceFileScope
  readonly selected: WorkspaceGitSelection | null
  readonly onSelect: (selection: WorkspaceGitSelection) => void
}

export function WorkspaceGitSidebar({ api, scope, selected, onSelect, overview }: Props) {
  const { t } = useI18n()
  const [historyOpen, setHistoryOpen] = useState(true)
  const [changesLayout, setChangesLayout] = useState<WorkspaceFileLayout>('tree')
  const [historyLayout, setHistoryLayout] = useState<WorkspaceFileLayout>('list')
  const historyId = useId()
  if (overview.kind === 'non-repository')
    return <p className="workspace-files__notice">{t('workspaceGit.notRepository')}</p>

  function group(
    title: string,
    changes: readonly WorkspaceGitChange[],
    comparison: 'working' | 'staged'
  ) {
    return (
      <section aria-label={title}>
        <div className="workspace-git__section-bar">
          <h3 className="workspace-git__heading">
            {title}
            <span>{changes.length}</span>
          </h3>
          {changes.length > 0 && (
            <WorkspaceFileLayoutToggle layout={changesLayout} onChange={setChangesLayout} />
          )}
        </div>
        {changes.length ? (
          <WorkspaceGitFiles
            layout={changesLayout}
            changes={changes}
            comparison={comparison}
            selected={selected}
            onSelect={onSelect}
          />
        ) : (
          <p className="workspace-files__notice">{t('workspaceGit.clean')}</p>
        )}
      </section>
    )
  }
  return (
    <div className="workspace-git" data-history-open={historyOpen}>
      <div className="workspace-git__changes">
        {overview.staged.length > 0 && group(t('workspaceGit.staged'), overview.staged, 'staged')}
        {group(t('workspaceGit.changes'), overview.working, 'working')}
      </div>
      <section className="workspace-git__history" aria-label={t('workspaceGit.history')}>
        <div className="workspace-git__section-bar">
          <h3>
            <button
              type="button"
              className="workspace-file-row workspace-git__heading"
              aria-expanded={historyOpen}
              aria-controls={historyId}
              onClick={() => setHistoryOpen((open) => !open)}
            >
              <CaretDownIcon className="workspace-file-row__caret" size={13} aria-hidden="true" />
              {t('workspaceGit.history')}
            </button>
          </h3>
          {overview.head && historyOpen && (
            <WorkspaceFileLayoutToggle layout={historyLayout} onChange={setHistoryLayout} />
          )}
        </div>
        <div className="workspace-git__commits" id={historyId} hidden={!historyOpen}>
          {overview.head ? (
            <WorkspaceGitHistory
              layout={historyLayout}
              key={overview.head}
              api={api}
              scope={scope}
              head={overview.head}
              branch={overview.branch}
              selected={selected}
              onSelect={onSelect}
            />
          ) : (
            <p className="workspace-files__notice">{t('workspaceGit.noHistory')}</p>
          )}
        </div>
      </section>
    </div>
  )
}
