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
import { createWorkbenchNodeCreationCoordinator } from './creation/workbenchNodeCreationCoordinator'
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
    void api
      .list(scope)
      .then((saved) => {
        if (active)
          refreshImages((nodes) =>
            saved.reduce(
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
      })
      .catch(() => {
        if (active) notifications.notify({ kind: 'error', title: t('canvas.image.loadFailed') })
      })
      .finally(() => {
        loading = false
        removedDuringLoad.clear()
      })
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
      const selected = nodeStore.getNodes().find((node) => node.type === 'image' && node.selected)
      if (selected?.type !== 'image' || (owner && owner.getAttribute('data-id') !== selected.id))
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
      const view = instance.getViewport()
      const geometry = readWorkbenchCanvasCreationGeometry()
      const occupied = nodeStore.getNodes()
      const detachedCreation = createWorkbenchNodeCreationCoordinator()
      async function insert() {
        let lastImage: CanvasImage | undefined
        for (const file of files) {
          const original = await readPastedImage(file)
          const nodes = active ? nodeStore.getNodes() : occupied
          const creation = active ? nodeStore.creation : detachedCreation
          const scale = pastedImageScale(original, geometry.safeViewport, view.zoom)
          const reservation = creation.reserve({
            ...geometry,
            currentViewport: view,
            occupiedRects: createWorkbenchNodeOccupancy(nodes),
            projectedNodeIds: nodes.map((node) => node.id),
            nodeSize: { width: original.width * scale, height: original.height * scale },
            scopeKey: projectId + '\0' + workspaceId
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
        if (!active || !lastImage || !instance || instanceRef.current !== instance) return
        const current = instance.getViewport()
        if (current.x !== view.x || current.y !== view.y || current.zoom !== view.zoom) return
        const viewport = resolveWorkbenchNodeRevealViewport({
          ...geometry,
          currentViewport: current,
          targetZoom: current.zoom,
          bounds: { ...lastImage.position, ...canvasImageDisplaySize(lastImage) }
        })
        if (viewport.x !== current.x || viewport.y !== current.y)
          void transitionWorkbenchViewport(instance, {
            type: 'set-viewport',
            viewport,
            intent: { type: 'quick' }
          })
      }
      void insert().catch(() => {
        if (active) notifications.notify({ kind: 'error', title: t('canvas.image.pasteFailed') })
      })
    }
    surface?.addEventListener('click', focusPane)
    surface?.addEventListener('paste', paste)
    surface?.addEventListener('keydown', onDelete)
    return () => {
      active = false
      unsubscribe()
      surface?.removeEventListener('paste', paste)
      surface?.removeEventListener('keydown', onDelete)
      surface?.removeEventListener('click', focusPane)
    }
  }, [api, projectId, workspaceId, nodeStore, notifications, instanceRef, t])
  return <span hidden ref={marker} />
}
