import { act, render, waitFor } from '@testing-library/react'
import { useEffect, useLayoutEffect, useState } from 'react'

import type { BlockGraphSnapshot } from '../../../src/contexts/block-graph/application/dto/BlockGraphSnapshot'
import type { WorkbenchFlowNode } from '../../../src/presentation/app-shell/types/workbenchFlowNode'
import type { WorkbenchSnapshot } from '../../../src/presentation/app-shell/types/workbenchSnapshot'
import { useWorkbenchFlowNodes } from '../../../src/presentation/app-shell/coordinators/useWorkbenchFlowNodes'
import { motionPreferenceStore } from '../../../src/presentation/shared/motion/motionPreference'
import {
  useWorkbenchNodes,
  useWorkspaceNodeStore
} from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeStore'
import { createWorkbenchSnapshot } from '../../fixtures/presentation/appShellFixtures'

describe('workbench flow node presence lifecycle', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        media: '(prefers-reduced-motion: reduce)',
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('commits the destination nodes together with the workspace on every visit', () => {
    const onFrame = vi.fn()
    const view = render(<Harness onReady={noop} onFrame={onFrame} />)
    const second = {
      ...initialWorkbench,
      agents: [],
      graph: { ...initialGraph, workspaceId: 'second' }
    }
    view.rerender(<Harness onReady={noop} onFrame={onFrame} destination={second} />)
    view.rerender(<Harness onReady={noop} onFrame={onFrame} />)
    expect(onFrame.mock.calls).toEqual([
      ['main', ['agent:agent-1', 'terminal-1']],
      ['second', ['terminal-1']],
      ['main', ['agent:agent-1', 'terminal-1']]
    ])
  })

  it('can show restored terminals and Agents before React Flow observes the first resize', () => {
    const onReady = vi.fn<(controls: HarnessControls) => void>()
    render(<Harness onReady={onReady} />)

    const nodes = onReady.mock.calls[0]![0].getNodes()
    expect(nodes.map((node) => node.type)).toEqual(['agentConsole', 'terminal'])
    for (const node of nodes) {
      expect(node.measured).toBeUndefined()
      expect([node.initialWidth, node.initialHeight]).toEqual([
        node.style?.width,
        node.style?.height
      ])
    }
  })

  it.each([
    { id: 'terminal-1', remove: (controls: HarnessControls) => controls.removeTerminal() },
    { id: 'agent:agent-1', remove: (controls: HarnessControls) => controls.removeAgent() }
  ])('retains $id only until its delete presentation completes', async ({ id, remove }) => {
    const onReady = vi.fn<(controls: HarnessControls) => void>()
    render(<Harness onReady={onReady} />)

    await waitFor(() => expect(onReady).toHaveBeenCalled())
    const controls = onReady.mock.calls.at(-1)![0]
    await waitFor(() => expect(controls.getNodes().some((node) => node.id === id)).toBe(true))

    act(() => remove(controls))

    let exitingNode: WorkbenchFlowNode | undefined
    await waitFor(() => {
      exitingNode = controls.getNodes().find((node) => node.id === id)
      expect(exitingNode?.data.objectMotion?.kind).toBe('delete')
      expect(exitingNode?.draggable).toBe(false)
      expect(exitingNode?.selectable).toBe(false)
    })

    act(() => exitingNode?.data.onObjectMotionComplete?.(exitingNode.data.objectMotion!.id))

    await waitFor(() => expect(controls.getNodes().some((node) => node.id === id)).toBe(false))
  })

  it('restores the live Agent view when removal fails', () => {
    vi.spyOn(motionPreferenceStore, 'getSnapshot').mockReturnValue(true)
    const onReady = vi.fn<(controls: HarnessControls) => void>()
    const { rerender } = render(<Harness onReady={onReady} />)
    const agent = () =>
      onReady.mock.calls
        .at(-1)![0]
        .getNodes()
        .find((n) => n.type === 'agentConsole')
    const original = agent()!
    rerender(<Harness onReady={onReady} pending />)
    expect(agent()?.data.objectMotion).toBeUndefined()
    expect(agent()?.style).toMatchObject({ visibility: 'hidden', pointerEvents: 'none' })
    expect(agent()?.focusable).toBe(false)
    rerender(<Harness onReady={onReady} />)
    expect(agent()?.style).toEqual(original.style)
    expect(agent()?.data.agent).toBe(original.data.agent)
    expect(agent()?.data.isRemovalPending).toBeFalsy()
  })

  it.each(['projectId', 'workspaceId'] as const)(
    'scopes a pending removal by %s even when the Agent id matches',
    (key) => {
      const onReady = vi.fn<(controls: HarnessControls) => void>()
      const { rerender } = render(<Harness onReady={onReady} />)
      const agent = () =>
        onReady.mock.calls
          .at(-1)![0]
          .getNodes()
          .find((n) => n.type === 'agentConsole')
      rerender(<Harness onReady={onReady} pending />)
      const exiting = agent()!
      const other = {
        ...initialWorkbench,
        agents: [{ ...initialWorkbench.agents![0]!, [key]: 'other' }],
        graph: { ...initialGraph, [key]: 'other' }
      }
      rerender(<Harness onReady={onReady} pending destination={other} />)
      act(() => exiting.data.onObjectMotionComplete?.(exiting.data.objectMotion!.id))
      expect(agent()?.data.agent[key]).toBe('other')
      expect(agent()?.data.isRemovalPending).toBeFalsy()
      expect(agent()?.style?.visibility).not.toBe('hidden')
      rerender(<Harness onReady={onReady} pending />)
      expect(agent()).toBeUndefined()
      rerender(<Harness onReady={onReady} />)
      expect(agent()?.data.agent[key]).toBe(initialGraph[key])
    }
  )

  it.each(['during', 'after'])(
    'restores the same Agent if removal fails %s its exit',
    async (phase) => {
      const onReady = vi.fn<(controls: HarnessControls) => void>()
      const { rerender } = render(<Harness onReady={onReady} />)
      const getAgent = () =>
        onReady.mock.calls
          .at(-1)?.[0]
          .getNodes()
          .find((node) => node.type === 'agentConsole')
      await waitFor(() => expect(getAgent()).toBeDefined())
      const before = getAgent()!
      rerender(<Harness onReady={onReady} pending />)
      const exiting = getAgent()!
      expect(exiting.data.isRemovalPending).toBe(true)
      expect(exiting.data.objectMotion?.kind).toBe('delete')
      expect(exiting.draggable).toBe(false)
      const finish = () => exiting.data.onObjectMotionComplete?.(exiting.data.objectMotion!.id)
      if (phase === 'after') {
        act(finish)
        expect(getAgent()?.data.objectMotion).toBeUndefined()
        expect(getAgent()?.data.isRemovalPending).toBe(true)
        expect(getAgent()?.style).toMatchObject({ visibility: 'hidden', pointerEvents: 'none' })
        expect(getAgent()?.focusable).toBe(false)
      }
      rerender(<Harness onReady={onReady} />)
      act(finish)
      expect(getAgent()?.position).toEqual(before.position)
      expect(getAgent()?.style).toEqual(before.style)
      expect(getAgent()?.data.agent).toEqual(before.data.agent)
      expect(getAgent()?.data.isRemovalPending).toBeFalsy()
      expect(getAgent()?.data.objectMotion?.kind).not.toBe('delete')
      expect(getAgent()?.draggable).not.toBe(false)
    }
  )

  it.each(['during', 'after'])(
    'exits just once when confirmation arrives %s the motion',
    async (phase) => {
      const onReady = vi.fn<(controls: HarnessControls) => void>()
      const { rerender } = render(<Harness onReady={onReady} />)
      const getAgent = () =>
        onReady.mock.calls
          .at(-1)?.[0]
          .getNodes()
          .find((node) => node.type === 'agentConsole')
      await waitFor(() => expect(getAgent()).toBeDefined())
      rerender(<Harness onReady={onReady} pending />)
      const exiting = getAgent()!
      expect(exiting.data.objectMotion?.kind).toBe('delete')
      const finish = () => exiting.data.onObjectMotionComplete?.(exiting.data.objectMotion!.id)
      if (phase === 'after') act(finish)
      rerender(<Harness onReady={onReady} destination={{ ...initialWorkbench, agents: [] }} />)
      if (phase === 'during') {
        expect(getAgent()?.data.objectMotion?.id).toBe(exiting.data.objectMotion?.id)
        act(finish)
      }
      expect(getAgent()).toBeUndefined()
    }
  )
})

interface HarnessControls {
  readonly getNodes: () => WorkbenchFlowNode[]
  readonly removeAgent: () => void
  readonly removeTerminal: () => void
}

function Harness({
  onReady,
  destination,
  onFrame,
  pending = false
}: {
  readonly onReady: (controls: HarnessControls) => void
  readonly destination?: WorkbenchSnapshot
  readonly onFrame?: (workspaceId: string, ids: string[]) => void
  readonly pending?: boolean
}) {
  const [localGraph, setGraph] = useState(initialGraph)
  const [localWorkbench, setWorkbench] = useState(initialWorkbench)
  const workbench = destination ?? localWorkbench
  const graph = destination?.graph ?? localGraph
  const nodeStore = useWorkspaceNodeStore(graph)

  const startingNodes = useWorkbenchFlowNodes({
    agentToolApprovals,
    currentWorkbench: workbench,
    currentWorkspace,
    graph,
    handlers: terminalHandlers,
    hoveredTerminalBlockId: null,
    editingTerminalGroupId: null,
    isTerminalGroupSelectionMode: false,
    onAgentGraphUpdated: noop,
    onMcpCapabilityChange: noopOptionalAsync,
    onRemoveAgent: noopAsync,
    pendingAgentRemovals: pending ? initialWorkbench.agents : undefined,
    onRenameAgent: noopAsync,
    onResizeAgent: noopAsync,
    onSelectAgent: noop,
    protectedLayoutNodeIds: emptySet,
    selectedAgentId: null,
    selectedTerminalBlockIds: emptyIds,
    selectedTerminalGroupId: null,
    selectedUngroupedTerminalBlockIds: emptyIds,
    setNodes: nodeStore.setNodes,
    terminalStates: {}
  })
  const visible = useWorkbenchNodes(nodeStore, startingNodes)
  useLayoutEffect(() => {
    onFrame?.(
      graph.workspaceId,
      visible.map((node) => node.id)
    )
  }, [graph.workspaceId, onFrame, visible])

  useEffect(
    () =>
      onReady({
        getNodes: nodeStore.getNodes,
        removeAgent: () => setWorkbench((current) => ({ ...current, agents: [] })),
        removeTerminal: () => setGraph((current) => ({ ...current, blocks: [] }))
      }),
    [nodeStore.getNodes, onReady]
  )

  return null
}

const initialGraph: BlockGraphSnapshot = {
  blocks: [
    {
      description: '',
      id: 'terminal-1',
      launchCommand: '',
      name: 'Terminal 1',
      position: { x: 80, y: 80 },
      size: { width: 420, height: 306 },
      type: 'terminal'
    }
  ],
  id: 'graph-alpha-project',
  projectId: 'project-alpha-project',
  terminalGroups: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  workspaceId: 'main'
}

const initialWorkbench: WorkbenchSnapshot = {
  ...createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project'),
  agents: [
    {
      agentId: 'agent-1',
      cleancodeMcpEnabled: true,
      layout: {
        position: { x: 40, y: 40 },
        size: { width: 560, height: 520 }
      },
      name: 'Agent 1',
      projectId: 'project-alpha-project',
      providerId: 'codex',
      workspaceId: 'main'
    }
  ],
  graph: initialGraph
}
const currentWorkspace = initialWorkbench.project.workspaces[0]!
const terminalHandlers = {} as never
const emptyIds: readonly string[] = []
const emptySet = new Set<string>()
const agentToolApprovals = {
  approvals: [],
  approve: noopAsync,
  clearForAgent: noop,
  dismiss: noop,
  locate: noop,
  reject: noopAsync
}

function noop(): void {}
async function noopAsync(): Promise<void> {}
async function noopOptionalAsync(): Promise<undefined> {
  return undefined
}
