import {
  canvasMcpNames,
  canvasOperations
} from '../../../../src/contexts/agent/application/dto/AgentMcpToolCatalog'
import type { AgentToolName } from '../../../../src/contexts/agent/domain/value-objects/AgentToolName'
import { agentToolCategoryByName } from '../../../../src/contexts/agent/domain/value-objects/AgentToolCategories'
import { agentToolDefinitions } from '../../../../src/contexts/agent/application/dto/AgentToolProtocol'
import { createAgentMcpConfiguration } from '../../../../src/contexts/agent/application/dto/AgentMcpConfiguration'
import { CleancodeAgentJsonRpcToolBridge } from '../../../../src/contexts/agent/infrastructure/rpc/CleancodeAgentJsonRpcToolBridge'

const collaborationNames = [
  'list_agents',
  'list_agent_providers',
  'create_agent',
  'send_agent_message',
  'wait_agent_message'
]

describe('CleanCode MCP category configuration', () => {
  it('routes every existing canvas action through exactly one public tool and preserves the original action and approval target', async () => {
    const executeMcpTool = vi.fn().mockRejectedValue(new Error('reached dispatcher'))
    const bridge = new CleancodeAgentJsonRpcToolBridge({
      executeMcpTool,
      projectDirectory: '/project',
      workspaceId: 'workspace',
      sessionId: 'session'
    })
    const routed = canvasMcpNames.flatMap((name) => [...canvasOperations(name)])
    expect([...routed].sort()).toEqual(
      agentToolDefinitions
        .filter((tool) => agentToolCategoryByName[tool.name] === 'canvas')
        .map((tool) => tool.name)
        .sort()
    )
    for (const name of canvasMcpNames) {
      for (const action of canvasOperations(name)) {
        const input = { target: 'test' }
        await bridge.handle({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: { action, input } }
        })
        expect(executeMcpTool).toHaveBeenLastCalledWith(
          expect.objectContaining({ toolName: action, input })
        )
      }
    }
    await expect(
      bridge.handle({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'canvas_inspect', arguments: { action: 'delete_block' } }
      })
    ).resolves.toMatchObject({ error: { code: -32602 } })
    expect(executeMcpTool).toHaveBeenCalledTimes(routed.length)
  })

  it('projects one node with its live state, incident relations and applicable actions', async () => {
    const graph = {
      blocks: [
        { id: 't', type: 'terminal', runtime: { status: 'running', exitCode: null } },
        { id: 'unrelated', name: 'private details' }
      ],
      terminalGroups: [{ id: 'g', type: 'terminal-group', memberBlockIds: ['t'] }],
      connections: [{ id: 'edge', sourceBlockId: 't', targetBlockId: 'other' }]
    }
    const executeMcpTool = vi
      .fn()
      .mockResolvedValue({ status: 'completed', graph, output: { type: 'block_graph' } })
    const bridge = new CleancodeAgentJsonRpcToolBridge({
      executeMcpTool,
      projectDirectory: '/project',
      workspaceId: 'workspace',
      sessionId: 's'
    })
    const read = (type: string, id: string) =>
      bridge.handle({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'canvas_inspect', arguments: { action: 'node', input: { type, id } } }
      })
    const node = await read('terminal', 't')
    const overview = await bridge.handle({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'canvas_inspect', arguments: { action: 'inspect_graph' } }
    })
    expect(overview).toMatchObject({
      result: { content: [{ text: expect.stringContaining('"sourceBlockId":"t"') }] }
    })
    expect(node).toMatchObject({
      result: {
        structuredContent: {
          node: { id: 't', runtime: { status: 'running' } },
          actions: expect.arrayContaining(['disconnect_terminal_blocks']),
          relations: expect.arrayContaining([
            { id: 'edge', sourceId: 't', targetId: 'other', type: 'terminal-dependency' },
            { sourceId: 'g', targetId: 't', type: 'group-membership' }
          ])
        }
      }
    })
    expect(JSON.stringify(node)).not.toContain('private details')
    expect(await read('terminal-group', 'g')).toMatchObject({
      result: {
        structuredContent: {
          node: { id: 'g' },
          actions: expect.arrayContaining(['update_terminal_group'])
        }
      }
    })
  })

  it.each([
    { canvas: true, collaboration: true },
    { canvas: false, collaboration: true },
    { canvas: true, collaboration: false },
    { canvas: false, collaboration: false },
    { canvas: true, collaboration: true, todo: false },
    { canvas: false, collaboration: true, todo: false },
    { canvas: true, collaboration: false, todo: false },
    { canvas: false, collaboration: false, todo: false }
  ])(
    'uses the same category snapshot for discovery, instructions and invocation: %j',
    async (toolCategories) => {
      const configuration = createAgentMcpConfiguration(toolCategories)
      const executeMcpTool = vi.fn()
      const bridge = new CleancodeAgentJsonRpcToolBridge({
        executeMcpTool,
        projectDirectory: '/project',
        sessionId: 'session',
        workspaceId: 'workspace',
        configuration
      })
      const enabled = { ...toolCategories, todo: toolCategories.todo ?? true }
      const expected = agentToolDefinitions.filter(
        (tool) => enabled[agentToolCategoryByName[tool.name]]
      )
      const publicNames = [
        ...(enabled.collaboration ? collaborationNames : []),
        ...(enabled.canvas ? canvasMcpNames : []),
        ...(enabled.todo ? ['todo_inspect', 'todo_edit'] : [])
      ]
      expect(await bridge.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).toMatchObject({
        result: { tools: publicNames.map((name) => expect.objectContaining({ name })) }
      })
      const call = (name: AgentToolName) =>
        bridge.handle({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params:
            agentToolCategoryByName[name] === 'todo' && name !== 'todo_inspect'
              ? { name: 'todo_edit', arguments: { action: name.slice('todo_'.length), input: {} } }
              : { name }
        })
      const initialized = await bridge.handle({ jsonrpc: '2.0', id: 2, method: 'initialize' })
      expect(initialized).toMatchObject({ result: { instructions: configuration.instructions } })
      expect(configuration.instructions).toBe(createAgentMcpConfiguration().instructions)
      expect(configuration.instructions).toContain('cleancode://mcp/access')
      for (const tool of agentToolDefinitions.filter((tool) => !expected.includes(tool))) {
        expect(await call(tool.name)).toMatchObject({
          result: {
            isError: true,
            structuredContent: { error: { details: { reason: 'category_disabled' } } }
          }
        })
      }
      expect(executeMcpTool).not.toHaveBeenCalled()
      executeMcpTool.mockRejectedValue(new Error('execution boundary reached'))
      for (const tool of expected) await call(tool.name)
      expect(executeMcpTool.mock.calls.map(([command]) => command.toolName)).toEqual(
        expected.map((tool) => tool.name)
      )
    }
  )
})
