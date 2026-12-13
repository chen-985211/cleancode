import { CleancodeAgentJsonRpcToolBridge } from '../../../../src/contexts/agent/infrastructure/rpc/CleancodeAgentJsonRpcToolBridge'
import { createAgentMcpConfiguration } from '../../../../src/contexts/agent/application/dto/AgentMcpConfiguration'
import { parseAgentToolInput } from '../../../../src/contexts/agent/application/dto/AgentToolInputValidation'
import { agentToolAuditInput } from '../../../../src/contexts/agent/application/dto/AgentToolAuditInput'

const input = { title: 'Private notes', nodes: [{ id: 'web', label: 'Browser' }], edges: [] }

it('discovers diagrams and routes reads and writes through the authorized canvas family', async () => {
  const executeMcpTool = vi.fn().mockResolvedValue({
    status: 'completed',
    graphChanged: false,
    output: { type: 'diagram', diagram: { id: 'diagram-1', ...input } }
  })
  const bridge = new CleancodeAgentJsonRpcToolBridge({
    sessionId: 's',
    workspaceId: 'w',
    projectDirectory: '/p',
    executeMcpTool
  })
  const call = (name: string, action: string, args: object = {}) =>
    bridge.handle({
      id: 1,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: { name, arguments: { action, input: args } }
    })
  expect(await call('canvas_inspect', 'types')).toMatchObject({
    result: {
      structuredContent: {
        types: expect.arrayContaining([expect.objectContaining({ type: 'diagram' })])
      }
    }
  })
  for (const [name, action] of [
    ['canvas_create', 'create_diagram'],
    ['canvas_update', 'update_diagram'],
    ['canvas_inspect', 'inspect_diagram']
  ] as const) {
    expect(await call('canvas_inspect', 'describe', { action })).toMatchObject({
      result: {
        structuredContent: {
          tool: name,
          action,
          inputSchema: { type: 'object' },
          requiresApproval: false
        }
      }
    })
  }
  await call('canvas_create', 'create_diagram', input)
  expect(executeMcpTool).toHaveBeenCalledWith(
    expect.objectContaining({ toolName: 'create_diagram', input })
  )
  await call('canvas_inspect', 'node', { type: 'diagram', id: 'diagram-1' })
  expect(executeMcpTool).toHaveBeenLastCalledWith(
    expect.objectContaining({ toolName: 'inspect_diagram', input: { id: 'diagram-1' } })
  )
  expect(
    createAgentMcpConfiguration({ canvas: false, collaboration: false, todo: false }).catalog.tools
  ).toEqual([])
})

it('rejects forged workspace ownership and keeps graphic text out of audits', () => {
  expect(parseAgentToolInput('create_diagram', input)).toEqual(input)
  expect(() => parseAgentToolInput('create_diagram', { ...input, workspaceId: 'other' })).toThrow()
  expect(() => parseAgentToolInput('update_diagram', { id: 'd', ...input })).toThrow()
  expect(JSON.stringify(agentToolAuditInput('create_diagram', input))).not.toContain(
    'Private notes'
  )
})
