import type { AgentApprovalPresentation } from '../../../projections/agentApprovalPresentation'
import { useI18n } from '../../../../i18n/useI18n'

type TodoMerge = Extract<AgentApprovalPresentation, { targetKind: 'todo'; status: 'resolved' }>

export function AgentTodoMergePreview({ rows, text }: Pick<TodoMerge, 'rows' | 'text'>) {
  const { t } = useI18n()
  const label = (row: TodoMerge['rows'][number]) =>
    row.text.trim() ||
    row.label ||
    (row.imageCount ? t('approval.todoScreenshots', { count: row.imageCount }) : row.id)
  const pair = rows.length === 2

  return (
    <div className="agent-merge" data-pair={pair || undefined}>
      <ul
        className="agent-merge__sources nowheel"
        aria-label={t('approval.todoSelection')}
        tabIndex={pair ? undefined : 0}
      >
        {rows.map((row) => (
          <li key={row.id}>
            <span className="agent-merge__item" title={row.id}>
              {label(row)}
            </span>
          </li>
        ))}
      </ul>
      <div className="agent-merge__connector" aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none">
          {pair ? (
            <>
              <path d="M0 25 C32 25 35 50 62 50" />
              <path d="M0 75 C32 75 35 50 62 50" />
            </>
          ) : null}
          <path d={pair ? 'M62 50 H100' : 'M0 50 H100'} />
        </svg>
      </div>
      <div className="agent-merge__result" role="group" aria-label={t('approval.todoResult')}>
        <span className="agent-merge__item">{text?.trim() || label(rows[0]!)}</span>
      </div>
    </div>
  )
}
