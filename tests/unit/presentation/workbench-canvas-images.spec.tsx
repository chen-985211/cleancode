import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import type {
  CanvasImage,
  CanvasImageApi
} from '../../../src/contexts/canvas-image/application/CanvasImages'
import { WorkbenchCanvasImages } from '../../../src/presentation/app-shell/workbench/WorkbenchCanvasImages'
import { ignoreAppNotifications } from '../../../src/presentation/shared/notifications/appNotifications'
import type { WorkbenchSnapshot } from '../../../src/presentation/app-shell/types/workbenchSnapshot'
import * as interaction from '../../../src/contexts/canvas-image/presentation/canvasImageInteraction'
import * as geometry from '../../../src/presentation/app-shell/workbench/viewport/workbenchCanvasSafeViewport'

vi.mock('@xyflow/react', () => ({
  useStore: (selector: (state: { nodes: never[] }) => number) => selector({ nodes: [] }),
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useReactFlow: () => ({
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    screenToFlowPosition: vi.fn()
  })
}))
vi.mock('../../../src/contexts/canvas-image/presentation/CanvasImageObject', () => ({
  CanvasImageObject: ({ image }: { image: CanvasImage }) => <span>{image.id}</span>
}))

it.each([false, true])(
  'delivers a pending paste only to its physical workspace (returned before commit: %s)',
  async (returnEarly) => {
    let finish!: (image: CanvasImage) => void
    const api: CanvasImageApi = {
      list: vi.fn(async () => []),
      read: vi.fn(),
      edit: vi.fn(),
      move: vi.fn(),
      create: vi.fn(
        () =>
          new Promise<CanvasImage>((resolve) => {
            finish = resolve
          })
      )
    }
    const originalApi = window.cleancode
    Object.defineProperty(window, 'cleancode', { configurable: true, value: { canvasImages: api } })
    onTestFinished(() => {
      Object.defineProperty(window, 'cleancode', { configurable: true, value: originalApi })
      vi.restoreAllMocks()
    })
    vi.spyOn(interaction, 'readPastedImage').mockResolvedValue({
      width: 2,
      height: 1,
      png: 'pixels'
    })
    vi.spyOn(geometry, 'readWorkbenchCanvasCreationGeometry').mockReturnValue({
      canvasSize: { width: 800, height: 600 },
      safeViewport: { x: 10, y: 10, width: 780, height: 580 }
    })
    function canvas(workspaceId: string) {
      const workbench = { project: { id: 'p' }, graph: { workspaceId } } as WorkbenchSnapshot
      return (
        <div className="canvas-surface" data-testid="surface">
          <WorkbenchCanvasImages workbench={workbench} notifications={ignoreAppNotifications} />
        </div>
      )
    }
    const view = render(canvas('a'))
    fireEvent.paste(screen.getByTestId('surface'), {
      clipboardData: { files: [new File(['x'], 'x.png', { type: 'image/png' })] }
    })
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith(
        expect.objectContaining({ projectId: 'p', workspaceId: 'a' })
      )
    )
    view.rerender(canvas('b'))
    if (returnEarly) view.rerender(canvas('a'))
    const image: CanvasImage = {
      id: crypto.randomUUID(),
      width: 2,
      height: 1,
      scale: 1,
      position: { x: 0, y: 0 },
      revision: 0,
      edit: { crop: { x: 0, y: 0, width: 2, height: 1 }, strokes: [] }
    }
    await act(async () => finish(image))
    if (returnEarly) expect(screen.getByText(image.id)).toBeInTheDocument()
    else expect(screen.queryByText(image.id)).toBeNull()
  }
)
