import { fireEvent, render, screen } from '@testing-library/react'

import type { AgentToolApprovalRequest } from '../../../src/contexts/agent/application/dto/AgentSessionProtocol'
import type { BlockGraphSnapshot } from '../../../src/contexts/block-graph/application/dto/BlockGraphSnapshot'
import { AgentToolApprovalCard } from '../../../src/presentation/app-shell/workbench/nodes/agent/AgentToolApprovalCard'
import { resolveAgentApprovalPresentation } from '../../../src/presentation/app-shell/projections/agentApprovalPresentation'

describe('Agent tool approval card', () => {
  it('names every TODO row and offers a merge decision independently of the canvas', () => {
    const approval = {
      ...createApproval({
        kind: 'todo_merge',
        rows: [
          { id: 'first', text: 'Design' },
          { id: 'second', text: 'Test' }
        ],
        text: 'Design and test'
      }),
      toolName: 'todo_merge' as const
    }
    const onApprove = vi.fn()
    render(
      <AgentToolApprovalCard
        presentation={resolveAgentApprovalPresentation(approval, null)}
        queueCount={0}
        onApprove={onApprove}
        onDismiss={vi.fn()}
        onLocate={vi.fn()}
        onReject={vi.fn()}
      />
    )
    expect(screen.getByRole('heading', { name: '合并待办' })).toBeVisible()
    expect(screen.getByRole('group', { name: '合并结果' })).toBeVisible()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByRole('group', { name: '合并结果' })).toHaveTextContent('Design and test')
    expect(screen.queryByText('需要你的确认')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '合并' }))
    expect(onApprove).toHaveBeenCalledOnce()
  })
  it('asks about the named terminal and exposes the deletion impact on its action', () => {
    const onApprove = vi.fn()
    const onLocate = vi.fn()
    const onReject = vi.fn()
    const presentation = resolveAgentApprovalPresentation(
      createApproval({ blockId: 'terminal-api', kind: 'terminal_block' }),
      graph
    )

    render(
      <AgentToolApprovalCard
        presentation={presentation}
        queueCount={2}
        onApprove={onApprove}
        onDismiss={vi.fn()}
        onLocate={onLocate}
        onReject={onReject}
      />
    )

    expect(screen.getByRole('heading', { name: '删除「Backend API」？' })).toBeVisible()
    expect(screen.queryByText('FastAPI 开发服务器')).not.toBeInTheDocument()
    expect(screen.queryByText(/启动项目|terminal-api/)).not.toBeInTheDocument()
    expect(screen.queryByTitle('terminal-api')).not.toBeInTheDocument()
    const remove = screen.getByRole('button', { name: '删除' })
    expect(remove).toHaveAccessibleDescription('会话将结束，恢复记录和画布连线也会被移除。')
    expect(screen.queryByText(/会话将结束/)).not.toBeInTheDocument()
    expect(screen.getByText('1 / 3')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('当前第 1 个，共 3 个审批请求')

    fireEvent.click(screen.getByRole('button', { name: '在画布中查看 Backend API' }))
    expect(onApprove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '保留' }))
    fireEvent.click(remove)
    expect(onLocate).toHaveBeenCalledOnce()
    expect(onReject).toHaveBeenCalledOnce()
    expect(onApprove).toHaveBeenCalledOnce()
  })

  it.each([
    ['terminal-api', '启动项目 · 同名终端 1/2'],
    ['terminal-web', '启动项目 · 同名终端 2/2']
  ])('identifies %s among identical terminals in the same collapsed group', (blockId, detail) => {
    const duplicateGraph = {
      ...graph,
      blocks: [...graph.blocks].reverse().map((block) => ({
        ...block,
        name: '预览',
        description: '',
        launchCommand: 'pnpm dev'
      })),
      terminalGroups: graph.terminalGroups.map((group) => ({ ...group, isCollapsed: true }))
    }
    const request = createApproval({ kind: 'terminal_block', blockId })
    const card = (snapshot: BlockGraphSnapshot) => (
      <AgentToolApprovalCard
        presentation={resolveAgentApprovalPresentation(request, snapshot)}
        queueCount={0}
        onApprove={vi.fn()}
        onDismiss={vi.fn()}
        onLocate={vi.fn()}
        onReject={vi.fn()}
      />
    )
    const view = render(card(duplicateGraph))
    const heading = screen.getByRole('heading', { name: '删除「预览」？' })
    expect(screen.getByText(detail)).toBeVisible()
    expect(heading).toHaveAccessibleDescription(detail)
    expect(screen.queryByText(/terminal-api|terminal-web/)).not.toBeInTheDocument()

    view.rerender(
      card({
        ...duplicateGraph,
        blocks: duplicateGraph.blocks.map((block) =>
          block.id === blockId ? { ...block, description: '前端预览' } : block
        )
      })
    )
    expect(heading).toHaveAccessibleDescription('前端预览')
    expect(screen.queryByText(detail)).not.toBeInTheDocument()

    view.rerender(card({ ...duplicateGraph, terminalGroups: [] }))
    expect(heading).toHaveAccessibleDescription(detail.replace('启动项目 · ', ''))
    view.rerender(card(graph))
    expect(heading).not.toHaveAccessibleDescription()
  })

  it('shows deterministic progress and missing-target states', () => {
    const request = createApproval({ blockId: 'missing-terminal', kind: 'terminal_block' })
    const { rerender } = render(
      <AgentToolApprovalCard
        presentation={resolveAgentApprovalPresentation({ phase: 'awaiting', request }, graph)}
        queueCount={0}
        onApprove={vi.fn()}
        onDismiss={vi.fn()}
        onLocate={vi.fn()}
        onReject={vi.fn()}
      />
    )

    expect(screen.getByRole('status')).toHaveTextContent('终端已不在画布上')
    expect(screen.queryByText(/missing-terminal/)).not.toBeInTheDocument()
    expect(screen.queryByTitle('missing-terminal')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /在画布中查看/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '删除' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '保留' })).toBeEnabled()

    rerender(
      <AgentToolApprovalCard
        presentation={resolveAgentApprovalPresentation(
          {
            phase: 'approving',
            request: createApproval({ blockId: 'terminal-api', kind: 'terminal_block' })
          },
          graph
        )}
        queueCount={0}
        onApprove={vi.fn()}
        onDismiss={vi.fn()}
        onLocate={vi.fn()}
        onReject={vi.fn()}
      />
    )
    expect(screen.getByRole('button', { name: '正在删除…' })).toBeDisabled()
  })
})

function createApproval(target: AgentToolApprovalRequest['target']): AgentToolApprovalRequest {
  return {
    agentId: 'agent-1',
    approvalId: 'approval-1',
    projectDirectory: '/repo/app',
    sessionId: 'session-1',
    summary: '删除画布对象',
    target,
    toolName: target.kind === 'terminal_block' ? 'delete_block' : 'todo_merge',
    workspaceId: 'main'
  }
}

const graph: BlockGraphSnapshot = {
  blocks: [
    {
      description: 'FastAPI 开发服务器',
      id: 'terminal-api',
      launchCommand: 'pnpm dev:api',
      name: 'Backend API',
      position: { x: 100, y: 100 },
      size: { height: 260, width: 420 },
      type: 'terminal'
    },
    {
      description: '管理后台',
      id: 'terminal-web',
      launchCommand: 'pnpm dev:web',
      name: 'Admin Web',
      position: { x: 560, y: 100 },
      size: { height: 260, width: 420 },
      type: 'terminal'
    }
  ],
  id: 'graph-1',
  projectId: 'project-1',
  connections: [
    {
      id: 'connection-api-web',
      sourceBlockId: 'terminal-api',
      targetBlockId: 'terminal-web'
    }
  ],
  terminalGroups: [
    {
      id: 'group-app',
      isCollapsed: false,
      memberBlockIds: ['terminal-api', 'terminal-web'],
      name: '启动项目',
      position: { x: 80, y: 80 },
      size: { height: 320, width: 920 },
      type: 'terminal-group'
    }
  ],
  viewport: { x: 0, y: 0, zoom: 1 },
  workspaceId: 'main'
}
