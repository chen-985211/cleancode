import type { ComponentProps } from 'react'
import { WorkbenchCanvasDiagrams } from './WorkbenchCanvasDiagrams'
import { WorkbenchCanvasImages } from './WorkbenchCanvasImages'

export function WorkbenchCanvasAssets({
  fileTarget,
  ...common
}: ComponentProps<typeof WorkbenchCanvasDiagrams>) {
  return (
    <>
      <WorkbenchCanvasDiagrams {...common} fileTarget={fileTarget} />
      <WorkbenchCanvasImages {...common} />
    </>
  )
}
