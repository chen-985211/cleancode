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
    const definition = await call('canvas_inspect', 'describe', { action })
    expect(definition).toMatchObject({
      result: {
        structuredContent: {
          tool: name,
          action,
          inputSchema: { type: 'object' },
          requiresApproval: false
        }
      }
    })
    if (action !== 'inspect_diagram') {
      expect(definition).toMatchObject({
        result: { structuredContent: { description: expect.stringContaining('source.focus') } }
      })
    }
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

it('accepts verified implementation lines on create and update without leaking them to audits', () => {
  const source = {
    path: 'src/user.ts',
    symbol: 'render',
    line: 11,
    endLine: 61,
    focus: { line: 52, endLine: 61 }
  }
  const nodes = [{ id: 'web', label: 'Browser', source }]
  const create = { ...input, nodes }
  const update = { id: 'diagram-12345678-1234-1234-1234-123456789abc', revision: 2, nodes }
  expect(parseAgentToolInput('create_diagram', create)).toEqual(create)
  expect(parseAgentToolInput('update_diagram', update)).toEqual(update)
  expect(JSON.stringify(agentToolAuditInput('create_diagram', create))).not.toContain(source.path)
  for (const focus of [{ endLine: 12 }, { line: 0 }, { line: 12, from: 2 }]) {
    expect(() =>
      parseAgentToolInput('create_diagram', {
        ...input,
        nodes: [{ ...nodes[0], source: { ...source, focus } }]
      })
    ).toThrow()
  }
})
it('rejects forged workspace ownership and keeps graphic text out of audits', () => {
  expect(parseAgentToolInput('create_diagram', input)).toEqual(input)
  expect(() => parseAgentToolInput('create_diagram', { ...input, workspaceId: 'other' })).toThrow()
  expect(() => parseAgentToolInput('update_diagram', { id: 'd', ...input })).toThrow()
  expect(JSON.stringify(agentToolAuditInput('create_diagram', input))).not.toContain(
    'Private notes'
  )
})
