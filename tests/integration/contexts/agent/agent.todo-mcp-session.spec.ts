import { mkdtemp, rm } from 'node:fs/promises'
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

it('approves the selected TODO revisions and enforces live permissions on one authenticated launch', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-todo-'))
  const data = new FileTodoRepository(dir)
  const desktop = new ProjectTodos(data)
  const provider = new RecordingAgentProviderRegistry()
  const identities = memoryRepository([agent('writer', 'codex')])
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
  const client = new Client(
    { name: 'todo-test', version: '1' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } }
  )
  const allowed = { canvas: false, collaboration: false, todo: true }
  const write = (action: string, input: object) =>
    client.callTool({ name: 'todo_edit', arguments: { action, input } })
  async function pending() {
    await vi.waitFor(() => expect(service.listPendingApprovals()).toHaveLength(1))
    return service.listPendingApprovals()[0]!
  }
  try {
    await service.attach(attach('writer', 'codex'))
    const endpoint = provider.launchCommands[0]!.cleancodeMcp!
    await client.connect(
      new StreamableHTTPClientTransport(new URL(endpoint.serverUrl), {
        requestInit: { headers: { Authorization: 'Bearer ' + endpoint.bearerToken } }
      })
    )
    await service.updateMcpCategories(allowed)
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual([
      'todo_inspect',
      'todo_edit'
    ])
    expect(
      await write('create', { items: [{ text: 'A', note: 'Private requirement' }, { text: 'B' }] })
    ).toMatchObject({ isError: false })
    const [a, b] = await desktop.list()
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
    expect(await desktop.list()).toHaveLength(2)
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
    await desktop.save({ ...b!, note: 'human edit' })
    expect(await service.approveTool({ approvalId: staleApproval.approvalId })).toMatchObject({
      status: 'failed',
      error: { code: 'TODO_CHANGED' }
    })
    expect(await stale).toMatchObject({ isError: true })
    const latest = (await desktop.list()).map((row) => ({ id: row.id, revision: row.revision! }))
    const merged = write('merge', { items: latest, text: 'A and B' })
    const approval = await pending()
    expect(await service.approveTool({ approvalId: approval.approvalId })).toEqual({
      status: 'completed'
    })
    expect(await merged).toMatchObject({
      structuredContent: { output: { items: [{ id: a!.id, text: 'A and B' }] } }
    })
    expect(await client.callTool({ name: 'todo_inspect', arguments: { id: a!.id } })).toMatchObject(
      {
        structuredContent: {
          output: { items: [{ note: expect.stringContaining('human edit'), mergedFrom: [b!.id] }] }
        }
      }
    )
    expect(await desktop.list()).toHaveLength(1)
    expect(provider.launchCommands).toHaveLength(1)
    expect(JSON.stringify(append.mock.calls)).not.toContain('Private requirement')
  } finally {
    await client.close()
    await service.disposeAll()
    server.dispose()
    await rm(dir, { recursive: true, force: true })
  }
})
