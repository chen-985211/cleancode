import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { CleancodeMcpHttpServer } from '../../../../src/contexts/agent/infrastructure/mcp/CleancodeMcpHttpServer'
import { createAgentMcpConfiguration } from '../../../../src/contexts/agent/application/dto/AgentMcpConfiguration'

describe('live Agent MCP catalog', () => {
  it('discovers, subscribes and revokes cached calls on the same authenticated connection', async () => {
    const server = new CleancodeMcpHttpServer()
    const executeTool = vi.fn()
    const onInitialized = vi.fn()
    const registration = await server.registerSession({
      executeTool,
      onInitialized,
      projectDirectory: '/project',
      sessionId: 'one',
      workspaceId: 'main',
      configuration: createAgentMcpConfiguration(undefined, false)
    })
    const updates: string[][] = []
    const client = new Client(
      { name: 'test-client', version: '1' },
      {
        versionNegotiation: { mode: { pin: '2026-07-28' } },
        listChanged: {
          tools: {
            debounceMs: 0,
            onChanged(error, tools) {
              if (!error && tools) updates.push(tools.map((tool) => tool.name))
            }
          }
        }
      }
    )
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(registration.url), {
          requestInit: { headers: { Authorization: `Bearer ${registration.bearerToken}` } }
        })
      )
      expect(client.getProtocolEra()).toBe('modern')
      expect(onInitialized).toHaveBeenCalled()
      expect((await client.listTools()).tools).toEqual([])
      const subscription = await client.listen({ toolsListChanged: true })
      expect(subscription.honoredFilter.toolsListChanged).toBe(true)
      registration.updateConfiguration(
        createAgentMcpConfiguration({ canvas: true, collaboration: false, todo: false })
      )
      await vi.waitFor(() => expect(updates.at(-1)).toContain('canvas_inspect'))
      const catalog = (await client.listTools()).tools
      expect(catalog).toHaveLength(6)
      expect(client.getInstructions()).toBe(createAgentMcpConfiguration().instructions)
      expect(client.getInstructions()).toContain('cleancode://mcp/access')
      expect(JSON.stringify(catalog).length).toBeLessThan(5_000)
      const types = await client.callTool({
        name: 'canvas_inspect',
        arguments: { action: 'types' }
      })
      expect(types.structuredContent).toMatchObject({
        types: expect.arrayContaining([expect.objectContaining({ type: 'terminal' })])
      })
      registration.updateConfiguration(
        createAgentMcpConfiguration({ canvas: false, collaboration: true, todo: false })
      )
      await vi.waitFor(() => expect(updates.at(-1)).toContain('send_agent_message'))
      const denied = await client.callTool({
        name: 'canvas_remove',
        arguments: { action: 'delete_block', input: { blockId: 'a' } }
      })
      expect(denied).toMatchObject({
        isError: true,
        structuredContent: {
          error: { details: { reason: 'category_disabled', category: 'canvas' } }
        }
      })
      expect(executeTool).not.toHaveBeenCalled()
      registration.updateConfiguration(createAgentMcpConfiguration(undefined, false))
      const closed = await client.listTools()
      expect(closed).toMatchObject({
        tools: [],
        _meta: { 'cleancode.dev/access': { enabled: false } }
      })
      const { resources } = await client.listResources()
      expect(resources).toHaveLength(1)
      expect(resources[0]?.uri).toBe('cleancode://mcp/access')
      const readAccess = async () => {
        const { contents } = await client.readResource({ uri: resources[0]!.uri })
        const content = contents[0]
        if (!content || !('text' in content)) throw new Error('Expected text access metadata.')
        return JSON.parse(content.text)
      }
      expect(await readAccess()).toEqual({
        enabled: false,
        categories: { canvas: true, collaboration: true, todo: true }
      })
      registration.updateConfiguration(
        createAgentMcpConfiguration({ canvas: false, collaboration: false, todo: false })
      )
      expect((await client.listTools()).tools).toEqual([])
      expect(await readAccess()).toEqual({
        enabled: true,
        categories: { canvas: false, collaboration: false, todo: false }
      })
      registration.updateConfiguration(createAgentMcpConfiguration(undefined, false))
      for (const name of ['delete_block', 'canvas_inspect', 'send_agent_message']) {
        expect(await client.callTool({ name, arguments: {} })).toMatchObject({
          isError: true,
          structuredContent: { error: { details: { reason: 'agent_disabled' } } }
        })
      }
      expect(executeTool).not.toHaveBeenCalled()
      await subscription.close()
    } finally {
      await client.close()
      registration.dispose()
      server.dispose()
    }
  })
})
