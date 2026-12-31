import type { AgentNavigationEntry, AgentNavigationScope } from '../dto/WorkspaceAgentSnapshot'

export interface AgentNavigationReader {
  readNavigation(scopes: readonly AgentNavigationScope[]): Promise<readonly AgentNavigationEntry[]>
}
