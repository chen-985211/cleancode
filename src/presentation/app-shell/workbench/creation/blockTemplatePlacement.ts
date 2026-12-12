import type { BlockTemplateSnapshot } from '../../../../contexts/block-graph/application/dto/BlockTemplateSnapshot'
import {
  projectBlockTemplateRects,
  resolveBlockTemplateBounds
} from '../../../../contexts/block-graph/presentation/view-models/blockTemplateGeometry'
import {
  workbenchNodePlacementGap,
  type WorkbenchCanvasRect,
  type WorkbenchNodePosition
} from './workbenchNodeCreationPolicy'

interface PlacementGeometry {
  readonly occupiedRects: readonly WorkbenchCanvasRect[]
  readonly template: BlockTemplateSnapshot
}

interface Exclusion {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}

export function resolveBlockTemplatePlacement({
  desiredCenter,
  ...geometry
}: PlacementGeometry & { readonly desiredCenter: WorkbenchNodePosition }): WorkbenchNodePosition {
  return createBlockTemplatePlacementResolver(geometry)(desiredCenter).origin
}

export function createBlockTemplatePlacementResolver({
  occupiedRects,
  template
}: PlacementGeometry) {
  const zero = { x: 0, y: 0 }
  const footprint = projectBlockTemplateRects(template, zero)
  const bounds = resolveBlockTemplateBounds(template, zero)
  // Group anchors are read back on whole canvas coordinates. Align the outside
  // edge before subtracting the template offset so members keep their positions.
  // At an obstacle, round away from it to preserve the full gap.
  const group = template.type === 'combination'
  const align = (value: number, round: (value: number) => number) => (group ? round(value) : value)

  // Each pair excludes an open rectangle of template origins. Its edges are legal
  // placements, including a gap that fits the template exactly.
  const exclusions: Exclusion[] = []
  const edges = new Set<number>()
  for (const rect of footprint) {
    for (const occupied of occupiedRects) {
      const left =
        align(occupied.position.x - workbenchNodePlacementGap - rect.size.width, Math.floor) -
        rect.position.x
      const right =
        align(occupied.position.x + occupied.size.width + workbenchNodePlacementGap, Math.ceil) -
        rect.position.x
      exclusions.push({
        left,
        right,
        top:
          align(occupied.position.y - workbenchNodePlacementGap - rect.size.height, Math.floor) -
          rect.position.y,
        bottom:
          align(occupied.position.y + occupied.size.height + workbenchNodePlacementGap, Math.ceil) -
          rect.position.y
      })
      edges.add(left)
      edges.add(right)
    }
  }
  exclusions.sort((a, b) => a.top - b.top)

  return (center: WorkbenchNodePosition) => {
    const left = center.x - bounds.width / 2
    const top = center.y - bounds.height / 2
    // Round candidate anchors, never the reference point used to rank them.
    const target = { x: left - bounds.x, y: top - bounds.y }
    const desiredOrigin = group
      ? { x: Math.round(left) - bounds.x, y: Math.round(top) - bounds.y }
      : target
    const origin = nearestAvailableOrigin(desiredOrigin, target, exclusions, edges)
    return { desiredOrigin, origin }
  }
}

function nearestAvailableOrigin(
  desired: WorkbenchNodePosition,
  target: WorkbenchNodePosition,
  exclusions: readonly Exclusion[],
  edges: ReadonlySet<number>
): WorkbenchNodePosition {
  const y = nearestAvailableY(desired.x, desired.y, target.y, exclusions)
  if (y === desired.y) return desired

  // Between consecutive vertical edges the blocked Y intervals are constant.
  // Only the requested X and edges within the best distance can improve the result.
  let best = { x: desired.x, y }
  let distanceSquared = (desired.x - target.x) ** 2 + (y - target.y) ** 2
  for (const x of edges) {
    const dxSquared = (x - target.x) ** 2
    if (dxSquared > distanceSquared) continue
    const candidate = { x, y: nearestAvailableY(x, desired.y, target.y, exclusions) }
    if (compareOrigins(candidate, best, target) < 0) {
      best = candidate
      distanceSquared = dxSquared + (best.y - target.y) ** 2
    }
  }
  return best
}

function nearestAvailableY(
  x: number,
  y: number,
  targetY: number,
  exclusions: readonly Exclusion[]
): number {
  let top = -Infinity
  let bottom = -Infinity
  for (const rect of exclusions) {
    if (rect.top >= bottom && rect.top >= y) break
    if (x <= rect.left || x >= rect.right) continue
    // Merge only strictly overlapping intervals. Touching endpoints must stay free.
    if (rect.top >= bottom) top = rect.top
    bottom = Math.max(bottom, rect.bottom)
  }

  if (bottom <= y) return y
  return targetY - top < bottom - targetY ? top : bottom
}

function compareOrigins(
  left: WorkbenchNodePosition,
  right: WorkbenchNodePosition,
  desired: WorkbenchNodePosition
): number {
  const leftX = left.x - desired.x
  const leftY = left.y - desired.y
  const rightX = right.x - desired.x
  const rightY = right.y - desired.y

  return (
    leftX * leftX + leftY * leftY - (rightX * rightX + rightY * rightY) ||
    Math.abs(leftY) - Math.abs(rightY) ||
    directionRank(leftX) - directionRank(rightX) ||
    directionRank(leftY) - directionRank(rightY) ||
    left.y - right.y ||
    left.x - right.x
  )
}

function directionRank(offset: number): number {
  return offset >= 0 ? 0 : 1
}
