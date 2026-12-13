import { memo, useId, type KeyboardEvent } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { DiagramIcon } from './DiagramIcon'
import type { DiagramEdge } from '../application/CanvasDiagrams'
import type { DiagramScene } from '../application/diagramLayout'

type Link = DiagramScene['links'][number]
function connectionPath({ route }: Link) {
  return route
    .map(
      (point, i) =>
        (i === 0 ? 'M' : point.length === 2 ? 'L' : point.length === 4 ? 'Q' : 'C') +
        point.join(' ')
    )
    .join(' ')
}

type Props = {
  scene: DiagramScene
  defaultShape: 'process' | 'service'
  selectedId?: string
  select: (id?: string) => void
}

export const DiagramDrawing = memo(function DiagramDrawing({
  scene,
  defaultShape,
  selectedId,
  select
}: Props) {
  const { t } = useI18n()
  const marker = useId()
  const nodes = new Map(scene.nodes.map((n) => [n.item.id, n]))
  const linked = ({ from, to }: DiagramEdge) => from === selectedId || to === selectedId
  const adjacent = new Set(
    scene.links.flatMap(({ edge }) => (linked(edge) ? [edge.from, edge.to] : []))
  )
  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const direction = event.key
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(direction)) return
    event.preventDefault()
    event.stopPropagation()
    const origin = scene.nodes[index]!
    const vertical = direction === 'ArrowUp' || direction === 'ArrowDown'
    const sign = direction === 'ArrowUp' || direction === 'ArrowLeft' ? -1 : 1
    let nearest = -1,
      distance = Infinity
    scene.nodes.forEach((node, i) => {
      const dx = node.x - origin.x,
        dy = node.y - origin.y
      const forward = (vertical ? dy : dx) * sign
      const cost = forward + Math.abs(vertical ? dx : dy) * 2
      if (forward > 0 && cost < distance) {
        nearest = i
        distance = cost
      }
    })
    if (nearest < 0) return
    const next =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('.diagram-shape')[
        nearest
      ]
    next?.focus({ preventScroll: true })
    if (selectedId) select(scene.nodes[nearest]!.item.id)
  }
  return (
    <div
      className="diagram-stage"
      style={{ width: scene.width, height: scene.height }}
      data-tracing={!!selectedId}
    >
      {scene.groups.map(({ label, ...box }, index) => (
        <div
          key={index}
          className="diagram-group"
          style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
          title={label}
        >
          {label}
        </div>
      ))}
      <svg width={scene.width} height={scene.height} className="diagram-lines" aria-hidden="true">
        <defs>
          <marker
            id={marker}
            viewBox="0 0 10 10"
            refX="5"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M0 0L10 5L0 10L2 5Z" fill="context-stroke" />
          </marker>
        </defs>
        {scene.sequence &&
          scene.nodes.map((n) => (
            <line
              key={n.item.id}
              x1={n.x + n.width / 2}
              x2={n.x + n.width / 2}
              y1={n.y + n.height}
              y2={scene.height - 16}
            />
          ))}
        <g transform={'translate(0 ' + (scene.offset ?? 0) + ')'}>
          {scene.links.map((link, i) => (
            <path
              key={i}
              className="diagram-connection"
              d={connectionPath(link)}
              markerEnd={'url(#' + marker + ')'}
              data-status={link.edge.status}
              data-linked={linked(link.edge)}
            />
          ))}
        </g>
      </svg>
      {scene.links.map(({ edge, x, y, labelWidth }, i) => {
        const from = nodes.get(edge.from)!
        const to = nodes.get(edge.to)!
        const names = t('canvas.diagram.link', {
          from: from.item.label,
          to: to.item.label
        })
        const status = edge.status && t(`canvas.diagram.${edge.status}`)
        const description = [names, edge.label, status].filter(Boolean).join(' · ')
        return (
          <span
            key={i}
            role="img"
            aria-label={description}
            title={description}
            className="diagram-link"
            data-linked={linked(edge)}
            data-in-group={
              !!from.item.group &&
              from.item.group === to.item.group &&
              from.x === to.x &&
              from !== to &&
              x === from.x + from.width / 2
            }
            data-status={edge.status}
            style={{ top: y, left: x, maxWidth: labelWidth }}
          >
            {edge.label && <span className="diagram-link__label">{edge.label}</span>}
            {edge.status === 'proposed' && <span className="diagram-link__status">{status}</span>}
          </span>
        )
      })}
      {scene.nodes.map(({ item, x, y, width, height }, i) => {
        const active = selectedId === item.id
        const shape = item.shape ?? defaultShape
        const status = item.status && t(`canvas.diagram.${item.status}`)
        return (
          <button
            key={item.id}
            type="button"
            style={{ left: x, top: y, width, height }}
            className="diagram-shape nodrag nopan"
            title={[item.label, status, item.note].filter(Boolean).join(' · ')}
            tabIndex={selectedId && !active ? -1 : 0}
            aria-pressed={active}
            data-related={adjacent.has(item.id)}
            data-shape={shape}
            data-status={item.status}
            onKeyDown={(event) => moveFocus(event, i)}
            onClick={() => select(active ? undefined : item.id)}
          >
            {shape !== 'text' && shape !== 'note' && (
              <DiagramIcon label={item.label} shape={shape} />
            )}
            <span className="diagram-name">
              <strong>{item.label}</strong>
              {shape === 'note' && item.note && <span className="diagram-note">{item.note}</span>}
              {item.status === 'proposed' && <small>{status}</small>}
            </span>
          </button>
        )
      })}
    </div>
  )
})
