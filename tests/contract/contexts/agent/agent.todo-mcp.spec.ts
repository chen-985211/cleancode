import { findAgentToolJsonSchemaIssue } from '../../../../src/contexts/agent/application/dto/AgentToolJsonSchema'
import { CleancodeAgentJsonRpcToolBridge } from '../../../../src/contexts/agent/infrastructure/rpc/CleancodeAgentJsonRpcToolBridge'
import { createAgentMcpConfiguration } from '../../../../src/contexts/agent/application/dto/AgentMcpConfiguration'

it('advertises exactly list, detail and complete describe requests', () => {
  const schema = createAgentMcpConfiguration().catalog.tools.find(
    (tool) => tool.name === 'todo_inspect'
  )!.inputSchema
  const id = 'aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa'
  for (const input of [
    {},
    { status: 'active', limit: 2 },
    { id },
    { id, includeBranchName: true },
    { action: 'describe', operation: 'merge' }
  ])
    expect(findAgentToolJsonSchemaIssue(schema, input)).toBeNull()
  for (const input of [
    { id, status: 'todo' },
    { id, offset: 1 },
    { includeBranchName: true },
    { operation: 'merge' },
    { action: 'describe' },
    { action: 'describe', operation: 'merge', id }
  ])
    expect(findAgentToolJsonSchemaIssue(schema, input)).not.toBeNull()
})
it('discovers two TODO tools, loads exact action schemas on demand and revokes cached calls', async () => {
  const executeMcpTool = vi.fn().mockResolvedValue({
    status: 'completed',
    graphChanged: false,
    toolCallId: 'call',
    output: { type: 'todos', items: [] }
  })
  const categories = { canvas: false, collaboration: false, todo: true }
  const bridge = new CleancodeAgentJsonRpcToolBridge({
    sessionId: 's',
    workspaceId: 'w',
    projectDirectory: '/p',
    configuration: createAgentMcpConfiguration(categories),
    executeMcpTool
  })
  const request = (method: string, params?: unknown) =>
    bridge.handle({ id: 1, jsonrpc: '2.0', method, params })
  const call = (name: string, args: object) => request('tools/call', { name, arguments: args })
  expect(await request('tools/list')).toMatchObject({
    result: {
      tools: [
        { name: 'todo_inspect' },
        {
          name: 'todo_edit',
          description: expect.stringContaining(
            '假设执行 Agent 只能看到这张卡。每条任务写清要改什么、完成后应看到什么结果。只在理解这项任务需要时，补充条件、约束或参考资料。'
          )
        }
      ]
    }
  })
  expect(await call('todo_inspect', { action: 'describe', operation: 'merge' })).toMatchObject({
    result: { structuredContent: { inputSchema: { properties: { items: expect.anything() } } } }
  })
  expect(executeMcpTool).not.toHaveBeenCalled()
  const fields = { text: 'A', branchName: 'feat/a' }
  await call('todo_edit', { action: 'create', input: { items: [fields] } })
  expect(executeMcpTool).toHaveBeenCalledWith(
    expect.objectContaining({ toolName: 'todo_create', input: { items: [fields] } })
  )
  bridge.configuration = createAgentMcpConfiguration({ ...categories, todo: false })
  for (const name of ['todo_inspect', 'todo_edit', 'todo_merge'])
    expect(await call(name, {})).toMatchObject({
      result: {
        isError: true,
        structuredContent: { error: { details: { reason: 'category_disabled', category: 'todo' } } }
      }
    })
  bridge.configuration = createAgentMcpConfiguration(categories, false)
  expect(await call('todo_edit', {})).toMatchObject({
    result: { structuredContent: { error: { details: { reason: 'agent_disabled' } } } }
  })
  expect(executeMcpTool).toHaveBeenCalledTimes(1)
})
