import type { AgentNavigationEntry, AgentNavigationScope } from '../dto/WorkspaceAgentSnapshot'
import type { AgentNavigationReader } from '../ports/AgentNavigationReader'

export class ListAgentNavigationUseCase {
  constructor(private readonly reader: AgentNavigationReader) {}

  async execute(scopes: readonly AgentNavigationScope[]): Promise<readonly AgentNavigationEntry[]> {
    return scopes.length ? this.reader.readNavigation(scopes) : []
  }
}
