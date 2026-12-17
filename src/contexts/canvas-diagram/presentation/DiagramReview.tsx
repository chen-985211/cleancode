import { useContext, useEffect, useRef, useState } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import type { Diagram } from '../application/CanvasDiagrams'
import {
  compareDiagrams,
  linkedFiles,
  reviewImports,
  type ReadDiagramSource
} from '../application/diagramReview'
import { DiagramReviewContext } from './diagramReviewContext'

export interface ReviewProps {
  diagram: Diagram
  previous?: Diagram
  readSource?: ReadDiagramSource
}
export function DiagramReview({ diagram, previous, readSource }: ReviewProps) {
  const { t } = useI18n()
  const parse = useContext(DiagramReviewContext)
  const [show, setShow] = useState(false)
  const [scan, setScan] = useState<Awaited<ReturnType<typeof reviewImports>> | 'busy' | 'failed'>()
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const canReview = readSource && parse && linkedFiles(diagram).size > 1
  const changes = show && previous ? compareDiagrams(previous, diagram) : []
  async function check() {
    if (!readSource || !parse || scan === 'busy') return
    setScan('busy')
    const controller = new AbortController()
    request.current = controller
    try {
      const result = await reviewImports(diagram, readSource, parse, controller.signal)
      if (!controller.signal.aborted) setScan(result)
    } catch {
      if (!controller.signal.aborted) setScan('failed')
    }
  }
  if (!previous && !canReview) return null
  return (
    <>
      <div className="diagram-options-row">
        {previous && (
          <button type="button" aria-pressed={show} onClick={() => setShow(!show)}>
            {t('canvas.diagram.compare')}
          </button>
        )}
        {canReview && (
          <button type="button" aria-disabled={scan === 'busy'} onClick={() => void check()}>
            {t(scan === 'busy' ? 'canvas.diagram.checking' : 'canvas.diagram.review')}
          </button>
        )}
      </div>
      {show && previous && (
        <div className="diagram-review">
          <strong>
            {t('canvas.diagram.compareVersions', { from: previous.revision, to: diagram.revision })}
          </strong>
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
      {scan === 'failed' && <span role="alert">{t('canvas.diagram.importFailure')}</span>}
      {scan && typeof scan === 'object' && (
        <div className="diagram-review" role="status">
          <div>{t('canvas.diagram.reviewScope')}</div>
          {scan.failed.map((path) => (
            <div key={path}>{t('canvas.diagram.skipped', { path })}</div>
          ))}
          {!scan.relations.length && !scan.failed.length && (
            <div>{t('canvas.diagram.noImports')}</div>
          )}
          {scan.relations.map(({ from, to, drawn }, i) => (
            <div key={i}>
              <b data-change={drawn ? 'added' : 'changed'}>
                {t(drawn ? 'canvas.diagram.drawn' : 'canvas.diagram.extra')}
              </b>{' '}
              {from} → {to}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
