import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createWorkbenchNodeStore } from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeStore'
import { applyWorkbenchImageChange } from '../../../src/presentation/app-shell/workbench/nodes/image/workbenchImageNodes'
import type {
  CanvasImage,
  CanvasImageApi
} from '../../../src/contexts/canvas-image/application/CanvasImages'
import { WorkbenchCanvasImages } from '../../../src/presentation/app-shell/workbench/WorkbenchCanvasImages'
import { ignoreAppNotifications } from '../../../src/presentation/shared/notifications/appNotifications'
import type { WorkbenchSnapshot } from '../../../src/presentation/app-shell/types/workbenchSnapshot'
import * as interaction from '../../../src/contexts/canvas-image/presentation/canvasImageInteraction'
import * as geometry from '../../../src/presentation/app-shell/workbench/viewport/workbenchCanvasSafeViewport'
import * as motion from '../../../src/presentation/app-shell/workbench/viewport/workbenchViewportMotion'
import type { WorkbenchCanvasProps } from '../../../src/presentation/app-shell/workbench/workbenchCanvasProps'
import { imageFlowNodeId } from '../../../src/presentation/app-shell/workbench/nodes/image/workbenchImageNodes'

const instanceRef = {
  current: {
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    getNode: () => undefined,
    getNodes: () => []
  }
} as unknown as WorkbenchCanvasProps['reactFlowInstanceRef']

it.each([false, true])(
  'delivers a pending paste only to its physical workspace (returned before commit: %s)',
  async (returnEarly) => {
    let finish!: (image: CanvasImage) => void
    const nodeStore = createWorkbenchNodeStore()
    const api: CanvasImageApi = {
      list: vi.fn(async () => []),
      restore: vi.fn(async () => ({ images: [], unreadableIds: [] })),
      read: vi.fn(),
      edit: vi.fn(),
      move: vi.fn(),
      remove: vi.fn(),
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
          <WorkbenchCanvasImages
            instanceRef={instanceRef}
            workbench={workbench}
            notifications={ignoreAppNotifications}
            nodeStore={nodeStore}
          />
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
    expect(nodeStore.getNodes().map((node) => node.data.identity.objectId)).toEqual(
      returnEarly ? [image.id] : []
    )
  }
)

it('keeps the last drop on screen when a previous move completes after the next drop', () => {
  const scope = { projectId: 'p', workspaceId: 'w' }
  const api: CanvasImageApi = {
    list: vi.fn(),
    restore: vi.fn(),
    read: vi.fn(),
    edit: vi.fn(),
    move: vi.fn(),
    create: vi.fn(),
    remove: vi.fn()
  }
  const image: CanvasImage = {
    id: crypto.randomUUID(),
    width: 80,
    height: 40,
    scale: 1,
    revision: 0,
    position: { x: 10, y: 20 },
    edit: { crop: { x: 0, y: 0, width: 80, height: 40 }, strokes: [] }
  }
  const initial = applyWorkbenchImageChange([], scope, { kind: 'create', image }, api, vi.fn())
  const firstDrop = { x: 90, y: 65 }
  // The second drag has already brought the image back to its starting point.
  const released = initial.map((node) => ({ ...node, position: image.position, dragging: false }))
  const afterFirst = applyWorkbenchImageChange(
    released,
    scope,
    {
      kind: 'move',
      image: { ...image, position: firstDrop }
    },
    api,
    vi.fn()
  )
  expect(afterFirst[0]!.position).toEqual(image.position)
})

it.each(['stay', 'leave', 'return'] as const)(
  'keeps consecutive pastes separate and ignores Delete while decoding (%s)',
  async (navigation) => {
    const originalApi = window.cleancode
    onTestFinished(() => {
      Object.defineProperty(window, 'cleancode', { configurable: true, value: originalApi })
      vi.restoreAllMocks()
    })
    const original: CanvasImage = {
      id: crypto.randomUUID(),
      width: 160,
      height: 100,
      scale: 1,
      revision: 0,
      position: { x: 10, y: 10 },
      edit: { crop: { x: 0, y: 0, width: 160, height: 100 }, strokes: [] }
    }
    const saved = [original]
    let decode!: () => void
    const decoding = new Promise<void>((resolve) => {
      decode = resolve
    })
    vi.spyOn(interaction, 'readPastedImage').mockImplementation(async () => {
      await decoding
      return { width: 160, height: 100, png: 'pixels' }
    })
    vi.spyOn(geometry, 'readWorkbenchCanvasCreationGeometry').mockReturnValue({
      canvasSize: { width: 400, height: 300 },
      safeViewport: { x: 0, y: 0, width: 400, height: 300 }
    })
    const reveal = vi.spyOn(motion, 'transitionWorkbenchViewport').mockResolvedValue(true)
    const api: CanvasImageApi = {
      list: vi.fn(async ({ workspaceId }) => (workspaceId === 'a' ? [...saved] : [])),
      restore: vi.fn(async (scope) => ({ images: await api.list(scope), unreadableIds: [] })),
      edit: vi.fn(),
      move: vi.fn(),
      read: vi.fn(),
      remove: vi.fn(async () => {}),
      create: vi.fn(async (command) => {
        expect(command.workspaceId).toBe('a')
        const image = { ...original, id: command.id, position: command.position }
        saved.push(image)
        return image
      })
    }
    Object.defineProperty(window, 'cleancode', { configurable: true, value: { canvasImages: api } })
    const store = createWorkbenchNodeStore()
    const minZoomInstance = {
      current: { ...instanceRef.current, getViewport: () => ({ x: 0, y: 0, zoom: 0.35 }) }
    } as typeof instanceRef
    function view(workspaceId: string) {
      const wb = { project: { id: 'p' }, graph: { workspaceId } } as WorkbenchSnapshot
      return (
        <div className="canvas-surface" tabIndex={-1} data-testid="surface">
          <WorkbenchCanvasImages
            instanceRef={minZoomInstance}
            workbench={wb}
            nodeStore={store}
            notifications={ignoreAppNotifications}
          />
        </div>
      )
    }
    const mounted = render(view('a'))
    const surface = screen.getByTestId('surface')
    await waitFor(() => expect(store.getNodes()).toHaveLength(1))
    act(() => store.selection.select({ type: 'image', id: imageFlowNodeId(original.id) }))
    surface.focus()
    const clipboardData = { files: [new File(['x'], 'x.png', { type: 'image/png' })] }
    fireEvent.paste(surface, { clipboardData })
    fireEvent.keyDown(surface, { key: 'Delete' })
    expect(api.remove).not.toHaveBeenCalled()
    fireEvent.paste(surface, { clipboardData })
    if (navigation !== 'stay') mounted.rerender(view('b'))
    if (navigation === 'return') mounted.rerender(view('a'))
    await act(async () => decode())
    await waitFor(() => expect(saved).toHaveLength(3))
    expect(new Set(saved.map((image) => JSON.stringify(image.position))).size).toBe(3)
    expect(
      store
        .getNodes()
        .filter((n) => n.selected)
        .map((n) => n.id)
    ).toEqual(navigation === 'stay' ? [imageFlowNodeId(saved[2]!.id)] : [])
    expect(
      reveal.mock.calls.every(
        ([, cmd]) => cmd.type === 'set-viewport' && cmd.viewport.zoom === 0.35
      )
    ).toBe(true)
  }
)

it.each([false, true])(
  'waits for restored occupancy before placing and revealing a paste (initial restore failed: %s)',
  async (retry) => {
    const scope = { projectId: 'p', workspaceId: 'w' }
    const existing: CanvasImage = {
      id: crypto.randomUUID(),
      width: 400,
      height: 300,
      scale: 1,
      position: { x: 0, y: 0 },
      revision: 0,
      edit: { crop: { x: 0, y: 0, width: 400, height: 300 }, strokes: [] }
    }
    let finishRestore!: (images: CanvasImage[]) => void
    const restored = new Promise<CanvasImage[]>((resolve) => {
      finishRestore = resolve
    })
    const api: CanvasImageApi = {
      list: vi.fn(() => restored),
      restore: vi.fn(async () => ({ images: await restored, unreadableIds: ['unreadable'] })),
      read: vi.fn(),
      edit: vi.fn(),
      move: vi.fn(),
      remove: vi.fn(),
      create: vi.fn(async (command) => ({
        ...existing,
        id: command.id,
        position: command.position,
        scale: command.scale
      }))
    }
    const original = window.cleancode
    if (retry) vi.mocked(api.restore).mockRejectedValueOnce(new Error('directory unavailable'))
    const notify = vi.fn(() => '')
    Object.defineProperty(window, 'cleancode', { configurable: true, value: { canvasImages: api } })
    onTestFinished(() => {
      Object.defineProperty(window, 'cleancode', { configurable: true, value: original })
      vi.restoreAllMocks()
    })
    vi.spyOn(geometry, 'readWorkbenchCanvasCreationGeometry').mockReturnValue({
      canvasSize: { width: 400, height: 300 },
      safeViewport: { x: 0, y: 0, width: 400, height: 300 }
    })
    vi.spyOn(interaction, 'readPastedImage').mockResolvedValue({
      width: 400,
      height: 300,
      png: 'pixels'
    })
    const reveal = vi.spyOn(motion, 'transitionWorkbenchViewport').mockResolvedValue(true)
    const store = createWorkbenchNodeStore()
    const workbench = {
      project: { id: scope.projectId },
      graph: { workspaceId: scope.workspaceId }
    } as WorkbenchSnapshot
    render(
      <div className="canvas-surface" data-testid="surface">
        <WorkbenchCanvasImages
          workbench={workbench}
          nodeStore={store}
          instanceRef={instanceRef}
          notifications={{ ...ignoreAppNotifications, notify }}
        />
      </div>
    )
    if (retry)
      await waitFor(() =>
        expect(notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' }))
      )
    await act(async () =>
      fireEvent.paste(screen.getByTestId('surface'), {
        clipboardData: { files: [new File(['x'], 'p.png', { type: 'image/png' })] }
      })
    )
    expect(api.create).not.toHaveBeenCalled()
    await act(async () => finishRestore([existing]))
    await waitFor(() => expect(store.getNodes()).toHaveLength(2))
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'warning' }))
    const added = store.getNodes()[1]!
    expect(added.selected).toBe(true)
    expect(added.position).not.toEqual(existing.position)
    expect(reveal).toHaveBeenCalledWith(
      instanceRef.current,
      expect.objectContaining({
        type: 'set-viewport',
        viewport: { x: 0 - added.position.x, y: 0 - added.position.y, zoom: 1 }
      })
    )
  }
)
