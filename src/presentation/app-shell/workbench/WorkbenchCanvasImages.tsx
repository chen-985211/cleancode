import { useEffect, useLayoutEffect, useRef } from 'react'
import type {
  CanvasImage,
  CanvasImageApi,
  ImageScope
} from '../../../contexts/canvas-image/application/CanvasImages'
import {
  canvasImageDisplaySize,
  imagePasteFiles,
  pastedImageScale,
  readPastedImage
} from '../../../contexts/canvas-image/presentation/canvasImageInteraction'
import '../../../contexts/canvas-image/presentation/canvas-images.css'
import { useI18n } from '../../i18n/useI18n'
import type { AppNotificationController } from '../../shared/notifications/appNotifications'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'
import { createWorkbenchNodeOccupancy } from '../projections/workbenchNodeOccupancy'
import {
  clearWorkbenchNodeSource,
  refreshWorkbenchNodeSource,
  type WorkbenchSourceProjection
} from '../projections/refreshWorkbenchNodeSource'
import type { WorkbenchNodeStore } from './nodes/workbenchNodeStore'
import {
  applyWorkbenchImageChange,
  imageFlowNodeId,
  publishWorkbenchImage,
  subscribeWorkbenchImages
} from './nodes/image/workbenchImageNodes'
import { readWorkbenchCanvasCreationGeometry } from './viewport/workbenchCanvasSafeViewport'
import { connectImagePasteWorkspace } from './nodes/image/workbenchImagePastePlacement'
import { useSelectedWorkbenchNodeInput } from './nodes/useSelectedWorkbenchNodeInput'
import type { WorkbenchCanvasProps } from './workbenchCanvasProps'
import { resolveWorkbenchNodeRevealViewport } from './viewport/workbenchNodeRevealViewport'
import { transitionWorkbenchViewport } from './viewport/workbenchViewportMotion'

interface Props {
  notifications: AppNotificationController
  nodeStore: WorkbenchNodeStore
  instanceRef: WorkbenchCanvasProps['reactFlowInstanceRef']
}
export function WorkbenchCanvasImages({
  workbench,
  ...props
}: Props & { workbench: WorkbenchSnapshot | null }) {
  const api = window.cleancode?.canvasImages
  if (!workbench || !api) return null
  const scope = { projectId: workbench.project.id, workspaceId: workbench.graph.workspaceId }
  return <WorkspaceImages key={JSON.stringify(scope)} {...props} {...scope} api={api} />
}

function WorkspaceImages({
  api,
  projectId,
  workspaceId,
  nodeStore,
  instanceRef,
  notifications
}: Props & ImageScope & { api: CanvasImageApi }) {
  const { t } = useI18n()
  const marker = useRef<HTMLSpanElement>(null)
  const { activateSelectedWorkbenchNodeInput, cancelSelectedNodeInput } =
    useSelectedWorkbenchNodeInput(instanceRef)
  useLayoutEffect(
    () => () => {
      nodeStore.setNodes((nodes) =>
        clearWorkbenchNodeSource(nodes, { projectId, workspaceId }, 'canvas-images')
      )
    },
    [nodeStore, projectId, workspaceId]
  )
  useEffect(() => {
    const scope = { projectId, workspaceId }
    const surface = marker.current?.closest<HTMLElement>('.canvas-surface')
    let active = true
    const refreshImages = (project: WorkbenchSourceProjection) =>
      nodeStore.setNodes((nodes) =>
        refreshWorkbenchNodeSource(nodes, scope, 'canvas-images', project)
      )
    const removedDuringLoad = new Set<string>()
    let loading = true
    const removeFailed = () =>
      notifications.notify({ kind: 'error', title: t('canvas.image.removeFailed') })
    const unsubscribe = subscribeWorkbenchImages((owner, change) => {
      if (owner.projectId !== projectId || owner.workspaceId !== workspaceId) return
      if (change.kind === 'remove') {
        if (loading) removedDuringLoad.add(change.id)
        const focused = document.activeElement?.closest('.react-flow__node-image')
        if (
          focused?.getAttribute('data-id') === imageFlowNodeId(change.id) &&
          surface?.contains(focused)
        )
          surface.focus({ preventScroll: true })
      }
      refreshImages((nodes) => applyWorkbenchImageChange(nodes, scope, change, api, removeFailed))
    })
    let restoreRequest: Promise<boolean> | null = null
    function restoreImages() {
      if (restoreRequest) return restoreRequest
      loading = true
      restoreRequest = api
        .restore(scope)
        .then(({ images, unreadableIds }) => {
          if (active) {
            if (unreadableIds.length)
              notifications.notify({
                kind: 'warning',
                title: t('canvas.image.partialRestore', { count: unreadableIds.length })
              })
            refreshImages((nodes) =>
              images.reduce(
                (list, image) =>
                  removedDuringLoad.has(image.id)
                    ? list
                    : applyWorkbenchImageChange(
                        list,
                        scope,
                        { kind: 'create', image },
                        api,
                        removeFailed
                      ),
                nodes
              )
            )
          }
          return true
        })
        .catch(() => {
          restoreRequest = null
          if (active) notifications.notify({ kind: 'error', title: t('canvas.image.loadFailed') })
          return false
        })
        .finally(() => {
          loading = false
          removedDuringLoad.clear()
        })
      return restoreRequest
    }
    void restoreImages()
    const scopeKey = projectId + '\0' + workspaceId
    const placement = connectImagePasteWorkspace(scopeKey, { nodeStore, restoreImages })
    let foregroundPaste: { nodeId?: string } | null = null
    const cancelPasteFocus = () => {
      foregroundPaste = null
    }
    function focusPane(event: MouseEvent) {
      if (event.target instanceof Element && event.target.matches('.react-flow__pane'))
        surface?.focus({ preventScroll: true })
    }
    function onDelete(event: KeyboardEvent) {
      if (
        !surface ||
        event.defaultPrevented ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        (event.key !== 'Delete' && event.key !== 'Backspace') ||
        !(event.target instanceof Element)
      )
        return
      const owner = event.target.closest('.react-flow__node-image')
      if (event.target !== surface && !owner) return
      // An immediate Delete while the clipboard image is decoding must never remove the old selection.
      if (foregroundPaste && !foregroundPaste.nodeId) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const selected = nodeStore.getNodes().find((node) => node.type === 'image' && node.selected)
      if (
        selected?.type !== 'image' ||
        (owner &&
          owner.getAttribute('data-id') !== selected.id &&
          foregroundPaste?.nodeId !== selected.id)
      )
        return
      event.preventDefault()
      event.stopPropagation()
      void selected.data.remove()
    }
    function paste(event: ClipboardEvent) {
      const instance = instanceRef.current
      if (!surface || !instance || event.defaultPrevented || !event.clipboardData) return
      const files = imagePasteFiles(event.target, surface, event.clipboardData.files)
      if (!files.length) return
      event.preventDefault()
      cancelSelectedNodeInput()
      const request: typeof foregroundPaste = surface.querySelector(
        '.canvas-image-node[data-editing]'
      )
        ? null
        : {}
      foregroundPaste = request
      const selection = nodeStore.selection.get()
      const view = instance.getViewport()
      const geometry = readWorkbenchCanvasCreationGeometry()
      const graphOccupancy = createWorkbenchNodeOccupancy(
        nodeStore.getNodes().filter((node) => node.type !== 'image')
      )
      const detachedOccupancy = async () => [
        ...graphOccupancy,
        ...(await api.list(scope)).map((image) => ({
          id: imageFlowNodeId(image.id),
          position: image.position,
          size: canvasImageDisplaySize(image)
        }))
      ]
      function reveal(lastImage: CanvasImage) {
        if (
          !active ||
          !request ||
          request !== foregroundPaste ||
          !instance ||
          instanceRef.current !== instance ||
          nodeStore.selection.get() !== selection
        )
          return
        const current = instance.getViewport()
        if (current.x !== view.x || current.y !== view.y || current.zoom !== view.zoom) return
        const node = nodeStore.getNodes().find((node) => node.id === imageFlowNodeId(lastImage.id))
        if (!node) return
        request.nodeId = node.id
        nodeStore.selection.select(node)
        const viewport = resolveWorkbenchNodeRevealViewport({
          ...geometry,
          currentViewport: current,
          targetZoom: current.zoom,
          bounds: { ...lastImage.position, ...canvasImageDisplaySize(lastImage) }
        })
        const completion =
          viewport.x !== current.x || viewport.y !== current.y
            ? transitionWorkbenchViewport(instance, {
                type: 'set-viewport',
                viewport,
                intent: { type: 'quick' }
              })
            : Promise.resolve(true)
        activateSelectedWorkbenchNodeInput(node.id, completion, node)
      }
      async function insert() {
        let lastImage: CanvasImage | undefined
        try {
          for (const file of files) {
            const original = await readPastedImage(file)
            const { creation, occupiedRects } = await placement.readPlacement(detachedOccupancy)
            const scale = pastedImageScale(original, geometry.safeViewport, view.zoom)
            const reservation = creation.reserve({
              ...geometry,
              currentViewport: view,
              occupiedRects,
              projectedNodeIds: occupiedRects.map((rect) => rect.id),
              nodeSize: { width: original.width * scale, height: original.height * scale },
              scopeKey
            })
            try {
              const image = await api.create({
                ...scope,
                ...original,
                id: crypto.randomUUID(),
                scale,
                position: reservation.position
              })
              creation.commit(reservation.reservationId, imageFlowNodeId(image.id))
              publishWorkbenchImage(scope, { kind: 'create', image })
              lastImage = image
            } catch (error) {
              creation.release(reservation.reservationId)
              throw error
            }
          }
        } finally {
          if (lastImage) reveal(lastImage)
          if (foregroundPaste === request && !request?.nodeId) foregroundPaste = null
        }
      }
      void placement.enqueue(insert).catch(() => {
        if (active) notifications.notify({ kind: 'error', title: t('canvas.image.pasteFailed') })
      })
    }
    surface?.addEventListener('click', focusPane)
    surface?.ownerDocument.addEventListener('paste', paste)
    surface?.addEventListener('keydown', onDelete)
    const focusIntent = new AbortController()
    const options = { capture: true, signal: focusIntent.signal }
    for (const event of ['pointerdown', 'focusin', 'wheel']) {
      document.addEventListener(event, cancelPasteFocus, options)
    }
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Delete' && event.key !== 'Backspace') cancelPasteFocus()
      },
      options
    )
    window.addEventListener('blur', cancelPasteFocus, options)
    return () => {
      active = false
      focusIntent.abort()
      placement.disconnect()
      unsubscribe()
      surface?.ownerDocument.removeEventListener('paste', paste)
      surface?.removeEventListener('keydown', onDelete)
      surface?.removeEventListener('click', focusPane)
    }
  }, [
    api,
    projectId,
    workspaceId,
    nodeStore,
    notifications,
    instanceRef,
    activateSelectedWorkbenchNodeInput,
    cancelSelectedNodeInput,
    t
  ])
  return <span hidden ref={marker} />
}
