import { act, render, waitFor } from '@testing-library/react'
import { useEffect, useLayoutEffect, useState } from 'react'

import type { BlockGraphSnapshot } from '../../../src/contexts/block-graph/application/dto/BlockGraphSnapshot'
import type { WorkbenchFlowNode } from '../../../src/presentation/app-shell/types/workbenchFlowNode'
import type { WorkbenchSnapshot } from '../../../src/presentation/app-shell/types/workbenchSnapshot'
import { useWorkbenchFlowNodes } from '../../../src/presentation/app-shell/coordinators/useWorkbenchFlowNodes'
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

  it('restores the live Agent view when removal fails', async () => {
    let rejectRemoval!: (reason: Error) => void
    const pendingRemoval = new Promise<void>((_, reject) => {
      rejectRemoval = reject
    })
    const onReady = vi.fn<(controls: HarnessControls) => void>()
    render(<Harness onReady={onReady} onRemoveAgent={() => pendingRemoval} />)
    const getAgent = () =>
      onReady.mock.calls
        .at(-1)?.[0]
        .getNodes()
        .find((node) => node.type === 'agentConsole')
    await waitFor(() => expect(getAgent()).toBeDefined())
    const node = getAgent()!
    let result!: Promise<void>
    act(() => {
      result = node.data.onRemove(node.data.agent)
    })
    await waitFor(() => expect(getAgent()?.data.isRemovalPending).toBe(true))
    await act(async () => {
      rejectRemoval(new Error('Removal failed'))
      await expect(result).rejects.toThrow('Removal failed')
    })
    await waitFor(() => expect(getAgent()?.data.isRemovalPending).toBe(false))
    expect(getAgent()?.data.objectMotion).toBeUndefined()
  })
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
  onRemoveAgent = noopAsync
}: {
  readonly onReady: (controls: HarnessControls) => void
  readonly destination?: WorkbenchSnapshot
  readonly onFrame?: (workspaceId: string, ids: string[]) => void
  readonly onRemoveAgent?: () => Promise<void>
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
    onRemoveAgent,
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
