import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent
} from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { WorkbenchIcon } from '../../../presentation/shared/components/WorkbenchIcons'
import type { Diagram } from '../application/CanvasDiagrams'
import {
  compareDiagrams,
  linkedFiles,
  reviewImports,
  type ReadDiagramSource
} from '../application/diagramReview'
import { DiagramReviewContext } from './diagramReviewContext'
import { DiagramImportResults } from './DiagramImportResults'

export interface ReviewProps {
  diagram: Diagram
  previous?: Diagram
  readSource?: ReadDiagramSource
}

type Report = 'compare' | 'busy' | 'failed' | Awaited<ReturnType<typeof reviewImports>>

export function useDiagramReview({ diagram, previous, readSource }: ReviewProps) {
  const { t } = useI18n()
  const parse = useContext(DiagramReviewContext)
  const files = useMemo(() => linkedFiles(diagram), [diagram])
  const canReview = readSource && parse && files.size > 1
  const [active, setActive] = useState<Report>()
  const request = useRef<AbortController | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const panel = useRef<HTMLElement>(null)
  const id = useId()
  const comparing = active === 'compare'
  const checking = !!active && !comparing
  useEffect(() => () => request.current?.abort(), [])
  useLayoutEffect(() => {
    // Enter once when opening or switching reports, never when a scan finishes.
    panel.current?.focus({ preventScroll: true })
  }, [comparing, checking])

  function dismiss() {
    request.current?.abort()
    setActive(undefined)
    trigger.current?.focus({ preventScroll: true })
  }
  function onKeyDown(event: KeyboardEvent) {
    if (active && event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      dismiss()
    }
  }
  async function check() {
    if (!readSource || !parse || active === 'busy') return
    setActive('busy')
    const controller = new AbortController()
    request.current = controller
    try {
      const result = await reviewImports(diagram, readSource, parse, controller.signal)
      if (!controller.signal.aborted) setActive(result)
    } catch {
      if (!controller.signal.aborted) setActive('failed')
    }
  }
  function toggle(button: HTMLButtonElement, compare: boolean) {
    if (active && comparing === compare) return dismiss()
    request.current?.abort()
    trigger.current = button
    if (compare) setActive('compare')
    else void check()
  }

  const buttons = (previous || canReview) && (
    <div className="diagram-options-row">
      {previous && (
        <button
          type="button"
          aria-expanded={comparing}
          aria-controls={comparing ? id : undefined}
          onClick={(event) => toggle(event.currentTarget, true)}
        >
          {t('canvas.diagram.compare')}
        </button>
      )}
      {canReview && (
        <button
          type="button"
          aria-expanded={checking}
          aria-controls={checking ? id : undefined}
          onClick={(event) => toggle(event.currentTarget, false)}
        >
          {t('canvas.diagram.review')}
        </button>
      )}
    </div>
  )
  const changes = useMemo(
    () => (comparing && previous ? compareDiagrams(previous, diagram) : []),
    [comparing, previous, diagram]
  )
  const title =
    comparing && previous
      ? t('canvas.diagram.compareVersions', { from: previous.revision, to: diagram.revision })
      : t('canvas.diagram.imports')
  const report = active && (
    <section
      className="diagram-review"
      ref={panel}
      id={id}
      aria-label={title}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="diagram-review-heading">
        <strong>{title}</strong>
        {checking && (
          <button
            type="button"
            aria-label={t('canvas.diagram.recheck')}
            title={t('canvas.diagram.recheck')}
            aria-disabled={active === 'busy'}
            onClick={() => void check()}
          >
            <WorkbenchIcon role="restart" size={15} />
          </button>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('canvas.diagram.closeReport')}
          title={t('canvas.diagram.closeReport')}
        >
          <WorkbenchIcon role="diagram-close" size={16} />
        </button>
      </div>
      {comparing && (
        <div className="diagram-review-list diagram-changes">
          {!changes.length && <div>{t('canvas.diagram.noChanges')}</div>}
          {changes.map(({ before, after, change, properties }, i) => (
            <div key={i}>
              <b data-change={change}>{t(`canvas.diagram.${change}`)}</b>{' '}
              {[
                before === after ? before : [before, after].filter(Boolean).join(' → '),
                ...(properties ?? []).map((property) => t(`canvas.diagram.change.${property}`))
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          ))}
        </div>
      )}
      {active === 'busy' && <div role="status">{t('canvas.diagram.checking')}</div>}
      {active === 'failed' && <div role="alert">{t('canvas.diagram.importFailure')}</div>}
      {typeof active === 'object' && <DiagramImportResults files={files} scan={active} />}
    </section>
  )
  return { buttons, report, onKeyDown }
}
