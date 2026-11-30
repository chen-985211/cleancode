import type { AgentTerminalRuntimePort } from '../ports/AgentTerminalRuntimePort'
import type { ManagedAgentActivityRegistry } from './ManagedAgentActivityRegistry'
import {
  canLaunchAgentProvider,
  matchesAgentLaunch,
  type ManagedAgentSession
} from './AgentSessionRuntimeState'
import type { AgentSessionInput } from '../dto/AgentSessionProtocol'
import { createAgentError } from '../errors/AgentErrors'

export interface ResizeCommand {
  readonly columns: number
  readonly rows: number
  readonly sessionId: string
}

export interface MetadataCommand {
  readonly agentId: string
  readonly agentName: string
  readonly sessionId: string
}

export class Coordinator {
  constructor(
    private readonly terminalRuntime: AgentTerminalRuntimePort,
    private readonly managedActivity: ManagedAgentActivityRegistry,
    private readonly findSessionById: (sessionId: string) => ManagedAgentSession | undefined
  ) {}

  write(command: AgentSessionInput): void {
    const session = this.findSessionById(command.sessionId)
    if (
      (session?.isStopping && session.runtime.launch.status === 'running') ||
      (command.expectedLaunch &&
        (!session ||
          !canLaunchAgentProvider(session, command.sessionId) ||
          session.runtime.launch.status !== 'running' ||
          !matchesAgentLaunch(session, command.expectedLaunch)))
    ) {
      throw createAgentError(
        'AGENT_WORKSPACE_SCOPE_STALE',
        'The target Agent launch is no longer active.'
      )
    }
    this.terminalRuntime.write(command.sessionId, command.input)
    if (session && command.input && session.runtime.launch.status !== 'exited') {
      session.hasConversationInput = true
    }
  }

  resize(command: ResizeCommand): void {
    const session = this.findSessionById(command.sessionId)
    if (!session) return
    session.columns = command.columns
    session.rows = command.rows
    this.terminalRuntime.resize(command.sessionId, command.columns, command.rows)
  }

  updateMetadata(command: MetadataCommand): boolean {
    const session = this.findSessionById(command.sessionId)
    if (!session || session.agentId !== command.agentId) return false
    this.updateAgentName(session, command.agentName)
    return true
  }

  updateAgentName(session: ManagedAgentSession, agentName: string): void {
    if (session.agentName === agentName) return
    session.agentName = agentName
    this.managedActivity.updateAgentName(session)
  }
}
