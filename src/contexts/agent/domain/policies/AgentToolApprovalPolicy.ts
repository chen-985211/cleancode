import type { AgentToolName } from '../value-objects/AgentToolName'

export function requiresAgentToolApproval(toolName: AgentToolName): boolean {
  return toolName === 'delete_block' || toolName === 'todo_merge'
}
