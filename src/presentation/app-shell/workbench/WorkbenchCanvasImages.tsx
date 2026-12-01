import { createCanvasObjectIdentityKey } from '../../../shared-kernel/domain/value-objects/CanvasObjectIdentity'
import { ViewportPortal, useReactFlow, useStore, type ReactFlowState } from '@xyflow/react'
import { useEffect, useRef, useState } from 'react'
import type {
  CanvasImage,
  CanvasImageApi,
  ImageScope
} from '../../../contexts/canvas-image/application/CanvasImages'
import { CanvasImageObject } from '../../../contexts/canvas-image/presentation/CanvasImageObject'
import {
  imagePasteFiles,
  imagePlacement,
  readPastedImage
} from '../../../contexts/canvas-image/presentation/canvasImageInteraction'
import '../../../contexts/canvas-image/presentation/canvas-images.css'
import { useI18n } from '../../i18n/useI18n'
import type { AppNotificationController } from '../../shared/notifications/appNotifications'
import { readWorkbenchCanvasCreationGeometry } from './viewport/workbenchCanvasSafeViewport'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'

// A paste or save may finish after its originating view has been unmounted and reopened.
type ImageListener = (scope: ImageScope, image: CanvasImage) => void
const imageListeners = new Set<ImageListener>()
function publishImage(scope: ImageScope, image: CanvasImage) {
  for (const listener of imageListeners) listener(scope, image)
}

export function WorkbenchCanvasImages({
  workbench,
  notifications
}: {
  workbench: WorkbenchSnapshot | null
  notifications: AppNotificationController
}) {
  const api = window.cleancode?.canvasImages
  if (!workbench || !api) return null
  const scope = { projectId: workbench.project.id, workspaceId: workbench.graph.workspaceId }
  return (
    <WorkspaceImages
      key={JSON.stringify(scope)}
      scope={scope}
      api={api}
      notifications={notifications}
    />
  )
}
// Keep reference images reachable when the visible canvas is occupied by execution nodes.
function imageLayerOrder(state: ReactFlowState) {
  return state.nodes.reduce((highest, node) => Math.max(highest, node.zIndex ?? 0), 0) + 1
}
function WorkspaceImages({
  api,
  scope,
  notifications
}: {
  api: CanvasImageApi
  scope: ImageScope
  notifications: AppNotificationController
}) {
  const { t } = useI18n()
  const { getViewport, screenToFlowPosition } = useReactFlow()
  const [images, setImages] = useState<CanvasImage[]>([])
  const layerOrder = useStore(imageLayerOrder)
  const marker = useRef<HTMLSpanElement>(null)
  const { projectId, workspaceId } = scope
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    let active = true
    const receive: ImageListener = (owner, image) => {
      if (owner.projectId !== projectId || owner.workspaceId !== workspaceId) return
      setImages((current) =>
        current.some((item) => item.id === image.id)
          ? current.map((item) => (item.id === image.id ? image : item))
          : [...current, image]
      )
    }
    imageListeners.add(receive)
    void api
      .list({ projectId, workspaceId })
      .then((saved) => {
        if (active)
          setImages((current) => [
            ...saved.filter((i) => !current.some((item) => item.id === i.id)),
            ...current
          ])
      })
      .catch(() => {
        if (active) notifications.notify({ kind: 'error', title: t('canvas.image.loadFailed') })
      })
    return () => {
      imageListeners.delete(receive)
      live.current = false
      active = false
    }
  }, [api, projectId, workspaceId, notifications, t])
  useEffect(() => {
    const surface = marker.current?.closest<HTMLElement>('.canvas-surface')
    if (!surface) return
    function focusPane(e: MouseEvent) {
      if (e.target instanceof Element && e.target.matches('.react-flow__pane'))
        surface?.focus({ preventScroll: true })
    }
    function paste(e: ClipboardEvent) {
      if (e.defaultPrevented || !surface || !e.clipboardData) return
      const files = imagePasteFiles(e.target, surface, e.clipboardData.files)
      if (!files.length) return
      e.preventDefault()
      const view = getViewport()
      async function insert() {
        const { safeViewport } = readWorkbenchCanvasCreationGeometry()
        for (const file of files) {
          const original = await readPastedImage(file)
          const image = await api.create({
            projectId,
            workspaceId,
            id: crypto.randomUUID(),
            ...original,
            ...imagePlacement(original, safeViewport, view)
          })
          publishImage({ projectId, workspaceId }, image)
        }
      }
      void insert().catch(() => {
        if (live.current)
          notifications.notify({ kind: 'error', title: t('canvas.image.pasteFailed') })
      })
    }
    surface.addEventListener('click', focusPane)
    surface.addEventListener('paste', paste)
    return () => {
      surface.removeEventListener('click', focusPane)
      surface.removeEventListener('paste', paste)
    }
  }, [api, projectId, workspaceId, getViewport, t, notifications])
  return (
    <>
      <span hidden ref={marker} />
      <ViewportPortal>
        <div className="canvas-image-layer" style={{ zIndex: layerOrder }}>
          {images.map((image) => (
            <CanvasImageObject
              key={createCanvasObjectIdentityKey({
                ...scope,
                objectKind: 'image',
                objectId: image.id
              })}
              api={api}
              scope={scope}
              image={image}
              projectPoint={screenToFlowPosition}
              changed={(next) => publishImage(scope, next)}
              moveFailed={() => {
                if (live.current)
                  notifications.notify({ kind: 'error', title: t('canvas.image.moveFailed') })
              }}
            />
          ))}
        </div>
      </ViewportPortal>
    </>
  )
}
