import {
  specTypeSchemas,
  createMcpHandler,
  ProtocolError,
  Server,
  type StandardSchemaV1Sync
} from '@modelcontextprotocol/server'
import { toNodeHandler } from '@modelcontextprotocol/node'
import {
  agentMcpAccessResource,
  readAgentMcpAccessResource
} from '../../application/dto/AgentMcpConfiguration'
import type { CleancodeAgentJsonRpcToolBridge } from '../rpc/CleancodeAgentJsonRpcToolBridge'

export function createCleancodeModernMcpHandler(bridge: CleancodeAgentJsonRpcToolBridge) {
  const handler = createMcpHandler(
    () => {
      const server = new Server(
        { name: 'cleancode-agent-tools', version: '1.0.0' },
        {
          capabilities: { resources: {}, tools: { listChanged: true } },
          instructions: bridge.configuration.instructions
        }
      )
      server.setRequestHandler('resources/list', () => ({ resources: [agentMcpAccessResource] }))
      server.setRequestHandler('resources/templates/list', () => ({ resourceTemplates: [] }))
      server.setRequestHandler('resources/read', (request) => {
        if (request.params.uri !== agentMcpAccessResource.uri)
          throw new ProtocolError(-32002, 'Resource not found.')
        return {
          ...readAgentMcpAccessResource(bridge.configuration),
          ttlMs: 0,
          cacheScope: 'private'
        }
      })
      server.setRequestHandler('tools/list', () => {
        bridge.markInitialized()
        return validated(specTypeSchemas.ListToolsResult, {
          ...bridge.configuration.catalog,
          ttlMs: 0,
          cacheScope: 'private'
        })
      })
      server.setRequestHandler('tools/call', async (request, ctx) => {
        bridge.markInitialized()
        const result = await bridge.handle(
          { jsonrpc: '2.0', method: 'tools/call', params: request.params, id: ctx.mcpReq.id },
          ctx.mcpReq.signal
        )
        if (!result || 'error' in result)
          throw new ProtocolError(
            result?.error.code ?? -32603,
            result?.error.message ?? 'Tool call failed.'
          )
        return validated(specTypeSchemas.CallToolResult, {
          resultType: 'complete',
          ...(typeof result.result === 'object' && result.result !== null ? result.result : {})
        })
      })
      return server
    },
    { legacy: 'reject' }
  )
  return {
    serve: toNodeHandler({
      async fetch(request, options) {
        const response = await handler.fetch(request, options)
        if (
          response.ok &&
          request.headers.get('Mcp-Method') === 'server/discover' &&
          response.headers.get('content-type')?.includes('application/json')
        ) {
          const message: unknown = await response.clone().json()
          if (typeof message === 'object' && message !== null && 'result' in message)
            bridge.markInitialized()
        }
        return response
      }
    }),
    changed: () => handler.notify.toolsChanged(),
    close: handler.close
  }
}

function validated<T>(schema: StandardSchemaV1Sync<unknown, T>, value: unknown): T {
  const result = schema['~standard'].validate(value)
  if (result.issues) throw new ProtocolError(-32603, 'Invalid CleanCode MCP response.')
  return result.value
}
