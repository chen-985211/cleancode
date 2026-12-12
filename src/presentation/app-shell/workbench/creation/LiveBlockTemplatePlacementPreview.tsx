import { useImperativeHandle, useLayoutEffect, useState, type Ref } from 'react'
import { flushSync } from 'react-dom'

import type {
  BlockPositionSnapshot,
  CanvasViewportSnapshot
} from '../../../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import type { BlockTemplateSnapshot } from '../../../../contexts/block-graph/application/dto/BlockTemplateSnapshot'
import { BlockTemplatePlacementPreview } from '../../../../contexts/block-graph/presentation/components/BlockTemplatePlacementPreview'
import {
  useWorkbenchCanvasViewport,
  type WorkbenchCanvasViewportStore
} from '../viewport/workbenchCanvasViewportStore'

export interface PlacementPointer {
  readonly clientX: number
  readonly clientY: number
  readonly surface: HTMLElement
  readonly bounds: Pick<DOMRect, 'left' | 'top'>
}

export interface PlacementPreviewHandle {
  readonly moveTo: (pointer: PlacementPointer | null) => void
  readonly pinUntilSettled: (origin: BlockPositionSnapshot, placement: Promise<void>) => void
}

export function LiveBlockTemplatePlacementPreview({
  ref,
  resolvePlacement,
  template,
  viewportStore
}: {
  readonly ref: Ref<PlacementPreviewHandle>
  readonly resolvePlacement: (
    pointer: PlacementPointer,
    viewport: CanvasViewportSnapshot
  ) => {
    readonly origin: BlockPositionSnapshot
    readonly desiredOrigin: BlockPositionSnapshot
  }
  readonly template: BlockTemplateSnapshot
  readonly viewportStore: WorkbenchCanvasViewportStore
}) {
  const [pointer, setPointer] = useState<PlacementPointer | null>(null)
  const [pinnedOrigin, setPinnedOrigin] = useState<BlockPositionSnapshot | null>(null)
  const surface = pointer?.surface
  useLayoutEffect(() => {
    if (!surface) return
    const refresh = () => {
      const bounds = surface.getBoundingClientRect()
      // The sidebar already moved this frame. Correct its local offset before
      // paint so the preview doesn't trail the cursor by one animation frame.
      flushSync(() => {
        setPointer((current) => {
          if (current?.surface !== surface) return current
          if (current.bounds.left === bounds.left && current.bounds.top === bounds.top)
            return current
          return { ...current, bounds }
        })
      })
    }
    // Sidebar motion translates the canvas without resizing it until the end.
    const motion = new MutationObserver(refresh)
    motion.observe(surface, { attributeFilter: ['style', 'data-project-sidebar-motion-state'] })
    const resize = new ResizeObserver(refresh)
    resize.observe(surface)
    return () => {
      motion.disconnect()
      resize.disconnect()
    }
  }, [surface])
  useImperativeHandle(
    ref,
    () => ({
      moveTo: setPointer,
      pinUntilSettled(origin, placement) {
        if (pinnedOrigin) return
        setPinnedOrigin(origin)
        void placement.finally(() => setPinnedOrigin(null))
      }
    }),
    [pinnedOrigin]
  )
  const viewport = useWorkbenchCanvasViewport(viewportStore)
  const placement = pinnedOrigin
    ? { origin: pinnedOrigin }
    : pointer && resolvePlacement(pointer, viewport)
  if (!placement) return null

  return <BlockTemplatePlacementPreview {...placement} template={template} viewport={viewport} />
}
