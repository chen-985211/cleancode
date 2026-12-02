import { act, renderHook } from '@testing-library/react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import type { WorkbenchFlowNode } from '../../../src/presentation/app-shell/types/workbenchFlowNode'
import { workbenchNodeBehaviors } from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeBehavior'
import { createWorkbenchNodeStore } from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeStore'
import { useWorkbenchNodeSelection } from '../../../src/presentation/app-shell/workbench/nodes/useWorkbenchNodeSelection'
import { useWorkbenchSelectionFields } from '../../../src/presentation/app-shell/workbench/nodes/workbenchSelectionState'

type Kind = WorkbenchFlowNode['type']
const kinds = Object.keys(workbenchNodeBehaviors) as Kind[]
function node(type: Kind, id: string, selected = false) {
  return {
    id,
    type,
    position: { x: 120, y: 160 },
    selected,
    data: { group: { memberBlockIds: [], isCollapsed: true } }
  } as unknown as WorkbenchFlowNode
}
function setup(nodes: WorkbenchFlowNode[], editing = false) {
  const nodeStore = createWorkbenchNodeStore(nodes)
  const focusSelectedWorkbenchNode = vi.fn()
  const returnToGlobalCanvasView = vi.fn()
  const hook = renderHook(() => ({
    actions: useWorkbenchNodeSelection({
      nodeStore,
      focusSelectedWorkbenchNode,
      returnToGlobalCanvasView,
      isTerminalGroupSelectionMode: editing
    }),
    fields: useWorkbenchSelectionFields(nodeStore.selection)
  }))
  const selected = () =>
    nodeStore
      .getNodes()
      .filter((entry) => entry.selected)
      .map((entry) => entry.id)
  return { ...hook, nodeStore, selected, focusSelectedWorkbenchNode, returnToGlobalCanvasView }
}
function click(target: EventTarget) {
  return { target } as ReactMouseEvent
}

describe.each(kinds)('%s workbench interaction', (type) => {
  it.each(['none', 'self', 'other'])(
    'preserves selection=%s throughout a drag and a React Flow refresh',
    (selection) => {
      const dragged = node(type, 'dragged', selection === 'self')
      const other = node('terminal', 'other', selection === 'other')
      const view = setup([dragged, other])
      const before = view.selected()
      for (const dragging of [true, false]) {
        act(() =>
          view.result.current.actions.onNodesChange([
            { id: dragged.id, type: 'position', position: { x: 180, y: 200 }, dragging },
            { id: dragged.id, type: 'select', selected: true }
          ])
        )
        expect(view.nodeStore.getNodes()[0]!.position).toEqual({ x: 180, y: 200 })
        expect(view.selected()).toEqual(before)
      }
      expect(view.focusSelectedWorkbenchNode).not.toHaveBeenCalled()
    }
  )
  it('selects only the requested node from a shortcut, then clears on a pane click', () => {
    const target = node(type, 'target')
    const view = setup([target, node('image', 'other', true)])
    act(() => view.result.current.actions.selectWorkbenchNodeFromShortcut(target))
    expect(view.selected()).toEqual(['target'])
    expect(view.focusSelectedWorkbenchNode).not.toHaveBeenCalled()
    act(() => view.result.current.actions.clearWorkbenchSelection())
    expect(view.selected()).toEqual([])
    expect(view.returnToGlobalCanvasView).toHaveBeenCalledWith(
      workbenchNodeBehaviors[type].focusOnSelect ? 'target' : null,
      undefined
    )
  })
})

it('uses the title for groups, the image body for pictures, and delegates focus only for the title', () => {
  const group = node('terminalGroup', 'group')
  const picture = node('image', 'image:one')
  const view = setup([group, picture, node('agentConsole', 'agent:a', true)])
  const header = document.createElement('div')
  header.dataset.workbenchNodeTitle = 'true'
  const title = document.createElement('strong'),
    action = document.createElement('button')
  header.append(title, action)
  act(() => view.result.current.actions.selectWorkbenchNode(click(action), group))
  act(() =>
    view.result.current.actions.selectWorkbenchNode(click(document.createElement('div')), group)
  )
  expect(view.selected()).toEqual(['agent:a'])
  act(() => view.result.current.actions.selectWorkbenchNode(click(title), group))
  expect(view.selected()).toEqual(['group'])
  act(() => view.result.current.actions.selectWorkbenchNode(click(action), picture))
  expect(view.selected()).toEqual(['image:one'])
  expect(view.focusSelectedWorkbenchNode.mock.calls).toEqual([['group']])
})

it('uses the same selection for titles and programmatic navigation after selecting a picture', () => {
  const picture = node('image', 'image:p')
  const view = setup([picture, node('terminal', 'shell'), node('agentConsole', 'agent:a')])
  act(() => view.result.current.actions.selectWorkbenchNodeFromShortcut(picture))
  act(() => view.result.current.fields.setSelectedAgentId('a'))
  expect(view.selected()).toEqual(['agent:a'])
  act(() => view.result.current.actions.selectTerminalFromTitle('shell'))
  expect(view.selected()).toEqual(['shell'])
  act(() => view.result.current.actions.selectAgentFromTitle('a'))
  expect(view.selected()).toEqual(['agent:a'])
  expect(view.focusSelectedWorkbenchNode.mock.calls).toEqual([['shell'], ['agent:a']])
})

it('retains group edit candidates separately from an ordinary title click', () => {
  const view = setup(
    [node('terminalGroup', 'group'), node('terminal', 'a'), node('terminal', 'b')],
    true
  )
  act(() => view.result.current.fields.setSelectedTerminalGroupId('group'))
  act(() => view.result.current.fields.setSelectedTerminalBlockIds(['a', 'b']))
  expect(view.selected()).toEqual(['group', 'a', 'b'])
  act(() => view.result.current.actions.clearWorkbenchSelection())
  expect(view.returnToGlobalCanvasView).toHaveBeenCalledWith(null, undefined)
  act(() => view.result.current.actions.selectTerminalFromTitle('a'))
  expect(view.selected()).toEqual(['a'])
  expect(view.focusSelectedWorkbenchNode).not.toHaveBeenCalled()
})
