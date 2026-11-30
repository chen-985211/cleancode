import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import {
  agent,
  attach,
  memoryRepository,
  unavailableGraphTools
} from '../../../fixtures/agentMcpSession'
import {
  RecordingAgentProviderRegistry,
  RecordingAgentTerminalRuntime
} from '../../../fixtures/agentTerminalRuntime'
import { AgentSessionService } from '../../../../src/contexts/agent/application/use-cases/AgentSessionService'
import { ExecuteAgentToolUseCase } from '../../../../src/contexts/agent/application/use-cases/ExecuteAgentToolUseCase'
import { CleancodeMcpHttpServer } from '../../../../src/contexts/agent/infrastructure/mcp/CleancodeMcpHttpServer'
import { FileTodoRepository } from '../../../../src/contexts/todo/infrastructure/FileTodoRepository'
import { ProjectTodos } from '../../../../src/contexts/todo/application/ProjectTodos'
import { TodoTools } from '../../../../src/contexts/todo/application/TodoTools'

type Scope = { projectId: string; workspaceId: string }
async function startTodoMcp(agents: Record<string, Scope>) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-todo-'))
  const data = new FileTodoRepository(dir)
  const desktop = new ProjectTodos(data)
  const provider = new RecordingAgentProviderRegistry()
  const identities = memoryRepository(
    Object.entries(agents).map(([id, scope]) => agent(id, 'codex', scope))
  )
  const append = vi.fn()
  const useCase = new ExecuteAgentToolUseCase(
    unavailableGraphTools(),
    { append },
    identities,
    undefined,
    new TodoTools(data)
  )
  const server = new CleancodeMcpHttpServer()
  const service = new AgentSessionService(
    new RecordingAgentTerminalRuntime(),
    server,
    useCase,
    identities,
    provider,
    'codex'
  )
  const clients: Client[] = []
  onTestFinished(async () => {
    await Promise.all(clients.map((client) => client.close()))
    await service.disposeAll()
    server.dispose()
    await rm(dir, { recursive: true, force: true })
  })
  async function connect(id: string) {
    const scope = agents[id]!
    const projectDirectory = join(dir, scope.projectId)
    const workspaceDirectory =
      scope.workspaceId === 'main' ? projectDirectory : join(projectDirectory, scope.workspaceId)
    await mkdir(workspaceDirectory, { recursive: true })
    await service.attach({ ...attach(id, 'codex', scope), projectDirectory, workspaceDirectory })
    const endpoint = provider.launchCommands.at(-1)!.cleancodeMcp!
    const client = new Client(
      { name: 'todo-test', version: '1' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } }
    )
    clients.push(client)
    await client.connect(
      new StreamableHTTPClientTransport(new URL(endpoint.serverUrl), {
        requestInit: { headers: { Authorization: 'Bearer ' + endpoint.bearerToken } }
      })
    )
    return client
  }
  return { desktop, service, connect, provider, append }
}

it('approves the selected TODO revisions and enforces live permissions on one authenticated launch', async () => {
  const { desktop, service, connect, provider, append } = await startTodoMcp({
    writer: { projectId: 'p', workspaceId: 'w' }
  })
  const client = await connect('writer')
  const allowed = { canvas: false, collaboration: false, todo: true }
  const write = (action: string, input: object) =>
    client.callTool({ name: 'todo_edit', arguments: { action, input } })
  async function pending() {
    await vi.waitFor(() => expect(service.listPendingApprovals()).toHaveLength(1))
    return service.listPendingApprovals()[0]!
  }
  await service.updateMcpCategories(allowed)
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['todo_inspect', 'todo_edit'])
  expect(
    await write('create', { items: [{ text: 'A', note: 'Private requirement' }, { text: 'B' }] })
  ).toMatchObject({ isError: false })
  const [a, b] = await desktop.list('p')
  const refs = [a, b].map((row) => ({ id: row!.id, revision: row!.revision! }))
  const revoked = write('merge', { items: refs })
  const target = await pending()
  expect(target.target).toMatchObject({
    kind: 'todo_merge',
    rows: [
      { id: a!.id, text: 'A' },
      { id: b!.id, text: 'B' }
    ]
  })
  expect(await desktop.list('p')).toHaveLength(2)
  await service.updateMcpCategories({ ...allowed, todo: false })
  expect(await revoked).toMatchObject({ isError: true })
  expect(await service.approveTool({ approvalId: target.approvalId })).toEqual({
    status: 'not_found'
  })
  expect(await write('update', { items: [{ ...refs[0], note: 'blocked' }] })).toMatchObject({
    structuredContent: { error: { details: { reason: 'category_disabled', category: 'todo' } } }
  })
  await service.updateMcpCategories(allowed)
  const stale = write('merge', { items: refs })
  const staleApproval = await pending()
  await desktop.save('p', { ...b!, note: 'human edit' })
  expect(await service.approveTool({ approvalId: staleApproval.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'TODO_CHANGED' }
  })
  expect(await stale).toMatchObject({ isError: true })
  const current = await desktop.list('p')
  const oldRefs = current.map((row) => ({ id: row.id, revision: row.revision! }))
  const replaced = write('merge', { items: oldRefs })
  const oldApproval = await pending()
  await desktop.save('p', { ...a!, text: '', note: '' })
  expect(
    await write('create', { items: [{ id: a!.id.toUpperCase(), text: 'Replacement' }] })
  ).toMatchObject({ isError: false })
  expect(await service.approveTool({ approvalId: oldApproval.approvalId })).toMatchObject({
    status: 'failed',
    error: { code: 'TODO_CHANGED' }
  })
  expect(await replaced).toMatchObject({
    isError: true,
    structuredContent: { error: { code: 'TODO_CHANGED' } }
  })
  const survivors = await desktop.list('p')
  const latest = oldRefs.map(({ id }) => ({
    id,
    revision: survivors.find((row) => row.id === id)!.revision!
  }))
  const merged = write('merge', { items: latest, text: 'A and B' })
  const approval = await pending()
  expect(await service.approveTool({ approvalId: approval.approvalId })).toEqual({
    status: 'completed'
  })
  expect(await merged).toMatchObject({
    structuredContent: { output: { items: [{ id: a!.id, text: 'A and B' }] } }
  })
  expect(await client.callTool({ name: 'todo_inspect', arguments: { id: a!.id } })).toMatchObject({
    structuredContent: {
      output: { items: [{ note: expect.stringContaining('human edit'), mergedFrom: [b!.id] }] }
    }
  })
  expect(await desktop.list('p')).toHaveLength(1)
  expect(provider.launchCommands).toHaveLength(1)
  expect(JSON.stringify(append.mock.calls)).not.toContain('Private requirement')
})

it('binds reads, edits and merge approval to the authenticated project across worktrees', async () => {
  const { connect, service, desktop } = await startTodoMcp({
    main: { projectId: 'p', workspaceId: 'main' },
    feature: { projectId: 'p', workspaceId: 'feature' },
    other: { projectId: 'q', workspaceId: 'main' }
  })
  const main = await connect('main')
  const feature = await connect('feature')
  const other = await connect('other')
  const edit = (client: Client, action: string, input: object) =>
    client.callTool({ name: 'todo_edit', arguments: { action, input } })
  const inspect = (client: Client, args: Record<string, unknown> = {}) =>
    client.callTool({ name: 'todo_inspect', arguments: args })
  const first = crypto.randomUUID(),
    second = crypto.randomUUID(),
    privateId = crypto.randomUUID()
  const refs = [first, second].map((id) => ({ id, revision: 1 }))
  const local = [
    { id: first, text: 'Design' },
    { id: second, text: 'Tests' }
  ]
  const foreign = [
    { id: first, text: 'Other first' },
    { id: second, text: 'Other second' },
    { id: privateId, text: 'Other only' }
  ]
  expect(await edit(main, 'create', { items: local })).toMatchObject({ isError: false })
  expect(await inspect(other)).toMatchObject({
    structuredContent: { output: { total: 0, items: [] } }
  })
  expect(await edit(other, 'create', { items: foreign })).toMatchObject({ isError: false })
  const beforeOther = await desktop.list('q')
  expect(await inspect(feature, { id: first })).toMatchObject({
    structuredContent: { output: { items: [local[0]] } }
  })
  expect(await inspect(feature, { id: privateId })).toMatchObject({
    isError: true,
    structuredContent: { error: { code: 'TODO_NOT_FOUND' } }
  })
  const mixed = [refs[0]!, { id: privateId, revision: 1 }]
  for (const [action, input] of [
    ['update', { items: mixed.map((row) => ({ ...row, text: 'mixed' })) }],
    ['reorder', { status: 'todo', items: mixed }],
    ['merge', { items: mixed }]
  ] as const) {
    expect(await edit(feature, action, input)).toMatchObject({
      isError: true,
      structuredContent: { error: { code: 'TODO_CHANGED' } }
    })
  }
  expect(service.listPendingApprovals()).toEqual([])
  expect(await inspect(feature, { id: first, projectId: 'q' })).toMatchObject({ isError: true })
  expect(
    await edit(feature, 'update', { projectId: 'q', items: [{ ...refs[0], text: 'overridden' }] })
  ).toMatchObject({ isError: true })
  const merge = edit(feature, 'merge', { items: refs, text: 'Design and tests' })
  await vi.waitFor(() => expect(service.listPendingApprovals()).toHaveLength(1))
  const approval = service.listPendingApprovals()[0]!
  expect(approval.target).toMatchObject({ kind: 'todo_merge', rows: local })
  expect(await service.approveTool({ approvalId: approval.approvalId })).toEqual({
    status: 'completed'
  })
  expect(await merge).toMatchObject({ isError: false })
  expect(await inspect(main)).toMatchObject({
    structuredContent: { output: { total: 1, items: [{ id: first, text: 'Design and tests' }] } }
  })
  expect(await desktop.list('q')).toEqual(beforeOther)
})
