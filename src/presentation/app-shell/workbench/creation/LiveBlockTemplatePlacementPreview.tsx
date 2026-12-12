import { useImperativeHandle, useState, type Ref } from 'react'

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

export interface PlacementPreviewHandle {
  readonly moveTo: (point: BlockPositionSnapshot | null) => void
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
    point: BlockPositionSnapshot,
    viewport: CanvasViewportSnapshot
  ) => {
    readonly origin: BlockPositionSnapshot
    readonly desiredOrigin: BlockPositionSnapshot
  }
  readonly template: BlockTemplateSnapshot
  readonly viewportStore: WorkbenchCanvasViewportStore
}) {
  // Keep the pointer local to this layer. A viewport update must reproject even
  // when the pointer hasn't moved since the last pan or zoom.
  const [pointer, setPointer] = useState<BlockPositionSnapshot | null>(null)
  const [pinnedOrigin, setPinnedOrigin] = useState<BlockPositionSnapshot | null>(null)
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
