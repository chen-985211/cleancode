import { BracketsCurlyIcon } from '@phosphor-icons/react/dist/csr/BracketsCurly'
import { CubeIcon } from '@phosphor-icons/react/dist/csr/Cube'
import { TableIcon } from '@phosphor-icons/react/dist/csr/Table'
import { useI18n } from '../../../presentation/i18n/useI18n'
import type { DiagramKind, DiagramNode } from '../application/CanvasDiagrams'
import { cardinalities } from '../application/CanvasDiagrams'
import type { DiagramScene } from '../application/diagramLayout'
import { DiagramIcon } from './DiagramIcon'

type Shape = DiagramScene['nodes'][number]
type Glyph = NonNullable<DiagramNode['shape']>

export function DiagramContents({
  node,
  kind,
  shape
}: {
  node: Shape
  kind: DiagramKind
  shape: Glyph
}) {
  const { t } = useI18n()
  const { item } = node
  const name = (
    <span className="diagram-name">
      <strong>{item.label}</strong>
      {node.clock && (
        <span className="diagram-time-note">
          {item.timing
            ? [
                t(`canvas.diagram.${item.timing.basis}`),
                kind === 'waterfall'
                  ? t('canvas.diagram.elapsed', { ms: item.timing.startMs })
                  : item.subtitle
              ]
                .filter(Boolean)
                .join(' · ')
            : t('canvas.diagram.unknownTime')}
        </span>
      )}
      {(kind === 'architecture' || kind === 'sequence') && (item.subtitle || item.tag) && (
        <span className="diagram-subtitle">
          {item.subtitle && <span>{item.subtitle}</span>}
          {item.tag && <b>{item.tag}</b>}
        </span>
      )}
      {shape === 'note' && item.note && <span className="diagram-note">{item.note}</span>}
      {item.status === 'proposed' && <small>{t('canvas.diagram.proposed')}</small>}
    </span>
  )
  if (node.clock && kind === 'timeline')
    return (
      <>
        <span className="diagram-moment">
          {item.timing && t('canvas.diagram.elapsed', { ms: item.timing.startMs })}
          <i />
        </span>
        {name}
      </>
    )
  if (node.clock && kind === 'waterfall') {
    const offset = node.clock.x - node.width + 388
    return (
      <>
        {name}
        <span className="diagram-span">
          {item.timing?.durationMs !== undefined && (
            <i style={{ left: Math.min(358, offset), width: Math.max(2, node.clock.width) }} />
          )}
          <b style={{ left: Math.min(242, offset) }}>
            {item.timing?.durationMs === undefined
              ? t('canvas.diagram.unknownDuration')
              : t('canvas.diagram.duration', { ms: item.timing.durationMs })}
          </b>
        </span>
      </>
    )
  }
  if ((kind === 'er' || kind === 'class') && shape !== 'note' && shape !== 'text') {
    const HeaderIcon = kind === 'er' ? TableIcon : BracketsCurlyIcon
    return (
      <>
        <span className="diagram-member-header">
          <HeaderIcon size={19} weight={kind === 'er' ? 'duotone' : 'bold'} aria-hidden="true" />
          {name}
        </span>
        <span className="diagram-members">
          {item.fields?.map(({ name, type, key }, i) => (
            <span
              className="diagram-member"
              key={i}
              title={[key, name, type].filter(Boolean).join(' · ')}
            >
              <span>{name}</span>
              {key && <b data-key={key}>{key}</b>}
              {type && <code>{type}</code>}
            </span>
          ))}
        </span>
        {kind === 'class' && (
          <span className="diagram-members">
            {item.methods?.map((method, i) => (
              <span key={i} className="diagram-member" title={method}>
                <span>{method}</span>
              </span>
            ))}
          </span>
        )}
      </>
    )
  }
  const icon =
    kind === 'architecture' ||
    kind === 'sequence' ||
    (kind === 'flow' && shape !== 'decision' && shape !== 'start' && shape !== 'end')
  return (
    <>
      {kind === 'flow' && shape === 'decision' && (
        <svg className="diagram-diamond" viewBox="0 0 210 118" aria-hidden="true">
          <path d="M100 5 Q105 2 110 5 L204 55 Q211 59 204 63 L110 113 Q105 116 100 113 L6 63 Q-1 59 6 55Z" />
        </svg>
      )}
      {icon && shape !== 'text' && shape !== 'note' && (
        <DiagramIcon label={item.label} shape={shape} />
      )}
      {kind === 'dependency' && shape !== 'text' && shape !== 'note' && (
        <CubeIcon className="diagram-package" size={21} weight="duotone" aria-hidden="true" />
      )}
      {name}
    </>
  )
}

export function DiagramMarkers({ id, kind }: { id: string; kind: DiagramKind }) {
  const attributes = {
    markerUnits: 'userSpaceOnUse',
    orient: 'auto-start-reverse',
    overflow: 'visible'
  } as const
  return (
    <defs>
      {kind === 'sequence' && (
        <marker
          {...attributes}
          id={id + '-sender'}
          refX="4"
          refY="4"
          markerWidth="8"
          markerHeight="8"
        >
          <circle cx="4" cy="4" r="3.2" fill="context-stroke" />
        </marker>
      )}
      <marker
        id={id + '-arrow'}
        viewBox="0 0 10 10"
        refX="5"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto"
      >
        <path d="M0 0L10 5L0 10L2 5Z" fill="context-stroke" />
      </marker>
      <marker
        {...attributes}
        id={id + '-open'}
        refX="6"
        refY="6"
        markerWidth="12"
        markerHeight="12"
      >
        <path d="M1 1L10 6L1 11" stroke="context-stroke" strokeWidth="1.8" fill="none" />
      </marker>
      {kind === 'class' && (
        <>
          <marker
            {...attributes}
            id={id + '-triangle'}
            refX="10"
            refY="8"
            markerWidth="16"
            markerHeight="16"
          >
            <path
              d="M1 1L15 8L1 15Z"
              stroke="context-stroke"
              strokeWidth="1.7"
              fill="var(--cc-canvas)"
            />
          </marker>
          {(['composition', 'aggregation'] as const).map((relation) => (
            <marker
              key={relation}
              {...attributes}
              id={id + '-' + relation}
              refX="18"
              refY="7"
              markerWidth="18"
              markerHeight="14"
            >
              <path
                d="M1 7L9 1L17 7L9 13Z"
                stroke="context-stroke"
                strokeWidth="1.7"
                fill={relation === 'composition' ? 'context-stroke' : 'var(--cc-canvas)'}
              />
            </marker>
          ))}
        </>
      )}
      {kind === 'er' &&
        cardinalities.map((value) => (
          <marker
            key={value}
            {...attributes}
            id={id + '-' + value}
            refX="24"
            refY="10"
            markerWidth="24"
            markerHeight="20"
            stroke="context-stroke"
            strokeWidth="1.7"
            fill="none"
          >
            {value.endsWith('*') ? <path d="M24 2L12 10L24 18" /> : <path d="M16 2V18" />}
            {value.startsWith('0') ? (
              <circle cx="6" cy="10" r="4.5" fill="var(--cc-canvas)" />
            ) : (
              <path d="M6 2V18" />
            )}
          </marker>
        ))}
    </defs>
  )
}
