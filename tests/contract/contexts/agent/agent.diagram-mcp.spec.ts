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

it('describes how to choose a view and accepts the same eleven kinds on create and update', async () => {
  const { describeCanvasAction } =
    await import('../../../../src/contexts/agent/application/dto/AgentCanvasMcpCatalog')
  const { diagramKinds } =
    await import('../../../../src/contexts/canvas-diagram/application/CanvasDiagrams')
  const catalog = describeCanvasAction({ action: 'create_diagram' })!
  const id = 'diagram-12345678-1234-1234-1234-123456789abc'
  expect(diagramKinds).toHaveLength(11)
  for (const kind of diagramKinds) {
    expect(catalog).toMatchObject({ description: expect.stringContaining(kind) })
    for (const [tool, args] of [
      ['create_diagram', { ...input, kind }],
      ['update_diagram', { id, revision: 1, kind }]
    ] as const)
      expect(parseAgentToolInput(tool, args)).toEqual(args)
  }
  expect(createAgentMcpConfiguration().instructions).toMatch(/choose.*kind/i)
  const nodes = [
    { id: 'a', label: 'A', fields: [{ name: 'id', type: 'UUID', key: 'PK' }] },
    { id: 'b', label: 'B', fields: [{ name: 'owner', key: 'FK' }] }
  ]
  const er = {
    title: 'DB',
    nodes,
    question: 'Who owns this data?',
    edges: [{ from: 'a', to: 'b', fromCardinality: '1', toCardinality: '0..*' }]
  }
  expect(parseAgentToolInput('create_diagram', er)).toEqual(er)
  expect(agentToolAuditInput('create_diagram', er)).toEqual({ nodeCount: 2 })
  expect(() =>
    parseAgentToolInput('update_diagram', { id, revision: 1, question: 'rewrite' })
  ).toThrow()
  expect(() =>
    parseAgentToolInput('create_diagram', {
      ...er,
      edges: [{ ...er.edges[0], relation: 'custom' }]
    })
  ).toThrow()
})
it('exposes technical labels and a main route to diagram authors', () => {
  const content = {
    title: 'App',
    nodes: [
      { id: 'ui', label: 'UI', subtitle: 'Web', tag: 'v3' },
      { id: 'app', label: 'Server' }
    ],
    edges: [{ from: 'ui', to: 'app', variant: 'primary' }]
  }
  expect(parseAgentToolInput('create_diagram', content)).toEqual(content)
})
it('allows measured span metadata on time diagrams', () => {
  const create = {
    ...input,
    kind: 'waterfall',
    nodes: [{ ...input.nodes[0], timing: { startMs: 10, durationMs: 20, basis: 'measured' } }]
  }
  expect(parseAgentToolInput('create_diagram', create)).toEqual(create)
})
