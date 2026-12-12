import { stubImmediateMotion } from '../../support/applicationMotion'
import { render, waitFor } from '@testing-library/react'
import type { Edge, ReactFlowInstance } from '@xyflow/react'
import { useLayoutEffect, useRef, useState } from 'react'

import {
  useWorkbenchLayoutFocus,
  type WorkbenchLayoutFocusRequest
} from '../../../src/presentation/app-shell/workbench/viewport/useWorkbenchLayoutFocus'
import type { WorkbenchFlowNode } from '../../../src/presentation/app-shell/types/workbenchFlowNode'
import { createWorkbenchNodeStore } from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeStore'
import { ProjectSidebarToggle } from '../../../src/presentation/app-shell/shell/project-sidebar/ProjectSidebarToggle'
import { readWorkbenchCanvasCreationGeometry } from '../../../src/presentation/app-shell/workbench/viewport/workbenchCanvasSafeViewport'
import { TooltipProvider } from '../../../src/presentation/shared/components/Tooltip'

describe('workbench layout focus', () => {
  beforeEach(() => {
    stubImmediateMotion()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    // A two-row group fits beside the minimap and below the toolbar.
    { width: 968, height: 776, expectedZoom: 752 / 968, center: [640, 434] },
    // A tall layout fits best beside both corner controls.
    { width: 520, height: 960, expectedZoom: 720 / 960, center: [605, 384] },
    { width: 520, height: 432, expectedZoom: 1, center: [760, 360] },
    { width: 3600, height: 1800, expectedZoom: 0.35, center: [760, 360] }
  ])(
    'frames the placed $width × $height template using the available area around canvas controls',
    async ({ width, height, expectedZoom, center }) => {
      const surface = document.createElement('div')
      function insertRect(x: number, y: number, w: number, h: number, canvas = false) {
        const element = document.createElement('div')
        if (canvas) element.className = 'react-flow'
        else element.dataset.workbenchCanvasObstruction = ''
        element.getBoundingClientRect = () => new DOMRect(x, y, w, h)
        surface.append(element)
      }
      insertRect(60, 30, 1280, 800, true)
      insertRect(60, 30, 240, 800)
      insertRect(1030, 30, 290, 100)
      insertRect(1100, 650, 220, 144)
      insertRect(60, 798, 1280, 32)
      document.body.append(surface)
      try {
        const position = { x: 1370, y: -951 }
        const group = createGroupNode(position, { width, height })
        const setViewport = vi.fn<ReactFlowInstance['setViewport']>().mockResolvedValue(true)
        const instance = createReactFlowInstance(
          new Map([[group.id, group]]),
          vi.fn(() => ({ x: 0, y: 0, width: 0, height: 0 })),
          setViewport
        )
        const request: WorkbenchLayoutFocusRequest = {
          operationId: 'placed-combination',
          affectedNodeIds: [group.id],
          expectedNodeLayouts: [{ nodeId: group.id, position, size: { width, height } }],
          focusNodeIds: [group.id],
          focusTarget: 'placed-template'
        }
        render(
          <Harness
            instance={instance}
            nodes={[group]}
            onHandled={vi.fn()}
            protectedNodeIds={new Set()}
            request={request}
          />
        )
        await waitFor(() => expect(setViewport).toHaveBeenCalledOnce())
        const { x, y, zoom } = setViewport.mock.calls[0][0]
        expect(zoom).toBeCloseTo(expectedZoom)
        expect(x + (position.x + width / 2) * zoom).toBeCloseTo(center[0])
        expect(y + (position.y + height / 2) * zoom).toBeCloseTo(center[1])
        if (zoom > 0.35) {
          const left = x + position.x * zoom
          const top = y + position.y * zoom
          const right = left + width * zoom
          const bottom = top + height * zoom
          expect(left).toBeGreaterThanOrEqual(264 - 0.01)
          expect(top).toBeGreaterThanOrEqual(24 - 0.01)
          expect(right).toBeLessThanOrEqual(1256 + 0.01)
          expect(bottom).toBeLessThanOrEqual(744 + 0.01)
          expect(right <= 946.01 || top >= 123.99).toBe(true)
          expect(right <= 1016.01 || bottom <= 596.01).toBe(true)
        }
      } finally {
        surface.remove()
      }
    }
  )

  it.each([true, false])(
    'reserves the visible window navigation when framing a template, collapsed=%s',
    (isCollapsed) => {
      const { container, getByRole } = render(
        <TooltipProvider>
          <ProjectSidebarToggle
            isCollapsed={isCollapsed}
            motionSurfaceRef={null}
            buttonRef={null}
            shortcutTooltip="Toggle sidebar"
            onToggle={vi.fn()}
          />
          <div className="react-flow" />
        </TooltipProvider>
      )
      const left = isCollapsed ? 0 : 280
      const canvas = container.querySelector('.react-flow')!
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, 0, 840, 660))
      vi.spyOn(getByRole('navigation'), 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, isCollapsed ? 112 : 280, 36)
      )
      const { safeViewport } = readWorkbenchCanvasCreationGeometry({ width: 968, height: 776 })
      expect(safeViewport).toEqual({
        x: 24,
        y: isCollapsed ? 60 : 24,
        width: 792,
        height: isCollapsed ? 576 : 612
      })
    }
  )

  it('waits for every focus node to reach the arranged geometry, then fits exactly once', async () => {
    const getNodesBounds = vi.fn(() => ({ height: 1_180, width: 1_180, x: 40, y: 40 }))
    const setViewport = vi.fn(async () => true)
    const onHandled = vi.fn()
    const agentNode = createNode('agent:agent-1', { x: 40, y: 40 })
    const oldGroupNode = createGroupNode({ x: 80, y: 80 }, { width: 700, height: 420 })
    const projectedNodes = new Map<string, WorkbenchFlowNode>([
      [agentNode.id, agentNode],
      [oldGroupNode.id, oldGroupNode]
    ])
    const instance = createReactFlowInstance(projectedNodes, getNodesBounds, setViewport)
    const request = createRequest()
    const { rerender } = render(
      <Harness
        instance={instance}
        nodes={[agentNode, oldGroupNode]}
        onHandled={onHandled}
        protectedNodeIds={new Set()}
        request={request}
      />
    )

    expect(setViewport).not.toHaveBeenCalled()

    const groupNode = createGroupNode({ x: 320, y: 720 }, { width: 900, height: 500 })
    projectedNodes.set(groupNode.id, groupNode)

    rerender(
      <Harness
        instance={instance}
        nodes={[agentNode, groupNode]}
        onHandled={onHandled}
        protectedNodeIds={new Set()}
        request={request}
      />
    )

    await waitFor(() => expect(setViewport).toHaveBeenCalledOnce())
    expect(getNodesBounds).toHaveBeenCalledWith([agentNode, groupNode])
    expect(setViewport).toHaveBeenCalledWith(expect.any(Object), { duration: 0 })
    expect(onHandled).toHaveBeenCalledWith('tool-call-1')

    rerender(
      <Harness
        instance={instance}
        nodes={[agentNode, groupNode]}
        onHandled={onHandled}
        protectedNodeIds={new Set()}
        request={request}
      />
    )

    expect(setViewport).toHaveBeenCalledOnce()
  })

  it('defers focus until every affected drag commit is no longer protected', async () => {
    const getNodesBounds = vi.fn(() => ({ height: 1_360, width: 1_380, x: 40, y: 40 }))
    const setViewport = vi.fn(async () => true)
    const onHandled = vi.fn()
    const agentNode = createNode('agent:agent-1', { x: 40, y: 40 })
    const groupNode = createGroupNode({ x: 320, y: 720 }, { width: 900, height: 500 })
    const nodes = [agentNode, groupNode]
    const projectedNodes = new Map(nodes.map((node) => [node.id, node]))
    const instance = createReactFlowInstance(projectedNodes, getNodesBounds, setViewport)
    const request = createRequest()
    const { rerender } = render(
      <Harness
        instance={instance}
        nodes={nodes}
        onHandled={onHandled}
        protectedNodeIds={new Set(['terminal-1'])}
        request={request}
      />
    )

    expect(setViewport).not.toHaveBeenCalled()

    const userPositionedGroupNode = createGroupNode({ x: 520, y: 900 }, { width: 900, height: 500 })
    projectedNodes.set(userPositionedGroupNode.id, userPositionedGroupNode)

    rerender(
      <Harness
        instance={instance}
        nodes={[agentNode, userPositionedGroupNode]}
        onHandled={onHandled}
        protectedNodeIds={new Set()}
        request={request}
      />
    )

    await waitFor(() => expect(setViewport).toHaveBeenCalledOnce())
    expect(getNodesBounds).toHaveBeenCalledWith([agentNode, userPositionedGroupNode])
  })

  it('defers focus while the invoking Agent is being dragged', async () => {
    const getNodesBounds = vi.fn(() => ({ height: 1_180, width: 1_180, x: 40, y: 40 }))
    const setViewport = vi.fn(async () => true)
    const onHandled = vi.fn()
    const agentNode = createNode('agent:agent-1', { x: 40, y: 40 })
    const groupNode = createGroupNode({ x: 320, y: 720 }, { width: 900, height: 500 })
    const nodes = [agentNode, groupNode]
    const instance = createReactFlowInstance(
      new Map(nodes.map((node) => [node.id, node])),
      getNodesBounds,
      setViewport
    )
    const request = createRequest()
    const { rerender } = render(
      <Harness
        instance={instance}
        nodes={nodes}
        onHandled={onHandled}
        protectedNodeIds={new Set(['agent:agent-1'])}
        request={request}
      />
    )

    expect(setViewport).not.toHaveBeenCalled()

    rerender(
      <Harness
        instance={instance}
        nodes={nodes}
        onHandled={onHandled}
        protectedNodeIds={new Set()}
        request={request}
      />
    )

    await waitFor(() => expect(setViewport).toHaveBeenCalledOnce())
  })

  it('frames committed workflow bounds while terminals are still at entering positions', async () => {
    const getNodesBounds = vi.fn(() => ({ height: 0, width: 0, x: 0, y: 0 }))
    let resolveViewport: (applied: boolean) => void = () => undefined
    const setViewport = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveViewport = resolve
        })
    )
    const onHandled = vi.fn()
    const agentNode = createSizedAgentNode()
    const enteringTerminalNode = createTerminalNode({ x: 380, y: 340 })
    const nodes = [agentNode, enteringTerminalNode]
    const instance = createReactFlowInstance(
      new Map(nodes.map((node) => [node.id, node])),
      getNodesBounds,
      setViewport
    )
    const request: WorkbenchLayoutFocusRequest = {
      affectedNodeIds: ['terminal-1'],
      expectedNodeLayouts: [
        {
          nodeId: 'terminal-1',
          position: { x: 1_000, y: 800 },
          size: { width: 420, height: 306 }
        }
      ],
      focusNodeIds: ['agent:agent-1', 'terminal-1'],
      focusTarget: 'committed-layouts',
      operationId: 'workflow-call-1'
    }

    render(
      <Harness
        instance={instance}
        nodes={nodes}
        onHandled={onHandled}
        protectedNodeIds={new Set()}
        request={request}
      />
    )

    await waitFor(() => expect(setViewport).toHaveBeenCalledOnce())
    expect(onHandled).not.toHaveBeenCalled()

    resolveViewport(true)

    await waitFor(() => expect(onHandled).toHaveBeenCalledWith('workflow-call-1'))
    expect(setViewport).toHaveBeenCalledWith(expect.any(Object), { duration: 0 })
    expect(getNodesBounds).not.toHaveBeenCalled()
  })

  it('does not magnify a workflow focus beyond readable canvas scale', async () => {
    const canvas = document.createElement('div')
    canvas.className = 'react-flow'
    Object.defineProperties(canvas, {
      clientHeight: { configurable: true, value: 1_200 },
      clientWidth: { configurable: true, value: 1_920 }
    })
    document.body.append(canvas)

    const agentNode = createSizedAgentNode()
    const terminalNode = createTerminalNode({ x: 380, y: 120 })
    const nodes = [agentNode, terminalNode]
    const setViewport = vi.fn(async () => true)
    const instance = createReactFlowInstance(
      new Map(nodes.map((node) => [node.id, node])),
      vi.fn(() => ({ height: 0, width: 0, x: 0, y: 0 })),
      setViewport
    )
    const request: WorkbenchLayoutFocusRequest = {
      affectedNodeIds: ['terminal-1'],
      expectedNodeLayouts: [
        {
          nodeId: 'terminal-1',
          position: { x: 520, y: 40 },
          size: { width: 420, height: 306 }
        }
      ],
      focusNodeIds: ['agent:agent-1', 'terminal-1'],
      focusTarget: 'committed-layouts',
      operationId: 'workflow-call-readable-zoom'
    }

    render(
      <Harness
        instance={instance}
        nodes={nodes}
        onHandled={vi.fn()}
        protectedNodeIds={new Set()}
        request={request}
      />
    )

    await waitFor(() => expect(setViewport).toHaveBeenCalledOnce())
    expect(setViewport).toHaveBeenCalledWith(expect.objectContaining({ zoom: 1 }), {
      duration: 0
    })

    canvas.remove()
  })
})

function Harness({
  instance,
  nodes,
  onHandled,
  protectedNodeIds,
  request
}: {
  readonly instance: ReactFlowInstance<WorkbenchFlowNode, Edge>
  readonly nodes: readonly WorkbenchFlowNode[]
  readonly onHandled: (operationId: string) => void
  readonly protectedNodeIds: ReadonlySet<string>
  readonly request: WorkbenchLayoutFocusRequest | null
}) {
  const instanceRef = useRef(instance)
  const [nodeStore] = useState(() => createWorkbenchNodeStore([...nodes]))

  useLayoutEffect(() => {
    nodeStore.setNodes([...nodes])
  }, [nodeStore, nodes])

  useWorkbenchLayoutFocus({
    nodeStore,
    onHandled,
    protectedNodeIds,
    reactFlowInstanceRef: instanceRef,
    request
  })

  return null
}

function createRequest(): WorkbenchLayoutFocusRequest {
  return {
    affectedNodeIds: ['terminal-1', 'group-1'],
    expectedNodeLayouts: [
      {
        nodeId: 'group-1',
        position: { x: 320, y: 720 },
        size: { width: 900, height: 500 }
      }
    ],
    focusTarget: 'projected-nodes',
    focusNodeIds: ['agent:agent-1', 'group-1'],
    operationId: 'tool-call-1'
  }
}

function createSizedAgentNode(): WorkbenchFlowNode {
  return {
    id: 'agent:agent-1',
    position: { x: 40, y: 40 },
    style: { width: 440, height: 520 },
    type: 'agentConsole',
    data: {
      agent: {
        layout: { position: { x: 40, y: 40 }, size: { width: 440, height: 520 } }
      }
    }
  } as WorkbenchFlowNode
}

function createTerminalNode(position: {
  readonly x: number
  readonly y: number
}): WorkbenchFlowNode {
  return {
    id: 'terminal-1',
    position,
    style: { width: 420, height: 306 },
    type: 'terminal',
    data: {
      block: { id: 'terminal-1', position, size: { width: 420, height: 306 } }
    }
  } as WorkbenchFlowNode
}

function createNode(
  id: string,
  position: { readonly x: number; readonly y: number }
): WorkbenchFlowNode {
  return { id, position } as WorkbenchFlowNode
}

function createGroupNode(
  position: { readonly x: number; readonly y: number },
  size: { readonly width: number; readonly height: number }
): WorkbenchFlowNode {
  return {
    id: 'group-1',
    position,
    type: 'terminalGroup',
    data: {
      group: { id: 'group-1', position, size }
    }
  } as WorkbenchFlowNode
}

function createReactFlowInstance(
  nodes: ReadonlyMap<string, WorkbenchFlowNode>,
  getNodesBounds: ReturnType<typeof vi.fn>,
  setViewport: ReturnType<typeof vi.fn>
): ReactFlowInstance<WorkbenchFlowNode, Edge> {
  return {
    getNode: (nodeId: string) => nodes.get(nodeId),
    getNodesBounds,
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    setViewport
  } as unknown as ReactFlowInstance<WorkbenchFlowNode, Edge>
}
