import { renderHook } from '@testing-library/react'
import type { WorkbenchFlowNode } from '../../../src/presentation/app-shell/types/workbenchFlowNode'
import {
  createWorkbenchNodeStore,
  useWorkspaceNodeStore
} from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeStore'

describe('workbench node store', () => {
  it('projects each workspace once on a round trip without reusing stale selection or writers', () => {
    const main = { projectId: 'project', workspaceId: 'main' }
    const renderCanvas = vi.fn()
    const view = renderHook(
      (scope: typeof main) => {
        const store = useWorkspaceNodeStore(scope)
        renderCanvas(scope.workspaceId)
        return store
      },
      { initialProps: main }
    )
    const firstVisit = view.result.current
    firstVisit.selection.select({ id: 'terminal-1', type: 'terminal' })
    view.rerender({ ...main, workspaceId: 'branch' })
    view.rerender(main)
    firstVisit.setNodes([{ id: 'terminal-1', type: 'terminal', data: {} } as WorkbenchFlowNode])
    expect(view.result.current.selection.get()).toEqual({})
    expect(view.result.current.getNodes()).toEqual([])
    expect(renderCanvas.mock.calls).toEqual([['main'], ['branch'], ['main']])
  })

  it('isolates selection and pending projections by both project and workspace', () => {
    const initial = { projectId: 'project', workspaceId: 'main' }
    const view = renderHook((scope: typeof initial) => useWorkspaceNodeStore(scope), {
      initialProps: initial
    })
    const original = view.result.current
    original.selection.select({ id: 'shared-id', type: 'terminal' })
    view.rerender({ ...initial })
    expect(view.result.current).toBe(original)
    view.rerender({ ...initial, workspaceId: 'branch' })
    const branch = view.result.current
    expect(branch.selection.get()).toEqual({})
    original.setNodes([{ id: 'shared-id', type: 'terminal', data: {} } as WorkbenchFlowNode])
    expect(branch.getNodes()).toEqual([])
    view.rerender({ projectId: 'second', workspaceId: 'branch' })
    expect(view.result.current).not.toBe(branch)
  })

  it('keeps a parked terminal visually unselected until its group expands', () => {
    const object = {
      id: 'one',
      type: 'terminal',
      data: { isSelected: false },
      selected: false
    } as WorkbenchFlowNode
    const store = createWorkbenchNodeStore([object])
    store.selection.select(object)
    store.setNodes([
      { ...object, data: { ...object.data, isParkedInCollapsedGroup: true } } as WorkbenchFlowNode
    ])
    expect(store.selection.get()).toEqual({ terminal: ['one'] })
    expect(store.getNodes()[0]?.selected).toBe(false)
    expect(store.getNodes()[0]?.data.isSelected).toBe(false)
    store.setNodes([object])
    expect(store.getNodes()[0]?.selected).toBe(true)
  })

  it('keeps the selection through a refresh and forgets it when the selected node is removed', () => {
    const object = {
      id: 'image:one',
      type: 'image',
      data: {},
      selected: false
    } as WorkbenchFlowNode
    const store = createWorkbenchNodeStore([object])
    store.selection.select(object)
    store.setNodes([{ ...object, position: { x: 80, y: 60 } }])
    expect(store.getNodes()[0]?.selected).toBe(true)
    store.setNodes([])
    store.setNodes([object])
    expect(store.selection.get()).toEqual({})
    expect(store.getNodes()[0]?.selected).toBe(false)
  })

  it('publishes only referentially new node snapshots', () => {
    const nodes = [{ id: 'terminal-1', position: { x: 0, y: 0 } }] as WorkbenchFlowNode[]
    const store = createWorkbenchNodeStore(nodes)
    const listener = vi.fn()
    store.subscribe(listener)

    store.setNodes((current) => current)
    expect(listener).not.toHaveBeenCalled()

    const nextNodes = [...nodes]
    store.setNodes(nextNodes)

    expect(listener).toHaveBeenCalledOnce()
    expect(store.getNodes()).toBe(nextNodes)
  })
})
