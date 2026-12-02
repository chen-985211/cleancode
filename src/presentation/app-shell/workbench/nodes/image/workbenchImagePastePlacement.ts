import type { WorkbenchNodeStore } from '../workbenchNodeStore'
import { createWorkbenchNodeOccupancy } from '../../../projections/workbenchNodeOccupancy'
import { createWorkbenchNodeCreationCoordinator } from '../../creation/workbenchNodeCreationCoordinator'
import type { WorkbenchCanvasRect } from '../../creation/workbenchNodeCreationPolicy'

interface MountedCanvas {
  readonly nodeStore: WorkbenchNodeStore
  restoreImages(): Promise<boolean>
}
interface PasteWorkspace {
  canvas?: MountedCanvas
  tail?: Promise<void>
  readonly detachedCreation: ReturnType<typeof createWorkbenchNodeCreationCoordinator>
}

const workspaces = new Map<string, PasteWorkspace>()

// A paste belongs to its physical workspace even if the user leaves and returns during decoding.
export function connectImagePasteWorkspace(key: string, canvas: MountedCanvas) {
  const workspace: PasteWorkspace = workspaces.get(key) ?? {
    detachedCreation: createWorkbenchNodeCreationCoordinator()
  }
  workspaces.set(key, workspace)
  workspace.canvas = canvas
  const release = () => {
    if (!workspace.canvas && !workspace.tail) workspaces.delete(key)
  }
  return {
    disconnect() {
      if (workspace.canvas === canvas) workspace.canvas = undefined
      release()
    },
    enqueue(insert: () => Promise<void>) {
      const run = (workspace.tail ?? Promise.resolve()).catch(() => undefined).then(insert)
      workspace.tail = run
      return run.finally(() => {
        if (workspace.tail === run) workspace.tail = undefined
        release()
      })
    },
    async readPlacement(readDetachedOccupancy: () => Promise<WorkbenchCanvasRect[]>) {
      for (;;) {
        const current = workspace.canvas
        if (current) {
          const restored = await current.restoreImages()
          if (current !== workspace.canvas) continue
          if (!restored) throw new Error('Canvas image positions are unavailable.')
          return {
            creation: current.nodeStore.creation,
            occupiedRects: createWorkbenchNodeOccupancy(current.nodeStore.getNodes())
          }
        }
        const occupiedRects = await readDetachedOccupancy()
        if (!workspace.canvas) return { creation: workspace.detachedCreation, occupiedRects }
      }
    }
  }
}
