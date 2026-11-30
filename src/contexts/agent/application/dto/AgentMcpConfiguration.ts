import {
  normalizeAgentToolCategories,
  type AgentToolCategories,
  type AgentToolCategory
} from '../../domain/value-objects/AgentToolCategories'
import { agentCollaborationToolDefinitions } from './AgentCollaborationProtocol'
import { todoMcpDefinitions } from './AgentTodoMcpCatalog'
import { canvasMcpDefinitions } from './AgentCanvasMcpCatalog'
import { cleancodeMcpInstructions, agentMcpLaunchInstructions } from './AgentMcpInstructions'
import { createAgentError } from '../errors/AgentErrors'

export const agentMcpAccessResource = {
  uri: 'cleancode://mcp/access',
  name: 'CleanCode MCP access',
  mimeType: 'application/json',
  description: 'Current Agent switch and category permissions.'
}

export function createAgentMcpConfiguration(
  categories?: Partial<AgentToolCategories>,
  enabled = true,
  available = true
) {
  const toolCategories = normalizeAgentToolCategories(categories)
  const tools = [
    ...(available && enabled && toolCategories.collaboration
      ? agentCollaborationToolDefinitions.map(
          ({ name, description, inputSchema, annotations }) => ({
            name,
            description,
            inputSchema,
            annotations
          })
        )
      : []),
    ...(available && enabled && toolCategories.canvas ? canvasMcpDefinitions : []),
    ...(available && enabled && toolCategories.todo ? todoMcpDefinitions : [])
  ]
  const catalog = {
    tools,
    _meta: {
      'cleancode.dev/access': {
        enabled,
        categories: toolCategories,
        ...(!available ? { available: false } : {})
      }
    }
  }
  return {
    available,
    enabled,
    toolCategories,
    catalog,
    instructions: cleancodeMcpInstructions,
    developerInstructions: agentMcpLaunchInstructions
  }
}

export type AgentMcpConfiguration = ReturnType<typeof createAgentMcpConfiguration>

export function readAgentMcpAccessResource(configuration: AgentMcpConfiguration) {
  return {
    contents: [
      {
        uri: agentMcpAccessResource.uri,
        mimeType: agentMcpAccessResource.mimeType,
        text: JSON.stringify(configuration.catalog._meta['cleancode.dev/access'])
      }
    ]
  }
}

export function agentMcpDenial(configuration: AgentMcpConfiguration, category: AgentToolCategory) {
  if (!configuration.enabled)
    return createAgentError(
      'AGENT_TOOL_UNAVAILABLE',
      'CleanCode MCP is disabled for this Agent by the user.',
      { reason: 'agent_disabled' }
    )
  if (!configuration.toolCategories[category])
    return createAgentError(
      'AGENT_TOOL_UNAVAILABLE',
      `The ${category} tool category is disabled in CleanCode settings.`,
      { reason: 'category_disabled', category }
    )
  if (!configuration.available)
    return createAgentError(
      'AGENT_TOOL_UNAVAILABLE',
      'CleanCode MCP is waiting for endpoint recovery.',
      { reason: 'endpoint_unavailable' }
    )
  return undefined
}
