import { createAgentError } from '../errors/AgentErrors'
import {
  createAgentRuntimeSessionId,
  createInitialAgentRuntime,
  recordAgentSessionStartFailure,
  unregisterAgentMcpEndpoint,
  type ManagedAgentSession
} from './AgentSessionRuntimeState'

export function needsAgentMcpReconnect(session: ManagedAgentSession): boolean {
  const { status } = session.runtime.mcp
  return session.cleancodeMcpEnabled && (status === 'failed' || status === 'degraded')
}

/** A CLI which could not connect to its original endpoint needs a new launch configuration. */
export async function recoverAgentMcpLaunch(
  current: ManagedAgentSession,
  operations: {
    readonly canResume: boolean
    readonly prepare: (candidate: ManagedAgentSession) => Promise<void>
    readonly suspend: () => Promise<boolean>
    readonly start: (candidate: ManagedAgentSession) => Promise<void>
    readonly forget: (sessionId: string) => void
    readonly settleIdentity: () => Promise<void>
  }
): Promise<ManagedAgentSession> {
  const candidate: ManagedAgentSession = {
    ...current,
    sessionId: createAgentRuntimeSessionId(),
    callbacks: { ...current.callbacks, onRuntimeChanged: undefined },
    isTerminalRunning: false,
    launchArtifacts: null,
    messageDelivery: undefined,
    mcpRegistration: undefined,
    mcpGrants: undefined,
    initialPrompt: undefined,
    runtime: createInitialAgentRuntime({ executionDirectory: current.executionDirectory })
  }
  let adopted = false
  try {
    await operations.prepare(candidate)
    if (!candidate.mcpRegistration)
      throw createAgentError(
        'AGENT_TOOL_UNAVAILABLE',
        'The CleanCode MCP endpoint is still unavailable.'
      )
    await operations.settleIdentity()
    // A late handshake or a settings change may have repaired or disabled the
    // original connection while the replacement endpoint was being prepared.
    if (
      !needsAgentMcpReconnect(current) ||
      current.isStopping ||
      current.runtime.launch.status !== 'running'
    )
      return current
    const emptyLaunch =
      !current.mcpRegistration &&
      !current.hasConversationInput &&
      current.runtime.binding.status === 'unbound'
    if (
      !emptyLaunch &&
      !(current.providerSessionRef && current.runtime.binding.status === 'persisted')
    )
      throw createAgentError(
        'AGENT_TOOL_UNAVAILABLE',
        'Waiting for a resumable Provider conversation.',
        { reason: 'conversation_unbound' }
      )
    if (!emptyLaunch && !operations.canResume) {
      throw createAgentError(
        'AGENT_TOOL_UNAVAILABLE',
        'This Provider cannot resume the current conversation.'
      )
    }
    if (!(await operations.suspend())) return current
    candidate.providerSessionRef = current.providerSessionRef
    candidate.executionDirectory = current.executionDirectory
    candidate.callbacks = current.callbacks
    candidate.runtime = createInitialAgentRuntime({
      executionDirectory: current.executionDirectory,
      binding: current.runtime.binding.status,
      conversationTitle: current.runtime.binding.title,
      mcp: 'initializing'
    })
    current.callbacks = { ...current.callbacks, onRuntimeChanged: undefined }
    operations.forget(current.sessionId)
    adopted = true
    try {
      await operations.start(candidate)
    } catch (error) {
      recordAgentSessionStartFailure(candidate)
      throw error
    }
    return candidate
  } finally {
    if (!adopted) {
      unregisterAgentMcpEndpoint(candidate)
      operations.forget(candidate.sessionId)
    }
  }
}
