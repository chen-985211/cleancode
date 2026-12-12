import type {
  BlockPositionSnapshot,
  TerminalBlockSizeSnapshot
} from '../../application/dto/BlockGraphSnapshot'
import type { BlockTemplateSnapshot } from '../../application/dto/BlockTemplateSnapshot'
import { terminalBlockVisibleSize } from '../../application/dto/BlockGraphSnapshot'
import { resolveWorkspaceTemplateLayout } from '../../domain/services/WorkspaceTemplateLayout'
import { createTerminalGroupBounds } from '../../domain/services/TerminalGroupRules'

export interface BlockTemplateRect {
  readonly id: string
  readonly position: BlockPositionSnapshot
  readonly size: TerminalBlockSizeSnapshot
}

export interface BlockTemplateBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export function projectBlockTemplateGeometry(template: BlockTemplateSnapshot) {
  const nodes = resolveWorkspaceTemplateLayout(template).nodes.map((node) => ({
    id: node.templateNodeId,
    name: node.name,
    position: node.position,
    isCollapsed: node.isCollapsed,
    size: terminalBlockVisibleSize(node)
  }))
  const group =
    template.type === 'combination'
      ? {
          id: template.id,
          ...createTerminalGroupBounds(
            nodes.map((node) => node.id),
            nodes
          )
        }
      : undefined
  return { nodes, group, footprint: group ? [group] : nodes }
}

export function projectBlockTemplateRects(
  template: BlockTemplateSnapshot,
  origin: BlockPositionSnapshot
): BlockTemplateRect[] {
  const { footprint } = projectBlockTemplateGeometry(template)
  return footprint.map((rect) => ({
    id: rect.id,
    position: {
      x: origin.x + rect.position.x,
      y: origin.y + rect.position.y
    },
    size: rect.size
  }))
}

export function resolveBlockTemplateBounds(
  template: BlockTemplateSnapshot,
  origin: BlockPositionSnapshot
): BlockTemplateBounds {
  const bounds = boundsOf(projectBlockTemplateRects(template, origin))
  return {
    x: bounds.left,
    y: bounds.top,
    width: bounds.right - bounds.left,
    height: bounds.bottom - bounds.top
  }
}

function boundsOf(rects: readonly BlockTemplateRect[]) {
  return rects.reduce(
    (bounds, rect) => ({
      left: Math.min(bounds.left, rect.position.x),
      top: Math.min(bounds.top, rect.position.y),
      right: Math.max(bounds.right, rect.position.x + rect.size.width),
      bottom: Math.max(bounds.bottom, rect.position.y + rect.size.height)
    }),
    {
      left: Number.POSITIVE_INFINITY,
      top: Number.POSITIVE_INFINITY,
      right: Number.NEGATIVE_INFINITY,
      bottom: Number.NEGATIVE_INFINITY
    }
  )
}
