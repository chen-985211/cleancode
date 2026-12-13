import { act, render, waitFor } from '@testing-library/react'
import { createWorkbenchNodeStore } from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeStore'
import { WorkbenchCanvasDiagrams } from '../../../src/presentation/app-shell/workbench/WorkbenchCanvasDiagrams'
import {
  projectCanvasLayerReferences,
  restoreCanvasLayerNodeOrder
} from '../../../src/presentation/app-shell/workbench/workbenchCanvasLayerOrder'
import { ignoreAppNotifications } from '../../../src/presentation/shared/notifications/appNotifications'
import type { WorkbenchSnapshot } from '../../../src/presentation/app-shell/types/workbenchSnapshot'
import type {
  Diagram,
  DiagramApi,
  DiagramChange
} from '../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import { createDeferred } from '../../fixtures/deferred'

it('keeps diagram identities in the layer order while the independent feed loads', () => {
  const order = [
    { kind: 'diagram', diagramId: 'diagram-123' },
    { kind: 'image', imageId: 'a' }
  ] as const
  expect(projectCanvasLayerReferences(restoreCanvasLayerNodeOrder(order), [], null, order)).toEqual(
    order
  )
})

it('ignores stale responses and other workspaces, selects creations only and reverts rejected drops', async () => {
  const scope = { projectId: 'p', workspaceId: 'a' }
  const diagram: Diagram = {
    id: 'diagram-' + crypto.randomUUID(),
    revision: 1,
    title: 'Test',
    agentId: 'a',
    position: { x: 10, y: 20 },
    nodes: [{ id: 'one', label: 'One' }],
    edges: []
  }
  const initial = createDeferred<{ diagrams: Diagram[]; unreadableIds: string[] }>()
  let changed!: (event: DiagramChange) => void
  let current = [diagram]
  const api: DiagramApi = {
    onChanged: (fn) => {
      changed = fn
      return vi.fn()
    },
    restore: vi
      .fn<DiagramApi['restore']>(async () => ({ diagrams: current, unreadableIds: [] }))
      .mockReturnValueOnce(initial.promise),
    move: vi.fn().mockRejectedValue(new Error('disk')),
    remove: vi.fn()
  }
  const original = window.cleancode
  Object.defineProperty(window, 'cleancode', { configurable: true, value: { canvasDiagrams: api } })
  onTestFinished(() => {
    Object.defineProperty(window, 'cleancode', { configurable: true, value: original })
  })
  const store = createWorkbenchNodeStore()
  const instanceRef = { current: null }
  const fileTarget = { current: null }
  const notifications = { ...ignoreAppNotifications, notify: vi.fn(() => 'notice') }
  const renderWorkspace = (workspaceId: string) => (
    <WorkbenchCanvasDiagrams
      fileTarget={fileTarget}
      notifications={notifications}
      nodeStore={store}
      instanceRef={instanceRef}
      workbench={{ project: { id: 'p' }, graph: { workspaceId } } as WorkbenchSnapshot}
    />
  )
  const view = render(renderWorkspace('a'))
  await act(async () => changed({ ...scope, workspaceId: 'b' }))
  expect(api.restore).toHaveBeenCalledTimes(1)
  await act(async () => changed({ ...scope, createdId: diagram.id }))
  await act(async () => initial.resolve({ diagrams: [], unreadableIds: [] }))
  const node = store.getNodes()[0]!
  expect(node).toMatchObject({ id: diagram.id, type: 'diagram', selected: true })
  if (node.type !== 'diagram') throw Error()
  const narrow = node.width!
  const nodes = Array.from({ length: 8 }, (_, i) => ({ id: String(i), label: 'Step ' + i }))
  const edges = nodes.slice(1).map((n, i) => ({ from: String(i), to: n.id }))
  current = [{ ...diagram, revision: 2, nodes, edges }]
  await act(async () => changed(scope))
  const wide = store.getNodes()[0]!
  expect(wide.width).toBeGreaterThan(narrow)
  expect(wide).toMatchObject({ selected: true, position: diagram.position })
  const children = nodes.map((n) => ({ ...n, parentId: 'one' }))
  current = [{ ...diagram, revision: 3, nodes: [...diagram.nodes, ...children], edges }]
  await act(async () => changed(scope))
  act(() => node.data.navigate('one'))
  expect(store.getNodes()[0]).toMatchObject({
    width: wide.width,
    selected: true,
    position: diagram.position
  })
  await act(async () => changed(scope))
  expect(store.getNodes()[0]?.width).toBe(wide.width)
  current = [diagram]
  await act(async () => changed(scope))
  expect(store.getNodes()[0]?.width).toBe(narrow)
  const position = { x: 500, y: 500 }
  const previous = createDeferred<void>()
  vi.mocked(api.move)
    .mockImplementationOnce(async () => {
      await previous.promise
      throw new Error('old request')
    })
    .mockResolvedValueOnce({ ...diagram, position })
  const stale = node.data.move({ x: 400, y: 300 })
  await node.data.move(position)
  previous.resolve()
  await expect(stale).rejects.toThrow('old request')
  expect(notifications.notify).not.toHaveBeenCalled()
  store.setNodes([{ ...node, position }])
  await act(async () => {
    await expect(node.data.move(position)).rejects.toThrow('disk')
  })
  await waitFor(() => expect(store.getNodes()[0]?.position).toEqual(diagram.position))
  expect(notifications.notify).toHaveBeenCalledExactlyOnceWith({
    kind: 'error',
    title: '无法移动图解'
  })
  current = []
  view.rerender(renderWorkspace('b'))
  expect(store.getNodes()).toEqual([])
})
