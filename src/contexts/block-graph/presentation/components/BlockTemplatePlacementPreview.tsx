import { useId, useMemo, type CSSProperties } from 'react'

import { WorkbenchIcon } from '../../../../presentation/shared/components/WorkbenchIcons'
import type {
  BlockPositionSnapshot,
  CanvasViewportSnapshot
} from '../../application/dto/BlockGraphSnapshot'
import type { BlockTemplateSnapshot } from '../../application/dto/BlockTemplateSnapshot'
import {
  projectBlockTemplateGeometry,
  type BlockTemplateRect
} from '../view-models/blockTemplateGeometry'
import {
  terminalDependencyPath,
  terminalDependencyPortRadius
} from '../view-models/terminalDependencyPath'

export function BlockTemplatePlacementPreview({
  origin,
  desiredOrigin = origin,
  template,
  viewport
}: {
  readonly origin: BlockPositionSnapshot
  readonly desiredOrigin?: BlockPositionSnapshot
  readonly template: BlockTemplateSnapshot
  readonly viewport: CanvasViewportSnapshot
}) {
  const markerId = useId()
  const { nodes, group, footprint, edges } = useMemo(() => {
    const geometry = projectBlockTemplateGeometry(template)
    const byId = new Map(geometry.nodes.map((node) => [node.id, node]))
    const edges = template.connections.flatMap((connection) => {
      const source = byId.get(connection.sourceTemplateNodeId)
      const target = byId.get(connection.targetTemplateNodeId)
      if (!source || !target) return []
      const start = {
        x: source.position.x + source.size.width,
        y: source.position.y + source.size.height / 2
      }
      const end = { x: target.position.x, y: target.position.y + target.size.height / 2 }
      return [
        { key: `${source.id}:${target.id}`, start, end, path: terminalDependencyPath(start, end) }
      ]
    })
    return { ...geometry, edges }
  }, [template])
  const displaced = origin.x !== desiredOrigin.x || origin.y !== desiredOrigin.y
  const { zoom } = viewport
  const screenRect = (rect: BlockTemplateRect, at = origin) => ({
    left: (at.x + rect.position.x) * zoom + viewport.x,
    top: (at.y + rect.position.y) * zoom + viewport.y,
    width: rect.size.width * zoom,
    height: rect.size.height * zoom
  })

  return (
    <div
      className="block-template-placement-preview"
      aria-hidden="true"
      style={{ '--placement-zoom': zoom } as CSSProperties}
    >
      {displaced &&
        footprint.map((rect) => (
          <span
            key={rect.id}
            className="block-template-placement-preview__requested"
            data-collapsed={'isCollapsed' in rect && rect.isCollapsed}
            style={screenRect(rect, desiredOrigin)}
          />
        ))}
      {group ? (
        <span className="block-template-placement-preview__group" style={screenRect(group)}>
          <span>
            <WorkbenchIcon role="terminal-group" />
            {template.name}
          </span>
        </span>
      ) : null}
      {nodes.map((node) => (
        <span
          key={node.id}
          className="block-template-placement-preview__node"
          data-collapsed={node.isCollapsed}
          style={screenRect(node)}
        >
          <span>
            {!node.isCollapsed && <WorkbenchIcon role="terminal" />}
            {node.name}
          </span>
        </span>
      ))}
      {edges.length > 0 && (
        <svg className="block-template-placement-preview__edges">
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 10 10"
              markerWidth="10"
              markerHeight="10"
              refX="10"
              refY="5"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <polygon points="0,0 10,5 0,10" fill="context-stroke" />
            </marker>
          </defs>
          <g
            transform={`translate(${origin.x * zoom + viewport.x} ${origin.y * zoom + viewport.y}) scale(${zoom})`}
          >
            {edges.map((edge) => (
              <g key={edge.key}>
                <path d={edge.path} markerEnd={`url(#${markerId})`} />
                <circle cx={edge.start.x} cy={edge.start.y} r={terminalDependencyPortRadius} />
                <circle cx={edge.end.x} cy={edge.end.y} r={terminalDependencyPortRadius} />
              </g>
            ))}
          </g>
        </svg>
      )}
    </div>
  )
}
