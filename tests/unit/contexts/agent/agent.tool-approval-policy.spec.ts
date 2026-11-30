import { requiresAgentToolApproval } from '../../../../src/contexts/agent/domain/policies/AgentToolApprovalPolicy'

describe('agent tool approval policy', () => {
  it('requires Agent approval only for merging TODOs and deleting a terminal', () => {
    expect(requiresAgentToolApproval('todo_merge')).toBe(true)
    expect(requiresAgentToolApproval('todo_update')).toBe(false)
    expect(requiresAgentToolApproval('delete_block')).toBe(true)
    expect(requiresAgentToolApproval('delete_terminal_group')).toBe(false)
    expect(requiresAgentToolApproval('disconnect_terminal_blocks')).toBe(false)
    expect(requiresAgentToolApproval('create_block')).toBe(false)
    expect(requiresAgentToolApproval('update_block')).toBe(false)
    expect(requiresAgentToolApproval('create_terminal_group')).toBe(false)
    expect(requiresAgentToolApproval('move_terminal_workflow_to_group')).toBe(false)
    expect(requiresAgentToolApproval('update_terminal_group')).toBe(false)
    expect(requiresAgentToolApproval('update_terminal_execution_config')).toBe(false)
    expect(requiresAgentToolApproval('connect_terminal_blocks')).toBe(false)
    expect(requiresAgentToolApproval('inspect_terminal_workflow_plan')).toBe(false)
    expect(requiresAgentToolApproval('inspect_graph')).toBe(false)
    expect(requiresAgentToolApproval('arrange_terminal_layout')).toBe(false)
  })
})
