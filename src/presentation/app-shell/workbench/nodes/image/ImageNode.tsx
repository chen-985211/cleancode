import { useStore, type NodeProps } from '@xyflow/react'
import { CanvasImageObject } from '../../../../../contexts/canvas-image/presentation/CanvasImageObject'
import type { CanvasImageFlowNode } from '../../../types/canvasImageFlowNode'

export function ImageNode({ data, selected }: NodeProps<CanvasImageFlowNode>) {
  const zoom = useStore((state) => state.transform[2])
  return <CanvasImageObject {...data} selected={selected} controlScale={1 / zoom} />
}
