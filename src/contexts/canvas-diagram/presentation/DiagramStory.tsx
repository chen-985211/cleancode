import { useEffect, useState } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import type { DiagramScene } from '../application/diagramLayout'

export function DiagramStory({
  scene,
  index,
  step,
  end
}: {
  scene: DiagramScene
  index: number
  step: (i: number) => void
  end: () => void
}) {
  const { t } = useI18n()
  const [paused, setPaused] = useState(false)
  const count = scene.links.length || scene.nodes.length
  const last = index + 1 >= count
  const edge = scene.links[index]?.edge
  const name = (id: string) => scene.nodes.find((n) => n.item.id === id)?.item.label
  const description = edge
    ? [name(edge.from), edge.label, name(edge.to)].filter(Boolean).join(' → ')
    : scene.nodes[index]?.item.label
  useEffect(() => {
    if (paused || last) return
    const timer = window.setTimeout(() => step(index + 1), 2200)
    return () => window.clearTimeout(timer)
  }, [paused, last, step, index])
  return (
    <div className="diagram-story">
      <div role="status">
        <strong>
          {index + 1} / {count}
        </strong>{' '}
        {description}
      </div>
      <div className="diagram-options-row">
        <button
          type="button"
          aria-disabled={!index}
          onClick={() => {
            if (index) {
              setPaused(true)
              step(index - 1)
            }
          }}
        >
          {t('canvas.diagram.prev')}
        </button>
        <button
          type="button"
          onClick={() => {
            if (last) {
              step(0)
              setPaused(false)
            } else setPaused(!paused)
          }}
        >
          {t(
            last
              ? 'canvas.diagram.replay'
              : paused
                ? 'canvas.diagram.resume'
                : 'canvas.diagram.pause'
          )}
        </button>
        <button
          type="button"
          aria-disabled={last}
          onClick={() => {
            if (!last) {
              setPaused(true)
              step(index + 1)
            }
          }}
        >
          {t('canvas.diagram.next')}
        </button>
        <button type="button" onClick={end}>
          {t('canvas.diagram.stop')}
        </button>
      </div>
    </div>
  )
}
