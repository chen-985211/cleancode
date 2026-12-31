import type { WorkspaceAgentSnapshot } from '../../../contexts/agent/application/dto/WorkspaceAgentSnapshot'

export type AgentRemoval = Pick<WorkspaceAgentSnapshot, 'projectId' | 'workspaceId' | 'agentId'>

export function isAgentRemovalPending(
  pending: readonly AgentRemoval[] | undefined,
  agent: AgentRemoval
): boolean {
  return (
    pending?.some(
      (entry) =>
        entry.projectId === agent.projectId &&
        entry.workspaceId === agent.workspaceId &&
        entry.agentId === agent.agentId
    ) ?? false
  )
}
