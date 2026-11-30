import {
  agentToolCategoryByName,
  type AgentToolCategories
} from '../../domain/value-objects/AgentToolCategories'
import type { AgentToolName } from '../../domain/value-objects/AgentToolName'
import { agentMcpDenial, createAgentMcpConfiguration } from '../dto/AgentMcpConfiguration'
import { createAgentError } from '../errors/AgentErrors'
import { transitionAgentRuntime, type ManagedAgentSession } from './AgentSessionRuntimeState'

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
  categories?: AgentToolCategories
) {
  const configuration = createAgentMcpConfiguration(categories, session.cleancodeMcpEnabled)
  session.mcpConfiguration = configuration
  for (const category of ['canvas', 'collaboration'] as const) {
    const denied = agentMcpDenial(configuration, category)
    if (denied && session.mcpGrants?.[category]) {
      session.mcpGrants[category].abort(denied)
      delete session.mcpGrants[category]
    }
  }
  if (session.mcpRegistration) session.mcpRegistration.updateConfiguration(configuration)
  else if (!configuration.catalog.tools.length) transitionAgentRuntime(session, { mcp: 'disabled' })
  else if (session.runtime.launch.status === 'running')
    transitionAgentRuntime(session, { mcp: 'failed' })
  session.messageDelivery?.refresh()
  return configuration
}
