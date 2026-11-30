import { AgentSession } from '../../src/contexts/agent/domain/aggregates/AgentSession'
import type { AgentSessionRepository } from '../../src/contexts/agent/application/ports/AgentSessionRepository'
import type { AgentBlockGraphToolPort } from '../../src/contexts/agent/application/ports/AgentBlockGraphToolPort'

const defaultScope = { projectId: 'p', workspaceId: 'w' }

export function agent(agentId: string, providerId: string, scope = defaultScope) {
  return AgentSession.create({
    agentId,
    providerId,
    name: agentId,
    ...scope,
    layout: { position: { x: 0, y: 0 }, size: { width: 720, height: 460 } }
  })
}

export function attach(agentId: string, providerId: string, scope = defaultScope) {
  return {
    agentId,
    providerId,
    ...scope,
    projectDirectory: '/repo',
    workspaceDirectory: '/repo',
    terminalSourceTheme: 'dark' as const,
    persistenceMode: 'ephemeral' as const,
    onGraphUpdated: () => undefined,
    onToolApprovalRequested: () => undefined
  }
}

export function memoryRepository(agents: AgentSession[]): AgentSessionRepository {
  return {
    findWorkspace: async (projectId, workspaceId) =>
      agents.filter((entry) => entry.projectId === projectId && entry.workspaceId === workspaceId),
    findAgent: async (projectId, workspaceId, agentId) =>
      agents.find(
        (entry) =>
          entry.projectId === projectId && entry.workspaceId === workspaceId && entry.id === agentId
      ) ?? null,
    find: async () => null,
    save: async () => undefined,
    delete: async () => undefined,
    deleteAgent: async () => undefined,
    deleteProject: async () => undefined
  }
}

export function unavailableGraphTools(): AgentBlockGraphToolPort {
  const unavailable = async (): Promise<never> => {
    throw new Error('Unexpected call to the block graph.')
  }
  return {
    arrangeTerminalLayout: unavailable,
    inspectGraph: unavailable,
    createTerminalBlock: unavailable,
    createTerminalWorkflow: unavailable,
    updateTerminalBlock: unavailable,
    deleteTerminalBlock: unavailable,
    createTerminalGroup: unavailable,
    moveTerminalWorkflowToGroup: unavailable,
    updateTerminalGroup: unavailable,
    deleteTerminalGroup: unavailable,
    updateTerminalExecutionConfig: unavailable,
    connectTerminalBlocks: unavailable,
    disconnectTerminalBlocks: unavailable,
    inspectTerminalWorkflowPlan: unavailable
  }
}
