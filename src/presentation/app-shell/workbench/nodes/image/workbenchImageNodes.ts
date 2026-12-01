import type {
  CanvasImage,
  CanvasImageApi,
  ImagePoint,
  ImageScope
} from '../../../../../contexts/canvas-image/application/CanvasImages'
import type { CanvasImageFlowNode } from '../../../types/canvasImageFlowNode'
import type { WorkbenchFlowNode } from '../../../types/workbenchFlowNode'
import { canvasImageDisplaySize } from '../../../../../contexts/canvas-image/presentation/canvasImageInteraction'

type ImageChange =
  | { kind: 'create' | 'move' | 'edit'; image: CanvasImage }
  | { kind: 'remove'; id: string }
  | { kind: 'move-failed'; id: string; position: ImagePoint }
type Listener = (scope: ImageScope, change: ImageChange) => void
// Commands can finish after the originating workspace has been closed and reopened.
const listeners = new Set<Listener>()
export function subscribeWorkbenchImages(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function publishWorkbenchImage(scope: ImageScope, change: ImageChange) {
  for (const listener of listeners) listener(scope, change)
}
export function imageFlowNodeId(id: string) {
  return 'image:' + id
}
function samePosition(a: ImagePoint, b: ImagePoint) {
  return a.x === b.x && a.y === b.y
}

export function applyWorkbenchImageChange(
  nodes: WorkbenchFlowNode[],
  scope: ImageScope,
  change: ImageChange,
  api: CanvasImageApi,
  removeFailed: () => void
): WorkbenchFlowNode[] {
  const id = 'image' in change ? change.image.id : change.id
  const nodeId = imageFlowNodeId(id)
  const node = nodes.find(
    (item): item is CanvasImageFlowNode => item.type === 'image' && item.id === nodeId
  )
  if (change.kind === 'remove') return node ? nodes.filter((item) => item !== node) : nodes
  if (change.kind === 'move-failed') {
    if (!node || node.dragging || !samePosition(node.position, change.position)) return nodes
    return nodes.map((item) =>
      item === node ? { ...node, position: node.data.image.position } : item
    )
  }
  const image = change.image
  if (node) {
    if (change.kind === 'create') return nodes
    const previous = node.data.image
    if (change.kind === 'edit' && image.revision <= previous.revision) return nodes
    const updated =
      change.kind === 'move'
        ? { ...previous, position: image.position }
        : { ...previous, edit: image.edit, revision: image.revision }
    // A previous save can settle during the next drag. Keep the live pointer geometry.
    return nodes.map((item) =>
      item === node
        ? { ...node, ...canvasImageDisplaySize(updated), data: { ...node.data, image: updated } }
        : item
    )
  }
  if (change.kind !== 'create') return nodes
  const target = { ...scope, id }
  let removing: Promise<void> | undefined
  let latestMove = 0
  let committedMove = 0
  const data: CanvasImageFlowNode['data'] = {
    identity: { ...scope, objectKind: 'image', objectId: id },
    image,
    read: () => api.read(target),
    edit: async (revision, edit) => {
      publishWorkbenchImage(scope, {
        kind: 'edit',
        image: await api.edit({ ...target, revision, edit })
      })
    },
    move: async (position) => {
      const request = ++latestMove
      try {
        const saved = await api.move({ ...target, position })
        if (request > committedMove) {
          committedMove = request
          publishWorkbenchImage(scope, { kind: 'move', image: saved })
        }
      } catch (error) {
        if (request === latestMove)
          publishWorkbenchImage(scope, { kind: 'move-failed', id, position })
        throw error
      }
    },
    remove: () => {
      removing ??= api
        .remove(target)
        .then(() => publishWorkbenchImage(scope, { kind: 'remove', id }))
        .catch(removeFailed)
        .finally(() => {
          removing = undefined
        })
      return removing
    }
  }
  return [
    ...nodes,
    {
      id: nodeId,
      type: 'image',
      data,
      position: image.position,
      ...canvasImageDisplaySize(image),
      selectable: false,
      selected: false,
      focusable: false,
      connectable: false,
      dragHandle: '.canvas-image-object'
    }
  ]
}

export function selectWorkbenchImage(nodes: WorkbenchFlowNode[], id: string | null) {
  if (!nodes.some((node) => node.type === 'image' && Boolean(node.selected) !== (node.id === id)))
    return nodes
  return nodes.map((node) =>
    node.type === 'image' && Boolean(node.selected) !== (node.id === id)
      ? { ...node, selected: node.id === id }
      : node
  )
}
