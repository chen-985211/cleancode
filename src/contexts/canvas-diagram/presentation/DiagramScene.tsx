import { diagramRole, type Role, type traceDiagram } from '../application/diagramTrace'
import { memo, useId, type KeyboardEvent } from 'react'
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowsClockwise'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { DiagramContents, DiagramMarkers } from './DiagramNotation'
import { DiagramIconButton } from './DiagramGlyph'
import type { DiagramEdge, DiagramKind } from '../application/CanvasDiagrams'
import type { DiagramScene } from '../application/diagramLayout'

function edgeMarkers(id: string, kind: DiagramKind, edge: DiagramEdge) {
  const marker = (name: string) => 'url(#' + id + '-' + name + ')'
  if (kind === 'mind-map') return {}
  if (kind === 'sequence') return { markerStart: marker('sender'), markerEnd: marker('open') }
  if (kind === 'er')
    return {
      markerStart: edge.fromCardinality && marker(edge.fromCardinality),
      markerEnd: edge.toCardinality && marker(edge.toCardinality)
    }
  if (kind === 'class') {
    switch (edge.relation) {
      case 'realization':
      case 'inheritance':
        return { markerEnd: marker('triangle') }
      case 'aggregation':
      case 'composition':
        return { markerStart: marker(edge.relation) }
      case 'dependency':
        return { markerEnd: marker('open') }
      default:
        return {}
    }
  }
  return { markerEnd: marker('arrow') }
}

type Link = DiagramScene['links'][number]

function branchTone(kind: DiagramKind, branch?: number) {
  return kind === 'mind-map' && branch !== undefined ? branch % 3 : undefined
}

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
  selectedId?: string
  only?: Role
  tracing?: ReturnType<typeof traceDiagram>
  story?: { id: string; cue: number }
  picking?: boolean
  select: (id?: string) => void
}

export const DiagramDrawing = memo(function DiagramDrawing({
  scene,
  selectedId,
  select,
  only,
  tracing,
  story,
  picking
}: Props) {
  const { t } = useI18n()
  const marker = useId()
  const { kind } = scene
  const shown = (n: DiagramScene['nodes'][number]) => !only || diagramRole(scene, n.item) === only
  const visibleIds = new Set(scene.nodes.filter(shown).map((n) => n.item.id))
  const hidden = (edge: DiagramEdge) => !visibleIds.has(edge.from) || !visibleIds.has(edge.to)
  const nodes = new Map(scene.nodes.map((n) => [n.item.id, n]))
  const cycleLabels = new Map<string, string>()
  scene.groups.forEach(({ cycle }, index) => {
    for (const id of cycle?.members ?? []) cycleLabels.set(id, marker + '-cycle-' + index)
  })
  const linked = (edge: DiagramEdge) =>
    tracing ? tracing.edges.has(edge) : edge.from === selectedId || edge.to === selectedId
  const adjacent =
    tracing?.ids ??
    new Set(scene.links.flatMap(({ edge }) => (linked(edge) ? [edge.from, edge.to] : [])))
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
      if (!shown(node)) return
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
    if (selectedId && !picking) select(scene.nodes[nearest]!.item.id)
  }
  return (
    <div
      className="diagram-stage"
      data-kind={kind}
      style={{ width: scene.width, height: scene.height }}
      data-tracing={!!selectedId || !!tracing}
    >
      {scene.groups.map(({ label, lane, cycle, ...box }, index) => (
        <div
          key={index}
          className="diagram-group"
          data-lane={lane}
          style={{
            display:
              only &&
              !scene.nodes.some(
                (n) =>
                  shown(n) &&
                  n.x >= box.x &&
                  n.y >= box.y &&
                  n.x < box.x + box.width &&
                  n.y < box.y + box.height
              )
                ? 'none'
                : undefined,
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height
          }}
          title={label}
        >
          {cycle ? (
            <span
              id={marker + '-cycle-' + index}
              className="diagram-cycle"
              style={{ left: cycle.captionX }}
            >
              <ArrowsClockwiseIcon size={15} weight="bold" aria-hidden="true" />
              {t('canvas.diagram.cycle')}
            </span>
          ) : lane ? (
            <span>{label || t('canvas.diagram.unassigned')}</span>
          ) : (
            label
          )}
        </div>
      ))}
      <svg width={scene.width} height={scene.height} className="diagram-lines" aria-hidden="true">
        <DiagramMarkers id={marker} kind={kind} />
        {kind === 'timeline' && (
          <line
            x1={scene.nodes[0]!.clock!.x}
            x2={scene.nodes[0]!.clock!.x}
            y1={scene.nodes[0]!.y + scene.nodes[0]!.height / 2}
            y2={scene.nodes.at(-1)!.y + scene.nodes.at(-1)!.height / 2}
          />
        )}
        {kind === 'sequence' &&
          scene.nodes.map((n) => (
            <line
              display={shown(n) ? undefined : 'none'}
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
              display={hidden(link.edge) ? 'none' : undefined}
              d={connectionPath(link)}
              {...edgeMarkers(marker, kind, link.edge)}
              data-variant={link.edge.variant}
              data-primary={link.primary || link.edge.variant === 'primary'}
              data-relation={kind === 'class' ? link.edge.relation : undefined}
              data-depth={nodes.get(link.edge.to)?.depth}
              data-branch-tone={branchTone(kind, nodes.get(link.edge.to)?.branch)}
              data-cycle={link.cyclic}
              data-status={link.edge.status}
              data-linked={linked(link.edge)}
            />
          ))}
        </g>
      </svg>
      {scene.links.map(({ edge, x, y, labelWidth, cyclic }, i) => {
        const from = nodes.get(edge.from)!
        const to = nodes.get(edge.to)!
        const selfCall = kind === 'sequence' && from === to
        const names =
          kind === 'er'
            ? t('canvas.diagram.entityLink', {
                from: from.item.label,
                to: to.item.label,
                start: edge.fromCardinality ?? '',
                end: edge.toCardinality ?? ''
              })
            : t('canvas.diagram.link', {
                from: from.item.label,
                to: to.item.label
              })
        const status = edge.status && t(`canvas.diagram.${edge.status}`)
        const relation =
          kind === 'class' && edge.relation && t(`canvas.diagram.relation.${edge.relation}`)
        const description = [names, relation, edge.label, status].filter(Boolean).join(' · ')
        return (
          <span
            key={i}
            role="img"
            aria-label={description}
            title={description}
            className="diagram-link"
            data-cycle={cyclic}
            data-step={kind === 'sequence' && edge.label ? i + 1 : undefined}
            data-linked={linked(edge)}
            data-in-group={
              !!from.item.group &&
              from.item.group === to.item.group &&
              from.x === to.x &&
              from !== to &&
              x === from.x + from.width / 2
            }
            data-status={edge.status}
            style={{
              display: hidden(edge) ? 'none' : undefined,
              top: y,
              left: selfCall ? x - labelWidth / 2 : x,
              transform: selfCall ? 'translateY(-50%)' : undefined,
              maxWidth: labelWidth
            }}
          >
            {edge.label && <span className="diagram-link__label">{edge.label}</span>}
            {edge.status === 'proposed' && <span className="diagram-link__status">{status}</span>}
          </span>
        )
      })}
      {scene.nodes.map((node, i) => {
        const { item, x, y, width, height, cyclic, depth } = node
        const active = selectedId === item.id
        const shape = diagramRole(scene, item)
        const status = item.status && t(`canvas.diagram.${item.status}`)
        return (
          <DiagramIconButton
            key={item.id}
            storyCue={story?.id === item.id ? story.cue : undefined}
            type="button"
            style={{ display: shown(node) ? undefined : 'none', left: x, top: y, width, height }}
            className="diagram-shape nodrag nopan"
            title={[item.label, item.subtitle, item.tag, status, item.note]
              .filter(Boolean)
              .join(' · ')}
            tabIndex={selectedId && !active && !picking ? -1 : 0}
            aria-pressed={active}
            aria-describedby={cycleLabels.get(item.id)}
            data-related={adjacent.has(item.id)}
            data-shape={shape}
            data-id={item.id}
            data-depth={depth}
            data-branch-tone={branchTone(kind, node.branch)}
            data-cycle={cyclic}
            data-status={item.status}
            onKeyDown={(event) => moveFocus(event, i)}
            onClick={() => select(active ? undefined : item.id)}
          >
            <DiagramContents node={node} shape={shape} kind={kind} />
          </DiagramIconButton>
        )
      })}
    </div>
  )
})
