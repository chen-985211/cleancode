import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { RightPanelResizeHandle } from '../../../../../presentation/shared/components/RightPanelResizeHandle'
import type { WorkspaceFileScope } from '../../../application/dto/WorkspaceFiles'
import type {
  WorkspaceGitApi,
  WorkspaceGitChange,
  WorkspaceGitOverview,
  WorkspaceGitSelection
} from '../../../application/dto/WorkspaceGit'
import { useProjectDisclosureMotion } from '../../motion/useProjectDisclosureMotion'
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

const defaultHistoryRatio = 0.5
const minimumSectionHeight = 64

function HistorySection({
  id,
  height,
  open,
  children
}: {
  readonly id: string
  readonly height: number
  readonly open: boolean
  readonly children: ReactNode
}) {
  const { t } = useI18n()
  const historyRef = useProjectDisclosureMotion(open)
  return (
    <section
      ref={historyRef}
      className="workspace-git__history"
      id={id}
      aria-label={t('workspaceGit.history')}
      style={{ '--history-height': height + 'px' } as CSSProperties}
    >
      {children}
    </section>
  )
}

export function WorkspaceGitSidebar({ api, scope, selected, onSelect, overview }: Props) {
  const { t } = useI18n()
  const [historyOpen, setHistoryOpen] = useState(true)
  const [historyRatio, setHistoryRatio] = useState(defaultHistoryRatio)
  const [sidebarHeight, setSidebarHeight] = useState(0)
  const sidebar = useRef<HTMLDivElement>(null)
  const [changesLayout, setChangesLayout] = useState<WorkspaceFileLayout>('tree')
  const [historyLayout, setHistoryLayout] = useState<WorkspaceFileLayout>('list')
  const historyId = useId()
  useLayoutEffect(() => {
    const element = sidebar.current
    if (!element) return
    const measure = () => setSidebarHeight(element.clientHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [overview.kind])

  if (overview.kind === 'non-repository')
    return <p className="workspace-files__notice">{t('workspaceGit.notRepository')}</p>

  const minHeight = Math.min(minimumSectionHeight, Math.floor(sidebarHeight / 2))
  const maxHeight = sidebarHeight - minHeight
  const historyHeight = Math.min(
    maxHeight,
    Math.max(minHeight, Math.round(sidebarHeight * historyRatio))
  )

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
    <div className="workspace-git" ref={sidebar}>
      <div className="workspace-git__changes">
        {overview.staged.length > 0 && group(t('workspaceGit.staged'), overview.staged, 'staged')}
        {group(t('workspaceGit.changes'), overview.working, 'working')}
      </div>
      <HistorySection id={historyId} height={historyHeight} open={historyOpen}>
        {historyOpen && maxHeight > minHeight && (
          <RightPanelResizeHandle
            edge="top"
            className="workspace-git__resize"
            controls={historyId}
            label={t('workspaceGit.resizeHistory')}
            height={historyHeight}
            minHeight={minHeight}
            maxHeight={maxHeight}
            onResize={(height) => setHistoryRatio(height / sidebarHeight)}
            onReset={() => setHistoryRatio(defaultHistoryRatio)}
          />
        )}
        <div className="workspace-git__section-bar">
          <h3>
            <button
              type="button"
              className="workspace-file-row workspace-git__heading"
              aria-expanded={historyOpen}
              aria-controls={historyId + '-commits'}
              onClick={() => setHistoryOpen((open) => !open)}
            >
              <CaretDownIcon className="workspace-file-row__caret" size={13} aria-hidden="true" />
              {t('workspaceGit.history')}
            </button>
          </h3>
          {overview.head && (
            <div
              className="workspace-git__history-layout"
              inert={!historyOpen}
              aria-hidden={!historyOpen}
            >
              <WorkspaceFileLayoutToggle layout={historyLayout} onChange={setHistoryLayout} />
            </div>
          )}
        </div>
        <div
          className="workspace-git__history-body"
          id={historyId + '-commits'}
          inert={!historyOpen}
          aria-hidden={!historyOpen}
        >
          <div className="workspace-git__commits">
            {overview.head ? (
              <WorkspaceGitHistory
                layout={historyLayout}
                key={overview.head}
                api={api}
                scope={scope}
                head={overview.head}
                originMain={overview.originMain}
                upstream={overview.upstream}
                branch={overview.branch}
                selected={selected}
                onSelect={onSelect}
              />
            ) : (
              <p className="workspace-files__notice">{t('workspaceGit.noHistory')}</p>
            )}
          </div>
        </div>
      </HistorySection>
    </div>
  )
}
