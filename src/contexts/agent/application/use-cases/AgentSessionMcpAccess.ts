import {
  agentToolCategoryByName,
  type AgentToolCategories
} from '../../domain/value-objects/AgentToolCategories'
import type { AgentToolName } from '../../domain/value-objects/AgentToolName'
import { agentMcpDenial, createAgentMcpConfiguration } from '../dto/AgentMcpConfiguration'
import { createAgentError } from '../errors/AgentErrors'
import {
  recordAgentMcpRegistrationFailure,
  registerAgentMcpEndpoint,
  transitionAgentRuntime,
  type ManagedAgentSession
} from './AgentSessionRuntimeState'
import type { AgentMcpServerPort, RegisteredAgentMcpSession } from '../ports/AgentMcpServerPort'
import type { AgentToolInvocationCoordinator } from './AgentToolInvocationCoordinator'

export function hasStandbyMcpEndpoint(session: ManagedAgentSession): boolean {
  return !!session.mcpRegistration && session.mcpConfiguration?.available === false
}

export function admitAgentMcpTool(session: ManagedAgentSession, tool: AgentToolName): AbortSignal {
  const category = agentToolCategoryByName[tool]
  if (!session.mcpConfiguration)
    throw createAgentError(
      'AGENT_TOOL_UNAVAILABLE',
      'CleanCode MCP is unavailable for this session.'
    )
  const denied = agentMcpDenial(session.mcpConfiguration, category)
  if (denied) throw denied
  session.mcpGrants ??= {}
  const grant = (session.mcpGrants[category] ??= new AbortController())
  return grant.signal
}

export function applyAgentMcpAccess(
  session: ManagedAgentSession,
  categories?: AgentToolCategories,
  available = session.mcpConfiguration?.available ?? true
) {
  const configuration = createAgentMcpConfiguration(
    categories,
    session.cleancodeMcpEnabled,
    available
  )
  session.mcpConfiguration = configuration
  for (const category of ['canvas', 'collaboration'] as const) {
    const denied = agentMcpDenial(configuration, category)
    if (denied && session.mcpGrants?.[category]) {
      session.mcpGrants[category].abort(denied)
      delete session.mcpGrants[category]
    }
  }
  if (session.mcpRegistration) session.mcpRegistration.updateConfiguration(configuration)
  else if (
    !configuration.enabled ||
    (!configuration.toolCategories.canvas && !configuration.toolCategories.collaboration)
  )
    transitionAgentRuntime(session, { mcp: 'disabled' })
  else if (session.runtime.launch.status === 'running')
    transitionAgentRuntime(session, { mcp: 'failed' })
  session.messageDelivery?.refresh()
  return configuration
}

export async function openAgentMcpAccess(
  session: ManagedAgentSession,
  server: AgentMcpServerPort,
  execute: RegisteredAgentMcpSession['executeTool'],
  invocations: AgentToolInvocationCoordinator,
  loadCategories: () => Promise<AgentToolCategories>,
  allowStandby: boolean
) {
  if (!session.mcpSupported) {
    await registerAgentMcpEndpoint(session, server, execute)
    invocations.beginSessionClosing(session.sessionId)
    return
  }
  invocations.reopenSession(session.sessionId)
  try {
    session.mcpConfiguration = createAgentMcpConfiguration(
      await loadCategories(),
      session.cleancodeMcpEnabled
    )
    await registerAgentMcpEndpoint(session, server, execute)
    return
  } catch {
    // A CLI can only use an address it received at launch. Keep a reachable,
    // authenticated endpoint with no tool access when registration can be retried.
    session.mcpConfiguration = createAgentMcpConfiguration(
      session.mcpConfiguration?.toolCategories,
      session.cleancodeMcpEnabled,
      false
    )
    if (allowStandby) {
      try {
        await registerAgentMcpEndpoint(session, server, execute)
        return
      } catch {
        // The listener itself is still unavailable.
      }
    }
    recordAgentMcpRegistrationFailure(session)
    invocations.beginSessionClosing(session.sessionId)
  }
}
