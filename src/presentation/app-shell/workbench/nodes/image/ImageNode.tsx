import { useStore, type NodeProps } from '@xyflow/react'
import { CanvasImageObject } from '../../../../../contexts/canvas-image/presentation/CanvasImageObject'
import { createCanvasObjectIdentityKey } from '../../../../../shared-kernel/domain/value-objects/CanvasObjectIdentity'
import type { CanvasImageFlowNode } from '../../../types/canvasImageFlowNode'
import { WorkbenchNodeSelectionVeil } from '../WorkbenchNodeSelectionVeil'

export function ImageNode({
  data,
  selected,
  positionAbsoluteX,
  positionAbsoluteY
}: NodeProps<CanvasImageFlowNode>) {
  const [x, y, zoom] = useStore((state) => state.transform)
  const paneWidth = useStore((state) => state.width)
  const paneHeight = useStore((state) => state.height)
  return (
    <CanvasImageObject
      key={createCanvasObjectIdentityKey(data.identity)}
      {...data}
      selected={selected}
      controlScale={1 / zoom}
      viewport={{
        nodeLeft: x + positionAbsoluteX * zoom,
        nodeTop: y + positionAbsoluteY * zoom,
        width: paneWidth,
        height: paneHeight
      }}
    >
      {selected && <WorkbenchNodeSelectionVeil />}
    </CanvasImageObject>
  )
}
