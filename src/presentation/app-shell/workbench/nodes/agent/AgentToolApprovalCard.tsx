import { useState, type ButtonHTMLAttributes } from 'react'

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
  const [preview, setPreview] = useState<MergeChoice>()
  const canPreview = isMerge && !isMissing && phase === 'awaiting'

  function previewEvents(choice: MergeChoice): ButtonHTMLAttributes<HTMLButtonElement> | undefined {
    if (!canPreview) return
    const clear = () => setPreview((current) => (current === choice ? undefined : current))
    return {
      onPointerEnter: (event) => {
        if (event.pointerType === 'mouse') setPreview(choice)
      },
      onPointerLeave: clear,
      onPointerCancel: clear,
      onFocus: (event) => {
        if (event.currentTarget.matches(':focus-visible')) setPreview(choice)
      },
      onBlur: clear
    }
  }

  return (
    <section
      className="agent-tool-approval-card nodrag nopan nowheel"
      role="region"
      aria-label={t('approval.region')}
      aria-busy={isApproving}
      data-merge-preview={canPreview ? preview : undefined}
    >
      <header className="agent-tool-approval-card__header">
        <h3>
          <WorkbenchIcon role={isMerge ? 'merge' : 'delete'} size={17} />
          {t(isMerge ? 'approval.mergeTodos' : 'approval.deleteTerminal')}
        </h3>
        {queueCount > 0 && (
          <span className="agent-tool-approval-card__queue" role="status">
            <span aria-hidden="true">1 / {queueCount + 1}</span>
            <span className="sr-only">{t('approval.queue', { count: queueCount + 1 })}</span>
          </span>
        )}
      </header>
      <div className="agent-tool-approval-card__body">
        {isMissing ? (
          <div className="agent-tool-approval-card__notice" role="status">
            <span>{t('approval.targetMissing')}</span>
            <code title={presentation.targetId}>
              {t('approval.targetId', { id: shortenId(presentation.targetId) })}
            </code>
            <span>{t('approval.impactMissing')}</span>
          </div>
        ) : presentation.targetKind === 'todo' ? (
          <AgentTodoMergePreview rows={presentation.rows} text={presentation.text} />
        ) : (
          <>
            <div
              className="agent-tool-approval-card__target"
              role="group"
              aria-label={t('approval.target', { name: presentation.block.name })}
            >
              <WorkbenchIcon role="terminal" size={19} />
              <div className="agent-tool-approval-card__target-copy">
                <strong>{presentation.block.name}</strong>
                {presentation.block.description && <span>{presentation.block.description}</span>}
                <TooltipLabel content={presentation.block.id}>
                  <code>{t('approval.targetId', { id: shortenId(presentation.block.id) })}</code>
                </TooltipLabel>
                {presentation.containingGroup && (
                  <span>
                    {t('approval.inGroup', { groupName: presentation.containingGroup.name })}
                  </span>
                )}
              </div>
              <TooltipLabel content={t('approval.locateShort')}>
                <button
                  className="agent-tool-approval-card__locate"
                  type="button"
                  aria-label={t('approval.locate', { name: presentation.block.name })}
                  disabled={isApproving}
                  onClick={onLocate}
                >
                  <WorkbenchIcon role="locate" size={16} />
                </button>
              </TooltipLabel>
            </div>
            <p className="agent-tool-approval-card__impact">{t('approval.impactTerminal')}</p>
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
            <button
              type="button"
              disabled={isApproving || isMissing}
              {...previewEvents('merge')}
              onClick={onApprove}
            >
              {isApproving && (
                <WorkbenchIcon
                  className="agent-tool-approval-card__spinner"
                  role="loading"
                  size={14}
                />
              )}
              {isMerge
                ? t(isApproving ? 'approval.merging' : 'approval.confirmMerge')
                : t(isApproving ? 'approval.deleting' : 'approval.confirmDelete')}
            </button>
          </>
        )}
      </footer>
    </section>
  )
}

function shortenId(id: string): string {
  return id.length > 18 ? `${id.slice(0, 8)}…${id.slice(-6)}` : id
}
