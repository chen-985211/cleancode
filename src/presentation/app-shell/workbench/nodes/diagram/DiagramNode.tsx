import { useStore, type NodeProps } from '@xyflow/react'
import { DiagramView } from '../../../../../contexts/canvas-diagram/presentation/DiagramView'
import { createCanvasObjectIdentityKey } from '../../../../../shared-kernel/domain/value-objects/CanvasObjectIdentity'
import type { CanvasDiagramFlowNode } from '../../../types/canvasDiagramFlowNode'
import { readWorkbenchCanvasCreationGeometry } from '../../viewport/workbenchCanvasSafeViewport'
import { useDiagramRecipients } from './diagramRecipients'

function safeArea() {
  return readWorkbenchCanvasCreationGeometry().safeViewport
}

export function DiagramNode({
  data,
  selected,
  positionAbsoluteX,
  positionAbsoluteY
}: NodeProps<CanvasDiagramFlowNode>) {
  const recipients = useDiagramRecipients(data.identity)
  const transform = useStore((state) => (selected ? state.transform : undefined))
  const width = useStore((state) => state.width)
  const height = useStore((state) => state.height)
  return (
    <DiagramView
      key={createCanvasObjectIdentityKey(data.identity)}
      previous={data.previous}
      readSource={data.readSource}
      diagram={data.diagram}
      scene={data.scene}
      selected={selected}
      viewport={
        transform && {
          x: transform[0] + positionAbsoluteX * transform[2],
          y: transform[1] + positionAbsoluteY * transform[2],
          zoom: transform[2],
          width,
          height,
          safeArea
        }
      }
      navigate={data.navigate}
      openSource={data.openSource}
      remove={data.remove}
      revealAgent={data.revealAgent}
      recipients={recipients}
    />
  )
}
