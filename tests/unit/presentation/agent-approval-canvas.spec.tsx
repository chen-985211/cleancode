import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactFlowProps } from '@xyflow/react'
import type * as ReactFlowModule from '@xyflow/react'

import type { AgentToolApprovalRequest } from '../../../src/contexts/agent/application/dto/AgentSessionProtocol'
import { AppShell } from '../../../src/presentation/app-shell/shell/AppShell'
import type { WorkbenchFlowNode } from '../../../src/presentation/app-shell/types/workbenchFlowNode'
import {
  createAgentSessionSnapshot,
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'

const flow = vi.hoisted(() => ({ props: null as ReactFlowProps<WorkbenchFlowNode> | null }))
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactFlowModule>()
  return {
    ...actual,
    ReactFlow: (props: ReactFlowProps<WorkbenchFlowNode>) => {
      flow.props = props
      return <actual.ReactFlow {...props} />
    }
  }
})

vi.mock('@xterm/xterm', () => ({
  Terminal: class FakeTerminal {
    cols = 88
    rows = 24
    options = {}
    readonly attachCustomKeyEventHandler = vi.fn()
    readonly dispose = vi.fn()
    readonly getSelection = vi.fn(() => '')
    readonly hasSelection = vi.fn(() => false)
    readonly loadAddon = vi.fn()
    readonly onData = vi.fn(() => ({ dispose: vi.fn() }))
    readonly onResize = vi.fn(() => ({ dispose: vi.fn() }))
    readonly open = vi.fn()
    readonly reset = vi.fn()
    readonly write = vi.fn()
  }
}))

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class FakeFitAddon {
    readonly fit = vi.fn()
  }
}))

describe('Agent destructive approval canvas', () => {
  let originalResizeObserver: typeof ResizeObserver | undefined

  beforeEach(() => {
    originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class StubResizeObserver {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  })

  afterEach(() => {
    if (originalResizeObserver) {
      globalThis.ResizeObserver = originalResizeObserver
    } else {
      Reflect.deleteProperty(globalThis, 'ResizeObserver')
    }
    Object.defineProperty(window, 'cleancode', { configurable: true, value: undefined })
  })

  it('connects the Agent to the exact target and exposes approve or retain actions', async () => {
    const baseWorkbench = createWorkbenchSnapshot('/repo/app', 'app')
    const workbench = {
      ...baseWorkbench,
      agents: [
        {
          agentId: 'agent-1',
          cleancodeMcpEnabled: true,
          layout: { position: { x: 540, y: 120 }, size: { height: 520, width: 720 } },
          name: 'Agent 1',
          projectId: baseWorkbench.project.id,
          providerId: 'codex',
          workspaceId: 'main'
        }
      ],
      graph: {
        ...baseWorkbench.graph,
        blocks: [
          {
            description: 'FastAPI 开发服务器',
            id: 'terminal-1',
            launchCommand: 'pnpm dev:api',
            name: 'Backend API',
            position: { x: 80, y: 80 },
            size: { height: 260, width: 420 },
            type: 'terminal' as const
          },
          {
            description: '管理后台',
            id: 'terminal-2',
            launchCommand: 'pnpm dev:web',
            name: 'Admin Web',
            position: { x: 540, y: 80 },
            size: { height: 260, width: 420 },
            type: 'terminal' as const
          }
        ],
        connections: [{ id: 'api-web', sourceBlockId: 'terminal-1', targetBlockId: 'terminal-2' }],
        terminalGroups: [
          {
            id: 'group-1',
            isCollapsed: false,
            memberBlockIds: ['terminal-1', 'terminal-2'],
            name: '启动项目',
            position: { x: 60, y: 60 },
            size: { height: 320, width: 920 },
            type: 'terminal-group' as const
          }
        ]
      }
    }
    let approvalListener: ((event: AgentToolApprovalRequest) => void) | null = null
    const approveAgentTool = vi.fn(async () => ({ graph: workbench.graph, status: 'completed' }))
    const rejectAgentTool = vi.fn(async () => undefined)

    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        approveAgentTool,
        attachAgentSession: vi.fn(async (command) =>
          createAgentSessionSnapshot({
            agentId: command.agentId,
            gitBranch: command.gitBranch ?? null,
            projectDirectory: '/repo/app',
            projectId: command.projectId,
            providerId: 'codex',
            sessionId: 'agent-session-1',
            terminalSourceTheme: command.terminalSourceTheme,
            workspaceDirectory: '/repo/app',
            workspaceId: 'main'
          })
        ),
        inspectCodexCli: vi.fn(async () => ({
          status: 'installed',
          version: 'codex-cli 0.143.0'
        })),
        listWorkbenches: vi.fn(async () => [workbench]),
        onAgentToolApprovalRequested: vi.fn((listener) => {
          approvalListener = listener
          return vi.fn()
        }),
        rejectAgentTool
      })
    })

    render(<AppShell />)

    await waitFor(() => expect(window.cleancode?.attachAgentSession).toHaveBeenCalled())
    expect(approvalListener).toBeTruthy()
    expect(document.querySelector('.agent-approval-intent-handle--source')).toHaveAttribute(
      'data-handleid',
      'agent-approval-source'
    )
    expect(document.querySelectorAll('.agent-approval-intent-handle--target')).toHaveLength(3)
    for (const targetHandle of document.querySelectorAll('.agent-approval-intent-handle--target')) {
      expect(targetHandle).toHaveAttribute('data-handleid', 'agent-approval-target')
    }

    const consoleNode = document.querySelector('[data-agent-console-node="agent-1"]')!
    const shell = consoleNode.querySelector('.agent-console__terminal-shell')!
    expect(screen.queryByLabelText('展开审批卡', { selector: 'button' })).not.toBeInTheDocument()

    const firstRequest: AgentToolApprovalRequest = {
      agentId: 'agent-1',
      approvalId: 'approval-1',
      projectDirectory: '/repo/app',
      sessionId: 'agent-session-1',
      summary: '删除终端积木 terminal-1',
      target: { blockId: 'terminal-1', kind: 'terminal_block' },
      toolName: 'delete_block',
      workspaceId: 'main'
    }
    act(() =>
      approvalListener?.({ ...firstRequest, agentId: 'another-agent', approvalId: 'other' })
    )
    expect(consoleNode.querySelector('button[aria-label*="审批卡"]')).toBeNull()
    act(() => approvalListener?.(firstRequest))

    await waitFor(() =>
      expect(document.querySelector('[data-agent-console-node="agent-1"]')).toHaveAttribute(
        'data-approval-state',
        'pending'
      )
    )
    expect(document.querySelector('.agent-tool-approval-card')).toBeInTheDocument()
    expect(await screen.findByText('删除「Backend API」？')).toBeInTheDocument()
    const toggle = screen.getByLabelText('收起审批卡', { selector: 'button' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(shell).toHaveAttribute('inert')
    const selectedEdge = () => flow.props?.edges?.find((edge) => edge.id === 'api-web')?.selected
    act(() => flow.props!.onEdgesChange!([{ id: 'api-web', type: 'select', selected: true }]))
    expect(selectedEdge()).toBe(true)
    fireEvent.click(toggle)
    expect(selectedEdge()).toBe(true)
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toHaveAttribute('hidden')
    expect(shell).not.toHaveAttribute('inert')
    expect(consoleNode.querySelector('.agent-console__terminal-shell')).toBe(shell)
    act(() =>
      approvalListener?.({
        ...firstRequest,
        approvalId: 'approval-2',
        summary: '删除终端积木 terminal-2',
        target: { blockId: 'terminal-2', kind: 'terminal_block' }
      })
    )
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(approveAgentTool).not.toHaveBeenCalled()
    expect(rejectAgentTool).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('展开审批卡', { selector: 'button' }))
    expect(selectedEdge()).toBe(true)
    fireEvent.click(consoleNode.querySelector('.agent-console__header')!)
    expect(selectedEdge()).toBe(false)
    expect(screen.getByText('1 / 2')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('当前第 1 个，共 2 个审批请求')).toBeInTheDocument()
    fireEvent.keyDown(screen.getByText('删除', { selector: 'button' }), { key: 'Escape' })
    expect(screen.getByLabelText('展开审批卡', { selector: 'button' })).toHaveAttribute(
      'aria-expanded',
      'false'
    )
    fireEvent.click(toggle)
    expect(screen.getByText('删除「Backend API」？')).toBeInTheDocument()
    expect(screen.getByText('Backend API')).toBeInTheDocument()
    const approvalTarget = document.querySelector('[data-terminal-block-id="terminal-1"]')
    expect(approvalTarget).toHaveClass('terminal-node--approval-target')
    expect(approvalTarget?.querySelector('.agent-approval-target-chip')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('删除', { selector: 'button' }))
    expect(approveAgentTool).toHaveBeenCalledWith({ approvalId: 'approval-1' })

    await screen.findByText('删除「Admin Web」？')
    fireEvent.click(await screen.findByText('保留', { selector: 'button' }))
    expect(rejectAgentTool).toHaveBeenCalledWith({ approvalId: 'approval-2' })
    await waitFor(() =>
      expect(
        screen.queryByLabelText(/[收展][起开]审批卡/, { selector: 'button' })
      ).not.toBeInTheDocument()
    )
  })
})
