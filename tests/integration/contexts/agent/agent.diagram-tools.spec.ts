import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { agent, memoryRepository, unavailableGraphTools } from '../../../fixtures/agentMcpSession'
import {
  ExecuteAgentToolUseCase,
  type ExecuteAgentToolCommand
} from '../../../../src/contexts/agent/application/use-cases/ExecuteAgentToolUseCase'
import { CanvasDiagrams } from '../../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import { FileDiagramRepository } from '../../../../src/contexts/canvas-diagram/infrastructure/FileDiagramRepository'
import { agentToolDefinitions } from '../../../../src/contexts/agent/application/dto/AgentToolProtocol'
import { findAgentToolJsonSchemaIssue } from '../../../../src/contexts/agent/application/dto/AgentToolJsonSchema'
it('publishes only committed diagram changes from the authenticated workspace and preserves the drawing Agent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-diagrams-'))
  onTestFinished(() => rm(dir, { force: true, recursive: true }))
  const graph = unavailableGraphTools()
  graph.inspectGraph = vi.fn().mockResolvedValue({ blocks: [], terminalGroups: [] })
  const changed = vi.fn(),
    append = vi.fn()
  const diagrams = new CanvasDiagrams(new FileDiagramRepository(dir), changed)
  const author = agent('author', 'codex')
  author.updateLayout({ position: { x: 1000, y: 200 }, size: { width: 720, height: 460 } })
  const tools = new ExecuteAgentToolUseCase(
    graph,
    { append },
    memoryRepository([agent('reader', 'codex'), author]),
    undefined,
    undefined,
    diagrams
  )
  const scope = { projectId: 'p', workspaceId: 'w' }
  const call = async (
    toolName: ExecuteAgentToolCommand['toolName'],
    input: unknown,
    agentId = 'reader',
    workspaceId = 'w'
  ) => {
    const result = await tools.execute({
      ...scope,
      workspaceId,
      agentId,
      projectDirectory: dir,
      toolName,
      input,
      sessionId: 's',
      toolCallId: crypto.randomUUID()
    })
    const schema = agentToolDefinitions.find((t) => t.name === toolName)!.outputSchema
    expect(findAgentToolJsonSchemaIssue(schema, result)).toBeNull()
    return result
  }
  const source = { path: 'src/start.ts', line: 11, endLine: 61, focus: { line: 52, endLine: 61 } }
  const created = await call(
    'create_diagram',
    { title: 'Site', nodes: [{ id: 'web', label: 'Private text', source }] },
    'author'
  )
  expect(created).toMatchObject({
    status: 'completed',
    graphChanged: false,
    output: { diagram: { agentId: 'author' }, layoutIssues: [] }
  })
  const [first] = (await diagrams.restore(scope)).diagrams
  const { id, revision } = first!
  expect(first!.nodes[0]?.source).toEqual(source)
  expect(first!.position.x).toBeGreaterThan(1720)
  expect(first!.position.y).toBe(200)
  expect(await call('inspect_diagram', {})).toMatchObject({
    output: { items: [{ title: 'Site', id, revision }] }
  })
  expect(
    await call('update_diagram', {
      id,
      revision,
      nodes: [{ id: 'db', label: 'Store', parentId: 'web', status: 'proposed' }]
    })
  ).toMatchObject({ output: { diagram: { id, revision: revision + 1, agentId: 'author' } } })
  expect(await call('inspect_diagram', { id })).toMatchObject({
    output: { diagram: { nodes: [{ id: 'web', source }, { id: 'db' }] } }
  })
  expect(await call('inspect_diagram', { id }, 'reader', 'other')).toMatchObject({
    status: 'failed'
  })
  expect(await call('update_diagram', { id, revision, title: 'obsolete' })).toMatchObject({
    status: 'failed',
    error: { code: 'CANVAS_DIAGRAM_CHANGED' }
  })
  expect(changed.mock.calls).toEqual([[{ ...scope, createdId: id }], [scope]])
  expect(JSON.stringify(append.mock.calls)).not.toContain('Private text')
})

it('chooses a view from a question without saving it and always respects a specified kind', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-diagram-choice-'))
  onTestFinished(() => rm(dir, { force: true, recursive: true }))
  const graph = unavailableGraphTools()
  graph.inspectGraph = vi.fn().mockResolvedValue({ blocks: [], terminalGroups: [] })
  const append = vi.fn()
  const diagrams = new CanvasDiagrams(new FileDiagramRepository(dir), vi.fn())
  const tools = new ExecuteAgentToolUseCase(
    graph,
    { append },
    memoryRepository([agent('a', 'codex')]),
    undefined,
    undefined,
    diagrams
  )
  const scope = { projectId: 'p', workspaceId: 'w' }
  const questions = [
    ['系统由哪些模块组成？', 'architecture'],
    ['校验不通过时走哪个分支？', 'flow'],
    ['点击运行后谁先调用谁？', 'sequence'],
    ['Map the main topics and subtopics', 'mind-map'],
    ['How does the session transition between states?', 'state'],
    ['用户表和订单表如何关联？', 'er'],
    ['Show inheritance and methods for these classes', 'class'],
    ['产品、研发和测试分别负责什么，如何交接？', 'swimlane'],
    ['Which packages depend on each other?', 'dependency'],
    ['按时间梳理这次故障从发生到恢复的过程', 'timeline'],
    ['How long did each request take, and which ones overlapped?', 'waterfall'],
    ['画一张流程图解释状态机', 'flow'],
    ['Show me the modules', 'architecture', 'architecture'],
    ['调用时序是什么？', 'flow', 'flow']
  ] as const
  for (const [question, expected, kind] of questions) {
    const result = await tools.execute({
      ...scope,
      agentId: 'a',
      projectDirectory: dir,
      toolName: 'create_diagram',
      sessionId: 's',
      toolCallId: crypto.randomUUID(),
      input: {
        title: 'Sample',
        question,
        ...(kind ? { kind } : {}),
        nodes: [{ id: 'a', label: 'A' }]
      }
    })
    expect(result, question).toMatchObject({
      status: 'completed',
      output: { diagram: { kind: expected } }
    })
  }
  const restored = await new CanvasDiagrams(new FileDiagramRepository(dir), vi.fn()).restore(scope)
  expect(restored.diagrams).toHaveLength(questions.length)
  for (const [question] of questions)
    expect(JSON.stringify([restored, append.mock.calls])).not.toContain(question)
})
