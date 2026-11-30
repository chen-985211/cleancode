import { useId, useState, type ButtonHTMLAttributes } from 'react'

import type { AgentApprovalPresentation } from '../../../projections/agentApprovalPresentation'
import { useI18n } from '../../../../i18n/useI18n'
import { TooltipLabel } from '../../../../shared/components/Tooltip'
import { WorkbenchIcon } from '../../../../shared/components/WorkbenchIcons'
import { AgentTodoMergePreview } from './AgentTodoMergePreview'

interface AgentToolApprovalCardProps {
  readonly onApprove: () => void
  readonly onDismiss: () => void
  readonly onLocate: () => void
  readonly onReject: () => void
  readonly presentation: AgentApprovalPresentation
  readonly queueCount: number
}

type MergeChoice = 'keep' | 'merge'

export function AgentToolApprovalCard({
  onApprove,
  onDismiss,
  onLocate,
  onReject,
  presentation,
  queueCount
}: AgentToolApprovalCardProps) {
  const { t } = useI18n()
  const { phase, errorMessage } = presentation.approval
  const isApproving = phase === 'approving'
  const isMissing = presentation.status === 'missing'
  const isMerge = presentation.targetKind === 'todo'
  const [hoveredChoice, setHoveredChoice] = useState<MergeChoice>()
  const [focusedChoice, setFocusedChoice] = useState<MergeChoice>()
  const detailId = useId()
  const canPreview = isMerge && !isMissing && phase === 'awaiting'
  const deleteImpact = !isMerge && !isMissing ? t('approval.impactTerminal') : undefined

  function previewEvents(choice: MergeChoice): ButtonHTMLAttributes<HTMLButtonElement> | undefined {
    if (!canPreview) return
    const clearHover = () =>
      setHoveredChoice((current) => (current === choice ? undefined : current))
    return {
      onPointerEnter: (event) => {
        if (event.pointerType === 'mouse') setHoveredChoice(choice)
      },
      onPointerLeave: clearHover,
      onPointerCancel: clearHover,
      onPointerDown: () => setFocusedChoice(undefined),
      onFocus: (event) => {
        if (event.currentTarget.matches(':focus-visible')) setFocusedChoice(choice)
      },
      onBlur: () => setFocusedChoice(undefined)
    }
  }

  const confirmButton = (
    <button
      type="button"
      disabled={isApproving || isMissing}
      aria-description={deleteImpact}
      {...previewEvents('merge')}
      onClick={onApprove}
    >
      {isApproving && (
        <WorkbenchIcon className="agent-tool-approval-card__spinner" role="loading" size={14} />
      )}
      {isMerge
        ? t(isApproving ? 'approval.merging' : 'approval.confirmMerge')
        : t(isApproving ? 'approval.deleting' : 'approval.confirmDelete')}
    </button>
  )

  return (
    <section
      className="agent-tool-approval-card nodrag nopan nowheel"
      role="region"
      aria-label={t('approval.region')}
      aria-busy={isApproving}
      data-target-kind={presentation.targetKind}
      data-merge-preview={canPreview ? (focusedChoice ?? hoveredChoice) : undefined}
    >
      {(isMerge || queueCount > 0) && (
        <header className="agent-tool-approval-card__header">
          {isMerge && (
            <h3>
              <WorkbenchIcon role="merge" size={17} />
              {t('approval.mergeTodos')}
            </h3>
          )}
          {queueCount > 0 && (
            <span className="agent-tool-approval-card__queue" role="status">
              <span aria-hidden="true">1 / {queueCount + 1}</span>
              <span className="sr-only">{t('approval.queue', { count: queueCount + 1 })}</span>
            </span>
          )}
        </header>
      )}
      <div className="agent-tool-approval-card__body">
        {isMissing ? (
          <p className="agent-tool-approval-card__question" role="status">
            {t('approval.targetMissing')}
          </p>
        ) : presentation.targetKind === 'todo' ? (
          <AgentTodoMergePreview rows={presentation.rows} text={presentation.text} />
        ) : (
          <>
            <WorkbenchIcon
              className="agent-tool-approval-card__terminal-icon"
              role="terminal"
              size={36}
            />
            <div className="agent-tool-approval-card__subject">
              <h3
                className="agent-tool-approval-card__question"
                aria-describedby={presentation.nameDetail ? detailId : undefined}
              >
                {t('approval.deleteNamedTerminal', { name: presentation.block.name })}
              </h3>
              <TooltipLabel content={t('approval.locateShort')}>
                <button
                  className="agent-tool-approval-card__locate"
                  type="button"
                  aria-label={t('approval.locate', { name: presentation.block.name })}
                  disabled={isApproving}
                  onClick={onLocate}
                >
                  <WorkbenchIcon role="locate" size={15} />
                </button>
              </TooltipLabel>
            </div>
            {presentation.nameDetail && (
              <p id={detailId} className="agent-tool-approval-card__name-detail">
                {presentation.nameDetail}
              </p>
            )}
          </>
        )}
        {phase === 'failed' && (
          <div className="agent-tool-approval-card__error" role="alert">
            {errorMessage ?? t('approval.failedFallback')}
          </div>
        )}
      </div>
      <footer className="agent-tool-approval-card__actions">
        {phase === 'failed' ? (
          <button type="button" onClick={onDismiss}>
            {t('common.close')}
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={isApproving}
              {...previewEvents('keep')}
              onClick={onReject}
            >
              {t(isMerge ? 'common.cancel' : 'approval.retainTerminal')}
            </button>
            {deleteImpact ? (
              <TooltipLabel content={deleteImpact} side="bottom" disabled={isApproving}>
                {confirmButton}
              </TooltipLabel>
            ) : (
              confirmButton
            )}
          </>
        )}
      </footer>
    </section>
  )
}
