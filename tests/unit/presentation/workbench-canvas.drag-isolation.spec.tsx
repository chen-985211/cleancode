import { act, render } from '@testing-library/react'
import type { NodeChange } from '@xyflow/react'
import type * as ReactFlowModule from '@xyflow/react'
import type { ReactNode } from 'react'
import type * as WorkbenchViewportMotionModule from '../../../src/presentation/app-shell/workbench/viewport/workbenchViewportMotion'
import type * as WorkbenchDirectZoomModule from '../../../src/presentation/app-shell/workbench/viewport/workbenchDirectZoom'

import { createAgentConsoleFlowNode } from '../../../src/presentation/app-shell/projections/agentConsoleFlowNode'
import { createTerminalFlowNodes } from '../../../src/presentation/app-shell/projections/terminalFlowNodes'
import type { AgentConsoleFlowNode } from '../../../src/presentation/app-shell/types/agentConsoleFlowNode'
import type { TerminalFlowNode } from '../../../src/presentation/app-shell/types/terminalFlowNode'
import type { WorkbenchFlowNode } from '../../../src/presentation/app-shell/types/workbenchFlowNode'
import { WorkbenchCanvas } from '../../../src/presentation/app-shell/workbench/WorkbenchCanvas'
import { createWorkbenchNodeStore } from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeStore'
import { applyWorkbenchViewport } from '../../../src/presentation/app-shell/workbench/viewport/workbenchViewportAdapter'
import { createWorkbenchDirectZoomController } from '../../../src/presentation/app-shell/workbench/viewport/workbenchDirectZoom'
import type { WorkbenchCanvasProps } from '../../../src/presentation/app-shell/workbench/workbenchCanvasProps'
import { inactiveTerminalWorkflowController } from '../../../src/presentation/app-shell/coordinators/inactiveTerminalWorkflowController'

const reactFlowProps = vi.hoisted(() => ({
  latest: null as MockReactFlowProps | null,
  renderCount: 0
}))
const viewportMotionSpies = vi.hoisted(() => ({
  cancel: vi.fn()
}))
const directZoomSpies = vi.hoisted(() => ({
  cancel: vi.fn()
}))

vi.mock(
  '../../../src/presentation/app-shell/workbench/viewport/workbenchDirectZoom',
  async (importOriginal) => ({
    ...(await importOriginal<typeof WorkbenchDirectZoomModule>()),
    cancelWorkbenchDirectZoom: directZoomSpies.cancel
  })
)

vi.mock(
  '../../../src/presentation/app-shell/workbench/viewport/workbenchViewportMotion',
  async (importOriginal) => ({
    ...(await importOriginal<typeof WorkbenchViewportMotionModule>()),
    cancelWorkbenchViewportMotion: viewportMotionSpies.cancel
  })
)

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactFlowModule>()
  const React = await import('react')

  return {
    ...actual,
    Background: () => null,
    Controls: () => null,
    Panel: ({ children }: { readonly children?: ReactNode }) =>
      React.createElement('div', null, children),
    ReactFlow: (props: MockReactFlowProps) => {
      reactFlowProps.renderCount += 1
      reactFlowProps.latest = props
      return React.createElement('div', null, props.children)
    }
  }
})

describe('workbench canvas drag isolation', () => {
  beforeEach(() => {
    reactFlowProps.latest = null
    reactFlowProps.renderCount = 0
    viewportMotionSpies.cancel.mockClear()
    directZoomSpies.cancel.mockClear()
  })

  it.each(['release', 'Escape', 'pointercancel', 'lostpointercapture', 'blur'])(
    'restores the selected Agent after %s and reveals the workflow order on deselection',
    async (finish) => {
      const { agentNode, terminalNode } = createNodes()
      const second = { ...terminalNode, id: 'terminal-2' }
      const nodes = [terminalNode, agentNode, second]
      const edge = {
        id: 'dependency',
        source: terminalNode.id,
        target: second.id,
        type: 'terminalDependency'
      }
      const store = renderCanvas(nodes, vi.fn(), vi.fn(), vi.fn(), {
        terminalWorkflow: { ...inactiveTerminalWorkflowController, edges: [edge] }
      })
      const readLayers = () => ({
        nodes: Object.fromEntries(
          reactFlowProps.latest!.nodes!.map((node) => [node.id, node.zIndex ?? 0])
        ),
        edge: reactFlowProps.latest!.edges!.find((entry) => entry.id === edge.id)!.zIndex ?? 0
      })
      const before = readLayers()
      act(() => reactFlowProps.latest!.onNodeDragStart!({} as MouseEvent, terminalNode))
      const during = readLayers()
      expect(during.nodes[terminalNode.id]).toBe(during.nodes[second.id])
      expect(during.edge).toBeGreaterThan(during.nodes[agentNode.id]!)
      expect(during.nodes[terminalNode.id]).toBeGreaterThan(during.edge)
      expect(reactFlowProps.latest!.nodes!.map((node) => node.selected)).toEqual(
        nodes.map((node) => node.selected)
      )
      await act(async () => {
        if (finish === 'release')
          reactFlowProps.latest!.onNodeDragStop!({} as MouseEvent, {
            ...terminalNode,
            position: { x: terminalNode.position.x + 40, y: terminalNode.position.y }
          })
        else if (finish === 'Escape')
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        else window.dispatchEvent(new Event(finish))
      })
      expect(readLayers()).toEqual(before)
      act(() => store.selection.select(null))
      expect(readLayers()).toEqual(finish === 'release' ? during : before)
      expect(reactFlowProps.latest!.zIndexMode).toBe('manual')
    }
  )

  it.each([true, false])(
    'settles a whole stack with success=%s without losing its internal order',
    async (success) => {
      const { agentNode, terminalNode } = createNodes()
      const second = {
        ...terminalNode,
        id: 'terminal-2',
        data: { ...terminalNode.data, block: { ...terminalNode.data.block, id: 'terminal-2' } }
      }
      let complete!: (value: boolean) => void
      const pending = new Promise<boolean>((resolve) => {
        complete = resolve
      })
      const onMoveCanvasStack = vi.fn(() => pending)
      const onNodeDragStop = vi.fn(async () => true)
      const onCancelNodeDrag = vi.fn()
      const graph = {
        id: 'graph',
        projectId: 'project',
        workspaceId: 'main',
        viewport: { x: 0, y: 0, zoom: 1 },
        blocks: [terminalNode.data.block, second.data.block],
        connections: [],
        terminalGroups: [],
        quickExecutionSlots: []
      }
      const store = renderCanvas([agentNode, terminalNode, second], vi.fn(), vi.fn(), vi.fn(), {
        currentWorkbench: {
          graph,
          gitBranches: [],
          project: { id: 'project', name: 'Project', directory: '/project', workspaces: [] },
          canvasArrangement: {
            projectId: 'project',
            workspaceId: 'main',
            stacks: [
              {
                id: 'stack',
                anchor: terminalNode.position,
                items: [
                  { kind: 'terminal', terminalId: terminalNode.id },
                  { kind: 'terminal', terminalId: second.id }
                ]
              }
            ]
          }
        } as WorkbenchCanvasProps['currentWorkbench'],
        onNodeDragStop,
        onCancelNodeDrag,
        onMoveCanvasStack
      })
      const readOrder = () =>
        [...reactFlowProps.latest!.nodes!]
          .sort((a, b) => a.zIndex! - b.zIndex!)
          .map((node) => node.id)
      const agentOnTop = [terminalNode.id, second.id, agentNode.id]
      const stackOnTop = [agentNode.id, terminalNode.id, second.id]
      act(() => reactFlowProps.latest!.onNodeDragStart!({} as MouseEvent, agentNode))
      await act(async () => {
        const movedAgent = { ...agentNode, position: { x: 50, y: 70 } }
        reactFlowProps.latest!.onNodeDragStop!({} as MouseEvent, movedAgent)
      })
      expect(readOrder()).toEqual(agentOnTop)
      act(() => reactFlowProps.latest!.onNodeDragStart!({} as MouseEvent, terminalNode))
      expect(readOrder()).toEqual(stackOnTop)
      act(() =>
        reactFlowProps.latest!.onNodeDragStop!({} as MouseEvent, {
          ...terminalNode,
          position: { x: terminalNode.position.x + 80, y: terminalNode.position.y }
        })
      )
      expect(onMoveCanvasStack).toHaveBeenCalledOnce()
      expect(onCancelNodeDrag).toHaveBeenCalledWith(terminalNode.id)
      expect(onNodeDragStop).toHaveBeenCalledOnce()
      expect(readOrder()).toEqual(agentOnTop)
      act(() => store.selection.select(null))
      expect(readOrder()).toEqual(stackOnTop)
      await act(async () => complete(success))
      expect(readOrder()).toEqual(success ? stackOnTop : agentOnTop)
    }
  )

  it.each([
    { expected: 'true', reduceVisualNoise: true },
    { expected: 'false', reduceVisualNoise: false },
    { expected: 'false', reduceVisualNoise: undefined }
  ])(
    'projects reduceVisualNoise=$reduceVisualNoise onto the canvas surface',
    ({ expected, reduceVisualNoise }) => {
      const { agentNode, terminalNode } = createNodes()

      renderCanvas([agentNode, terminalNode], vi.fn(), vi.fn(), vi.fn(), {
        reduceVisualNoise
      })

      expect(document.querySelector('.canvas-surface')).toHaveAttribute(
        'data-reduce-visual-noise',
        expected
      )
    }
  )

  it('does not move an Agent when dragging a selected terminal', () => {
    const { agentNode, terminalNode } = createNodes()
    const onNodesChange = vi.fn()
    renderCanvas([agentNode, terminalNode], onNodesChange)
    const terminalChange = createPositionChange(terminalNode.id, 480, 260)
    const agentChange = createPositionChange(agentNode.id, 680, 260)

    act(() => {
      reactFlowProps.latest?.onNodeDragStart?.({} as MouseEvent, terminalNode)
      reactFlowProps.latest?.onNodesChange?.([terminalChange, agentChange])
    })

    expect(onNodesChange).toHaveBeenCalledWith([terminalChange])
  })

  it('does not move a terminal when dragging an Agent', () => {
    const { agentNode, terminalNode } = createNodes()
    const onNodesChange = vi.fn()
    renderCanvas([agentNode, terminalNode], onNodesChange)
    const agentChange = createPositionChange(agentNode.id, 680, 260)
    const terminalChange = createPositionChange(terminalNode.id, 480, 260)

    act(() => {
      reactFlowProps.latest?.onNodeDragStart?.({} as MouseEvent, agentNode)
      reactFlowProps.latest?.onNodesChange?.([agentChange, terminalChange])
    })

    expect(onNodesChange).toHaveBeenCalledWith([agentChange])
  })

  it('isolates a terminal title inside a workflow even when other terminals are selected', () => {
    const { terminalNode } = createNodes()
    const node = {
      ...terminalNode,
      data: { ...terminalNode.data, isIndependentCanvasTerminal: false }
    }
    const onNodesChange = vi.fn()
    renderCanvas([node], onNodesChange)
    const own = createPositionChange(node.id, 480, 260)
    act(() => {
      reactFlowProps.latest?.onNodeDragStart?.({} as MouseEvent, node)
      reactFlowProps.latest?.onNodesChange?.([own, createPositionChange('terminal-2', 920, 260)])
    })
    expect(onNodesChange).toHaveBeenCalledWith([own])
  })

  it('preserves intentional movement of multiple selected terminals', () => {
    const { agentNode, terminalNode } = createNodes()
    const secondTerminalNode: TerminalFlowNode = {
      ...terminalNode,
      id: 'terminal-2',
      position: { x: 760, y: 200 },
      data: {
        ...terminalNode.data,
        block: {
          ...terminalNode.data.block,
          id: 'terminal-2',
          position: { x: 760, y: 200 }
        }
      }
    }
    const onNodesChange = vi.fn()
    renderCanvas([agentNode, terminalNode, secondTerminalNode], onNodesChange)
    const firstChange = createPositionChange(terminalNode.id, 480, 260)
    const secondChange = createPositionChange(secondTerminalNode.id, 920, 260)

    act(() => {
      reactFlowProps.latest?.onNodeDragStart?.({} as MouseEvent, terminalNode)
      reactFlowProps.latest?.onNodesChange?.([firstChange, secondChange])
    })

    expect(onNodesChange).toHaveBeenCalledWith([firstChange, secondChange])
  })

  it('delegates multi-selection to the typed workbench selection model', () => {
    const { agentNode, terminalNode } = createNodes()

    renderCanvas([agentNode, terminalNode], vi.fn())

    expect(reactFlowProps.latest?.multiSelectionKeyCode).toBeNull()
    expect(reactFlowProps.latest?.selectionKeyCode).toBeNull()
  })

  it('delegates a stationary click to selection and commits only a real mouse pan', () => {
    const { agentNode, terminalNode } = createNodes()
    const onPaneClick = vi.fn()
    const onViewportChange = vi.fn()
    const onViewportInteractionStart = vi.fn()
    const coordinator = createRenderingCoordinator()
    renderCanvas([agentNode, terminalNode], vi.fn(), onPaneClick, onViewportInteractionStart, {
      onViewportChange,
      terminalZoomRasterCoordinator: coordinator
    })
    const start = { x: 0, y: 0, zoom: 1 }
    const end = { ...start, x: 20 }
    const flow = reactFlowProps.latest!
    act(() => {
      flow.onMoveStart?.(new MouseEvent('mousedown'), start)
      flow.onMoveEnd?.(new MouseEvent('mouseup'), start)
      flow.onPaneClick?.()
    })
    expect(coordinator.beginInteraction).not.toHaveBeenCalled()
    expect(coordinator.endInteraction).not.toHaveBeenCalled()
    expect(onViewportChange).not.toHaveBeenCalled()
    expect(onViewportInteractionStart).not.toHaveBeenCalled()
    expect(onPaneClick).toHaveBeenCalledOnce()

    act(() => {
      flow.onMoveStart?.(new MouseEvent('mousedown'), start)
      flow.onMove?.(new MouseEvent('mousemove'), end)
      flow.onMoveEnd?.(new MouseEvent('mouseup'), end)
    })
    expect(coordinator.beginInteraction).toHaveBeenCalledOnce()
    expect(coordinator.endInteraction).toHaveBeenCalledExactlyOnceWith(end.zoom)
    expect(onViewportChange).toHaveBeenCalledExactlyOnceWith(end)
    act(() => flow.onMoveStart?.(null))
    expect(onViewportInteractionStart).toHaveBeenCalledOnce()
    expect(viewportMotionSpies.cancel).toHaveBeenCalledOnce()
    expect(directZoomSpies.cancel).toHaveBeenCalledOnce()
  })

  it('leaves wheel zoom to the anchored direct zoom controller', () => {
    const { agentNode, terminalNode } = createNodes()

    renderCanvas([agentNode, terminalNode], vi.fn())

    expect(reactFlowProps.latest?.zoomOnScroll).toBe(false)
  })

  it.each([null, undefined])('ends React Flow automatic movement with source %s', (event) => {
    const { terminalNode } = createNodes()
    const coordinator = createRenderingCoordinator()
    renderCanvas([terminalNode], vi.fn(), vi.fn(), vi.fn(), {
      terminalZoomRasterCoordinator: coordinator
    })
    const viewport = { x: -120, y: 30, zoom: 1.25 }

    act(() => {
      reactFlowProps.latest?.onMoveStart?.(event)
      reactFlowProps.latest?.onMove?.(event, viewport)
      reactFlowProps.latest?.onMoveEnd?.(event, viewport)
    })

    expect(coordinator.beginInteraction).toHaveBeenCalledOnce()
    expect(coordinator.endInteraction).toHaveBeenCalledExactlyOnceWith(viewport.zoom)
  })

  it.each(['terminalNode', 'agentNode'] as const)(
    'ends edge auto-pan when dragging %s stops, including a late move-end',
    (nodeKey) => {
      const node = createNodes()[nodeKey]
      const coordinator = createRenderingCoordinator()
      const viewport = { x: -120, y: 30, zoom: 1.25 }
      const instance = { getZoom: () => viewport.zoom } as ReactFlowModule.ReactFlowInstance<
        WorkbenchFlowNode,
        ReactFlowModule.Edge
      >
      renderCanvas([node], vi.fn(), vi.fn(), vi.fn(), {
        terminalZoomRasterCoordinator: coordinator,
        reactFlowInstanceRef: { current: instance }
      })

      act(() => {
        reactFlowProps.latest?.onNodeDragStart?.({} as MouseEvent, node)
        reactFlowProps.latest?.onMoveStart?.(null)
        reactFlowProps.latest?.onMove?.(null, viewport)
        reactFlowProps.latest?.onMoveEnd?.(null, viewport)
      })
      expect(coordinator.beginInteraction).toHaveBeenCalledOnce()
      expect(coordinator.endInteraction).not.toHaveBeenCalled()

      act(() => reactFlowProps.latest?.onNodeDragStop?.({} as MouseEvent, node))
      expect(coordinator.endInteraction).toHaveBeenCalledExactlyOnceWith(viewport.zoom)

      act(() => reactFlowProps.latest?.onMoveEnd?.(null, viewport))
      expect(coordinator.endInteraction).toHaveBeenCalledOnce()
    }
  )

  it('keeps controller motion active when a node drag ends without auto-pan', async () => {
    const { terminalNode } = createNodes()
    const coordinator = createRenderingCoordinator()
    const viewport = { x: -120, y: 30, zoom: 1.25 }
    const instance = {
      getZoom: () => viewport.zoom,
      setViewport: vi.fn(async () => {
        reactFlowProps.latest?.onMoveStart?.(null)
        return true
      })
    } as unknown as ReactFlowModule.ReactFlowInstance<WorkbenchFlowNode, ReactFlowModule.Edge>
    renderCanvas([terminalNode], vi.fn(), vi.fn(), vi.fn(), {
      terminalZoomRasterCoordinator: coordinator,
      reactFlowInstanceRef: { current: instance }
    })

    act(() => reactFlowProps.latest?.onNodeDragStart?.({} as MouseEvent, terminalNode))
    await act(async () => {
      await applyWorkbenchViewport(instance, viewport)
    })
    act(() => reactFlowProps.latest?.onNodeDragStop?.({} as MouseEvent, terminalNode))
    act(() => reactFlowProps.latest?.onMoveEnd?.(null, viewport))

    expect(coordinator.endInteraction).not.toHaveBeenCalled()
    expect(coordinator.requestRasterAlignment).toHaveBeenCalledOnce()
  })

  it.each(['programmatic', 'wheel'])(
    'ignores a delayed %s frame end but ends the next automatic move',
    async (source) => {
      const { terminalNode } = createNodes()
      const coordinator = createRenderingCoordinator()
      const viewport = { x: -120, y: 30, zoom: 1.25 }
      const instance = {
        getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
        setViewport: vi.fn(async (next: ReactFlowModule.Viewport) => {
          reactFlowProps.latest?.onMoveStart?.(null)
          reactFlowProps.latest?.onMove?.(null, next)
          return true
        })
      } as unknown as ReactFlowModule.ReactFlowInstance<WorkbenchFlowNode, ReactFlowModule.Edge>
      renderCanvas([terminalNode], vi.fn(), vi.fn(), vi.fn(), {
        terminalZoomRasterCoordinator: coordinator,
        reactFlowInstanceRef: { current: instance }
      })

      await act(async () => {
        if (source === 'programmatic') {
          await applyWorkbenchViewport(instance, viewport)
        } else {
          const controller = createWorkbenchDirectZoomController({
            cancelFrame: vi.fn(),
            cancelTimeout: vi.fn(),
            now: () => 0,
            requestFrame: () => 1,
            requestTimeout: () => 1
          })
          controller.retarget(instance, {
            anchor: { x: 0, y: 0 },
            deltaZoomStops: Math.log2(viewport.zoom),
            reducedMotion: true
          })
          controller.cancel()
        }
      })
      act(() => reactFlowProps.latest?.onMoveEnd?.(null, viewport))
      expect(coordinator.endInteraction).not.toHaveBeenCalled()

      act(() => {
        reactFlowProps.latest?.onMoveStart?.(null)
        reactFlowProps.latest?.onMoveEnd?.(null, viewport)
      })
      expect(coordinator.endInteraction).toHaveBeenCalledExactlyOnceWith(viewport.zoom)
    }
  )

  it('keeps viewport presentation frames out of the React Flow tree until detail changes', () => {
    const { agentNode, terminalNode } = createNodes()

    renderCanvas([agentNode, terminalNode], vi.fn(), vi.fn(), vi.fn(), {
      reduceVisualNoise: true
    })
    const initialRenderCount = reactFlowProps.renderCount
    const initialNodes = reactFlowProps.latest?.nodes

    act(() => {
      reactFlowProps.latest?.onMove?.(new MouseEvent('mousemove'), {
        x: -80,
        y: 40,
        zoom: 0.96
      })
      reactFlowProps.latest?.onMove?.(new MouseEvent('mousemove'), {
        x: -160,
        y: 80,
        zoom: 0.9
      })
    })

    expect(reactFlowProps.renderCount).toBe(initialRenderCount)
    expect(reactFlowProps.latest?.nodes).toBe(initialNodes)

    act(() => {
      reactFlowProps.latest?.onMove?.(new MouseEvent('mousemove'), {
        x: -240,
        y: 120,
        zoom: 0.72
      })
    })

    expect(reactFlowProps.renderCount).toBe(initialRenderCount + 1)
    expect(document.querySelector('.canvas-surface')).toHaveAttribute(
      'data-canvas-detail',
      'compact'
    )
  })
})

interface MockReactFlowProps {
  readonly children?: ReactNode
  readonly multiSelectionKeyCode?: string | null
  readonly nodes?: WorkbenchFlowNode[]
  readonly edges?: ReactFlowModule.Edge[]
  readonly zIndexMode?: string
  readonly onNodeDragStart?: (event: MouseEvent, node: WorkbenchFlowNode) => void
  readonly onNodeDragStop?: (event: MouseEvent, node: WorkbenchFlowNode) => void
  readonly onNodesChange?: (changes: NodeChange<WorkbenchFlowNode>[]) => void
  readonly onMove?: (
    event: MouseEvent | null | undefined,
    viewport: { readonly x: number; readonly y: number; readonly zoom: number }
  ) => void
  readonly onPaneClick?: () => void
  readonly onMoveStart?: (
    event: MouseEvent | null | undefined,
    viewport?: ReactFlowModule.Viewport
  ) => void
  readonly onMoveEnd?: (
    event: MouseEvent | null | undefined,
    viewport: ReactFlowModule.Viewport
  ) => void
  readonly selectionKeyCode?: string | null
  readonly zoomOnScroll?: boolean
}

function renderCanvas(
  nodes: WorkbenchFlowNode[],
  onNodesChange: (changes: NodeChange<WorkbenchFlowNode>[]) => void,
  onPaneClick = vi.fn(),
  onViewportInteractionStart = vi.fn(),
  overrides: Partial<WorkbenchCanvasProps> = {}
) {
  const nodeStore = createWorkbenchNodeStore(nodes)
  render(
    <WorkbenchCanvas
      shortcutTooltips={{
        openSettings: '打开设置 (⌘,)',
        toggleSidebar: '切换侧边栏 (⌘B)',
        addProject: '添加项目 (⌘O)',
        createBranchWorkspace: '新建分支工作区 (⌘N)',
        previousWorkspace: '上一个工作区 (⌘⇧↑)',
        nextWorkspace: '下一个工作区 (⌘⇧↓)',
        createTerminal: '新建终端 (⌘T)',
        createAgent: '新建 Agent (⌘⇧A)',
        groupTerminals: '新建组合 (⌘G)',
        selectCanvasNodeLeft: '选择左侧节点 (⌘←)',
        selectCanvasNodeRight: '选择右侧节点 (⌘→)',
        selectCanvasNodeUp: '选择上方节点 (⌘↑)',
        selectCanvasNodeDown: '选择下方节点 (⌘↓)',
        zoomCanvasIn: '放大画布 (⌘])',
        zoomCanvasOut: '缩小画布 (⌘[)',
        fitCanvas: '适应画布 (⌘1)',
        toggleMinimap: '收起或展开小地图 (⌘⇧M)'
      }}
      isDesktopRuntime={true}
      terminalRuntimeAvailability={{
        phase: 'ready',
        epoch: 1,
        errorCode: null,
        retryable: false
      }}
      isMinimapCollapsed={false}
      currentWorkbench={null}
      currentWorkspace={undefined}
      nodeStore={nodeStore}
      nodeTypes={{}}
      reactFlowInstanceRef={{ current: null }}
      minimapNodeInteraction={{ getLabel: (id) => id, setHoveredBlockId: vi.fn() }}
      onCreateTerminalBlock={vi.fn()}
      onCreateWorkspaceAgent={vi.fn()}
      onZoomCanvasIn={vi.fn()}
      onZoomCanvasOut={vi.fn()}
      onFitCanvas={vi.fn()}
      onBeginTerminalGroupSelection={vi.fn()}
      onCreateTerminalGroup={vi.fn()}
      onCancelTerminalGroupSelection={vi.fn()}
      isTerminalGroupSelectionMode={false}
      selectedTerminalGroupCandidateCount={0}
      canBeginTerminalGroupSelection={true}
      canCreateTerminalGroup={false}
      onNodesChange={onNodesChange}
      onNodeClick={vi.fn()}
      onPaneClick={onPaneClick}
      onNodeDrag={vi.fn()}
      onNodeDragStart={vi.fn()}
      onNodeDragStop={vi.fn()}
      onViewportChange={vi.fn()}
      onViewportInteractionStart={onViewportInteractionStart}
      onMinimapNodeClick={vi.fn()}
      onToggleMinimap={vi.fn()}
      getMiniMapNodeColor={() => '#fff'}
      getMiniMapNodeStrokeColor={() => '#000'}
      getMiniMapNodeClassName={() => ''}
      {...overrides}
    />
  )
  return nodeStore
}

function createRenderingCoordinator() {
  return {
    beginInteraction: vi.fn(),
    endInteraction: vi.fn(),
    requestRasterAlignment: vi.fn(),
    updateCanvasZoom: vi.fn()
  }
}

function createNodes(): {
  readonly agentNode: AgentConsoleFlowNode
  readonly terminalNode: TerminalFlowNode
} {
  const [terminalNode] = createTerminalFlowNodes({
    graph: {
      id: 'graph-1',
      projectId: 'project-1',
      workspaceId: 'main',
      viewport: { x: 0, y: 0, zoom: 1 },
      blocks: [
        {
          id: 'terminal-1',
          type: 'terminal',
          name: 'Terminal 1',
          description: '',
          launchCommand: '',
          position: { x: 320, y: 200 },
          size: { width: 420, height: 306 }
        }
      ],
      terminalGroups: []
    },
    handlers: createTerminalHandlers(),
    hoveredTerminalBlockId: null,
    terminalStates: {}
  })
  const agentNode = createAgentConsoleFlowNode({
    agent: {
      agentId: 'agent-1',
      cleancodeMcpEnabled: true,
      name: 'Agent 1',
      projectId: 'project-1',
      providerId: 'codex',
      workspaceId: 'main',
      layout: {
        position: { x: 560, y: 200 },
        size: { width: 440, height: 520 }
      }
    },
    currentWorkbench: null,
    currentWorkspace: null,
    isSelected: true,
    onGraphUpdated: vi.fn(),
    onMcpCapabilityChange: vi.fn(async () => undefined),
    onRemove: vi.fn(),
    onRename: vi.fn(),
    onResize: vi.fn()
  })

  return {
    agentNode,
    terminalNode: terminalNode as TerminalFlowNode
  }
}

function createPositionChange(id: string, x: number, y: number): NodeChange<WorkbenchFlowNode> {
  return { id, type: 'position', position: { x, y }, dragging: true }
}

function createTerminalHandlers() {
  return {
    onStart: vi.fn(),
    onStop: vi.fn(),
    onQuickLaunch: vi.fn(),
    onRestart: vi.fn(),
    onDelete: vi.fn(),
    onUpdateDefinition: vi.fn(),
    onInput: vi.fn(),
    onResize: vi.fn(),
    onResizeBlock: vi.fn(async () => undefined),
    onToggleTerminalGroupCandidate: vi.fn()
  }
}
