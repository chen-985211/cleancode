import { useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import type { useBranchWorkspaceForm } from '../view-models/useBranchWorkspaceForm'
import { ChoiceSelect } from '../../../../presentation/shared/components/ChoiceSelect'
import { WorkbenchIcon } from '../../../../presentation/shared/components/WorkbenchIcons'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { useBranchWorkspaceFormSpring } from '../motion/useBranchWorkspaceFormSpring'
import { ProjectSidebarIcon } from './ProjectSidebarIcon'

export function BranchWorkspaceForm({
  id,
  projectName,
  anchorName,
  anchorSide = 'top',
  form: {
    base,
    branchName,
    completeClose,
    dismiss,
    formRef,
    isOpen,
    isSubmitting,
    setBranchName,
    submit,
    surfaceRef
  }
}: {
  id: string
  projectName?: string
  anchorName?: string
  anchorSide?: 'top' | 'bottom'
  form: ReturnType<typeof useBranchWorkspaceForm>
}) {
  const { t } = useI18n()
  const presence = useBranchWorkspaceFormSpring(isOpen, surfaceRef, completeClose)
  useLayoutEffect(() => {
    const surface = surfaceRef.current
    const header = surface?.offsetParent
    const list = surface?.closest('.project-list')
    if (!isOpen || !surface || !header || !list) return

    const placeForm = () => {
      const anchor = header.getBoundingClientRect()
      const viewport = list.getBoundingClientRect()
      const below = viewport.top + list.clientHeight - anchor.bottom
      const above = anchor.top - viewport.top
      surface.dataset.side = below < surface.offsetHeight + 4 && above > below ? 'top' : 'bottom'
    }
    placeForm()
    const observer = new ResizeObserver(placeForm)
    observer.observe(list)
    observer.observe(surface)
    list.addEventListener('scroll', placeForm, { passive: true })
    return () => {
      observer.disconnect()
      list.removeEventListener('scroll', placeForm)
    }
  }, [isOpen, surfaceRef])
  if (!presence.isPresent) return null

  const refs = new Set(base.branches)
  const options = base.branches.map((ref) => {
    const name = ref.replace(/^refs\/(heads|remotes)\//, '')
    const ambiguous = refs.has(`refs/heads/${name}`) && refs.has(`refs/remotes/${name}`)
    return { value: ref, label: ambiguous ? ref : name }
  })
  const dialog = (
    <div
      id={id}
      data-anchored={anchorName ? true : undefined}
      data-side={anchorName ? anchorSide : undefined}
      data-shortcut-capture={anchorName ? '' : undefined}
      style={anchorName ? { positionAnchor: anchorName } : undefined}
      onKeyDown={(event) => {
        // Keyboard events from a portaled form still bubble through its trigger's React tree.
        if (!anchorName) return
        event.stopPropagation()
        if (
          event.key === 'Escape' &&
          !event.nativeEvent.isComposing &&
          event.nativeEvent.keyCode !== 229
        ) {
          event.preventDefault()
          dismiss()
        }
      }}
      className="branch-workspace-surface"
      ref={surfaceRef}
      role="dialog"
      aria-label={t('sidebar.newBranchWorkspace')}
      aria-describedby={projectName ? id + '-project' : undefined}
      {...presence.surfaceProps}
    >
      <form className="branch-workspace-form" ref={formRef} onSubmit={submit}>
        {projectName && (
          <div className="branch-workspace-target" id={id + '-project'}>
            <ProjectSidebarIcon name="folderOpen" />
            <span>{projectName}</span>
          </div>
        )}
        <label className="branch-workspace-name">
          <ProjectSidebarIcon name="branch" size={15} />
          <input
            aria-label={t('branchWorkspace.branchName')}
            value={branchName}
            disabled={isSubmitting}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="none"
            onChange={(event) => setBranchName(event.target.value)}
            placeholder={t('branchWorkspace.newBranchPlaceholder')}
          />
        </label>
        <label className="branch-workspace-base">
          <span>{t('branchWorkspace.basedOn')}</span>
          {base.failed ? (
            <button type="button" onClick={base.retry}>
              {t('branchWorkspace.retryBases')}
            </button>
          ) : (
            <ChoiceSelect
              active={isOpen && !isSubmitting && options.length > 0}
              align="end"
              menuWidth={224}
              label={t('branchWorkspace.baseBranch')}
              value={
                base.value ||
                t(base.loading ? 'branchWorkspace.loadingBases' : 'branchWorkspace.noBases')
              }
              options={options}
              menuClassName="branch-workspace-base-menu"
              onChange={base.select}
            />
          )}
        </label>
        <button
          type="submit"
          aria-busy={isSubmitting}
          disabled={isSubmitting || !branchName.trim() || !base.value}
        >
          {isSubmitting ? (
            <WorkbenchIcon role="loading" size={13} />
          ) : (
            <ProjectSidebarIcon name="add" size={15} />
          )}
          <span>
            {t(
              isSubmitting ? 'branchWorkspace.creatingWorktree' : 'branchWorkspace.createWorktree'
            )}
          </span>
        </button>
      </form>
    </div>
  )
  return anchorName ? createPortal(dialog, document.body) : dialog
}
