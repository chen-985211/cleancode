import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { AgentProviderRegistry } from '../../../../src/contexts/agent/application/services/AgentProviderRegistry'
import { AgentSession } from '../../../../src/contexts/agent/domain/aggregates/AgentSession'
import { CreateWorkspaceAgentUseCase } from '../../../../src/contexts/agent/application/use-cases/CreateWorkspaceAgentUseCase'
import { AgentConversationScope } from '../../../../src/contexts/agent/domain/value-objects/AgentConversationScope'
import { ProviderSessionRef } from '../../../../src/contexts/agent/domain/value-objects/ProviderSessionRef'
import { FileSystemAgentSessionRepository } from '../../../../src/contexts/agent/infrastructure/persistence/FileSystemAgentSessionRepository'
import { ClaudeCodeAgentProviderContribution } from '../../../../src/contexts/agent/infrastructure/providers/claude-code/ClaudeCodeAgentProviderContribution'
import { createBuiltinAgentProviderContributions } from '../../../../src/contexts/agent/infrastructure/providers/catalog/BuiltinAgentProviderCatalog'
import { CodexAgentProviderContribution } from '../../../../src/contexts/agent/infrastructure/providers/codex/CodexAgentProviderContribution'
import { PiAgentProviderContribution } from '../../../../src/contexts/agent/infrastructure/providers/pi/PiAgentProviderContribution'
import { HermesAgentProviderContribution } from '../../../../src/contexts/agent/infrastructure/providers/hermes/HermesAgentProviderContribution'

describe('filesystem Agent session repository', () => {
  let storageDirectory: string
  let repository: FileSystemAgentSessionRepository
  let filePath: string

  beforeEach(async () => {
    storageDirectory = await mkdtemp(join(tmpdir(), 'cleancode-agent-session-'))
    filePath = join(storageDirectory, 'agent-sessions.json')
    repository = new FileSystemAgentSessionRepository(filePath, createProviderRegistry())
  })

  afterEach(async () => {
    await rm(storageDirectory, { recursive: true, force: true })
  })

  const uuid = '0190d8a2-4f13-7e17-a0c1-64c303571909'
  it.each([
    ['codex', 'codex-thread', uuid],
    ['claude-code', 'claude-session', '550e8400-e29b-41d4-a716-446655440000'],
    ['opencode', 'opencode-session', 'ses_0123456789abCDEFGHIJKLMNOP'],
    ['pi', 'pi-session', 'conversation.jsonl'],
    ['hermes', 'hermes-session', '20260908_123456_a1b2c3'],
    ['openclaw', 'openclaw-session', 'cleancode-' + uuid],
    ['copilot', 'copilot-session', uuid],
    ['antigravity', 'antigravity-session', uuid],
    ['grok', 'grok-session', uuid],
    ['amp', 'amp-session', 'T-' + uuid],
    ['omp', 'omp-session', uuid]
  ] as const)(
    'reopens an exact %s binding and clears it without changing the Agent',
    async (providerId, kind, value) => {
      const registry = new AgentProviderRegistry(createBuiltinAgentProviderContributions())
      const store = new FileSystemAgentSessionRepository(filePath, registry)
      const ref = {
        formatVersion: 1,
        kind,
        value: providerId === 'pi' ? join(storageDirectory, value) : value
      }
      const agent = AgentSession.create({
        agentId: 'resumable',
        layout: defaultLayout,
        name: 'My Agent',
        projectId: 'project-1',
        providerId,
        workspaceId: 'workspace-main'
      })
      agent.bindProviderSession(createScope(agent.id), registry.parseSessionRef(providerId, ref))
      await store.save(agent)
      const restored = new AgentProviderRegistry(createBuiltinAgentProviderContributions())
      const reopened = new FileSystemAgentSessionRepository(filePath, restored)
      const saved = await reopened.find(createScope(agent.id))
      expect(saved?.toSnapshot()).toEqual(agent.toSnapshot())
      const binding = saved!.providerSessionRef!.toSnapshot()
      expect(restored.require(providerId).resume!.createResumeArgs(binding)).toContain(ref.value)
      await reopened.delete(createScope(agent.id))
      agent.clearProviderSession()
      expect(
        (await reopened.findAgent('project-1', 'workspace-main', agent.id))?.toSnapshot()
      ).toEqual(agent.toSnapshot())
    }
  )

  it('reopens the title for only its own binding without renaming the canvas Agent or leaking references', async () => {
    const agent = createAgent('same', '我的助手')
    const scope = createScope(agent.id)
    const first = codexThread('0190d8a1-8b7d-7d75-9f62-7a663ef87e33')
    agent.bindProviderSession(scope, first)
    agent.setConversationTitle('编写迁移工具')
    await repository.save(agent)
    const reopened = new FileSystemAgentSessionRepository(filePath, createProviderRegistry())
    const restored = (await reopened.find(scope))!
    const target = { projectId: 'project-1', workspaceId: 'workspace-main' }
    const entry = { ...target, agentId: 'same', name: '我的助手', providerId: 'codex' }
    expect(await reopened.readNavigation([target])).toEqual([
      { ...entry, conversationTitle: '编写迁移工具' }
    ])
    expect(restored.name).toBe('我的助手')
    restored.bindProviderSession(scope, first)
    expect(restored.conversationTitle).toBe('编写迁移工具')
    restored.bindProviderSession(scope, codexThread('0190d8a1-8b7d-7d75-9f62-7a663ef87e55'))
    expect(restored.conversationTitle).toBeUndefined()
    await reopened.delete(scope)
    expect(await reopened.readNavigation([target])).toEqual([entry])
    expect(await readFile(filePath, 'utf8')).not.toContain('编写迁移工具')
  })

  it('keeps a late title across an in-flight canvas rename and rejects superseded or deleted targets', async () => {
    const agent = createAgent('same', '原名')
    const scope = createScope(agent.id)
    const first = codexThread('0190d8a1-8b7d-7d75-9f62-7a663ef87e33').forProvider('codex')
    const second = codexThread('0190d8a1-8b7d-7d75-9f62-7a663ef87e55').forProvider('codex')
    agent.bindProviderSession(scope, first)
    await repository.save(agent)
    const editing = (await repository.find(scope))!
    editing.rename('新名称')
    await repository.saveConversationTitle(scope, first, '新话题')
    await repository.save(editing)
    const renamed = (await repository.find(scope))!
    expect(renamed.conversationTitle).toBe('新话题')
    expect(renamed.name).toBe('新名称')
    renamed.bindProviderSession(scope, second)
    await repository.save(renamed)
    await repository.saveConversationTitle(scope, first, '迟到的旧话题')
    expect((await repository.find(scope))!.conversationTitle).toBeUndefined()
    await repository.deleteAgent('project-1', 'workspace-main', agent.id)
    await repository.saveConversationTitle(scope, second, '迟到的第二个话题')
    expect(await repository.find(scope)).toBeNull()
  })

  it('shares one validated file across simultaneous sidebar and Agent reads, never mutable Agents', async () => {
    const agent = createAgent('same', '原名')
    const scope = createScope(agent.id)
    const target = { projectId: 'project-1', workspaceId: 'workspace-main' }
    agent.bindProviderSession(scope, codexThread('0190d8a1-8b7d-7d75-9f62-7a663ef87e33'))
    await repository.save(agent)
    const registry = createProviderRegistry()
    const parse = vi.spyOn(registry, 'parseSessionRef')
    const reader = new FileSystemAgentSessionRepository(filePath, registry)
    const [list, attached] = await Promise.all([
      reader.readNavigation([target]),
      reader.find(scope),
      reader.findAgent(target.projectId, target.workspaceId, agent.id),
      reader.findWorkspace(target.projectId, target.workspaceId)
    ])
    expect(list[0]!.name).toBe('原名')
    attached!.rename('未保存')
    expect((await reader.find(scope))!.name).toBe('原名')
    expect(parse).toHaveBeenCalledOnce()

    agent.rename('改名')
    await repository.save(agent)
    expect((await reader.readNavigation([target]))[0]!.name).toBe('改名')
    expect(parse).toHaveBeenCalledTimes(2)
    await writeFile(filePath, '{"version":7,"workspaces":false}')
    await expect(reader.readNavigation([target])).rejects.toThrow()
    await rm(filePath)
    expect(await reader.readNavigation([target])).toEqual([])
    await repository.save(agent)
    expect((await reader.find(scope))!.name).toBe('改名')
    await reader.deleteAgent(target.projectId, target.workspaceId, agent.id)
    expect(await reader.find(scope)).toBeNull()
  })

  it('reads scoped navigation entries without creating workspaces or exposing runtime state', async () => {
    const main = { projectId: 'project-1', workspaceId: 'workspace-main' }
    const feature = { projectId: 'project-1', workspaceId: 'feature' }
    const missing = { projectId: 'project-2', workspaceId: 'missing' }
    await expect(repository.readNavigation([missing])).resolves.toEqual([])
    await expect(readFile(filePath)).rejects.toMatchObject({ code: 'ENOENT' })
    const agent = createAgent('shared', 'First')
    agent.bindProviderSession(
      createScope(agent.id),
      codexThread('0190d8a1-8b7d-7d75-9f62-7a663ef87e33')
    )
    await repository.save(agent)
    const fields = { agentId: 'shared', providerId: 'codex', layout: defaultLayout }
    await repository.save(AgentSession.create({ ...fields, ...feature, name: 'Second' }))
    await repository.save(
      AgentSession.create({ ...fields, ...feature, projectId: 'project-2', name: 'Unlisted' })
    )
    const before = await readFile(filePath, 'utf8')
    await expect(repository.readNavigation([main, feature, missing, main])).resolves.toEqual([
      { ...main, agentId: 'shared', name: 'First', providerId: 'codex' },
      { ...feature, agentId: 'shared', name: 'Second', providerId: 'codex' }
    ])
    await expect(readFile(filePath, 'utf8')).resolves.toBe(before)
  })

  it('persists execution location separately from canvas ownership and clears it with the conversation', async () => {
    const agent = createAgent('agent-1', 'Agent 1')
    agent.bindProviderSession(
      createScope('agent-1'),
      codexThread('0190d8a1-8b7d-7d75-9f62-7a663ef87e33')
    )
    agent.setExecutionDirectory('/repo/worktrees/feature')
    await repository.save(agent)
    const reopened = await repository.find(createScope('agent-1'))
    expect(reopened?.toSnapshot()).toMatchObject({
      workspaceId: 'workspace-main',
      executionDirectory: '/repo/worktrees/feature'
    })
    await repository.delete(createScope('agent-1'))
    expect((await repository.find(createScope('agent-1')))?.executionDirectory).toBeNull()
  })

  it('keeps an atomic creation receipt after deleting an initialized Agent', async () => {
    const agent = createAgent('initialized-agent', 'Agent 1')
    await repository.save(agent, 'initialization:agent')
    const written = JSON.parse(await readFile(filePath, 'utf8'))
    expect(written.workspaces[0].creations).toEqual([
      expect.objectContaining({
        operationId: 'initialization:agent',
        agent: expect.objectContaining({ agentId: agent.id })
      })
    ])
    await repository.deleteAgent('project-1', 'workspace-main', agent.id)
    const reopened = new FileSystemAgentSessionRepository(filePath, createProviderRegistry())
    const create = new CreateWorkspaceAgentUseCase(
      reopened,
      createProviderRegistry(),
      undefined,
      undefined,
      undefined,
      undefined,
      reopened
    )
    await create.execute(
      {
        agentId: agent.id,
        initialPosition: defaultLayout.position,
        projectId: 'project-1',
        projectDirectory: storageDirectory,
        workspaceDirectory: storageDirectory,
        workspaceId: 'workspace-main',
        providerId: 'codex'
      },
      'initialization:agent'
    )
    expect(await reopened.findWorkspace('project-1', 'workspace-main')).toEqual([])
  })

  it('restores multiple Agents with one branch-independent Provider binding each', async () => {
    const firstAgent = createAgent('agent-1', 'Agent 1')
    const secondAgent = createAgent('agent-2', 'Agent 2')
    firstAgent.bindProviderSession(
      createScope('agent-1'),
      codexThread('0190d8a1-8b7d-7d75-9f62-7a663ef87e33')
    )
    secondAgent.bindProviderSession(
      createScope('agent-2'),
      codexThread('0190d8a2-4f13-7e17-a0c1-64c303571909')
    )
    secondAgent.setCleancodeMcpEnabled(false)
    await repository.save(firstAgent)
    await repository.save(secondAgent)

    const reopened = new FileSystemAgentSessionRepository(filePath, createProviderRegistry())
    const agents = await reopened.findWorkspace('project-1', 'workspace-main')
    const persisted = JSON.parse(await readFile(filePath, 'utf8'))

    expect(agents?.map((agent) => agent.id)).toEqual(['agent-1', 'agent-2'])
    expect(agents?.[0]?.providerSessionRef?.value).toBe('0190d8a1-8b7d-7d75-9f62-7a663ef87e33')
    expect(agents?.[1]?.providerSessionRef?.value).toBe('0190d8a2-4f13-7e17-a0c1-64c303571909')
    expect(agents?.map((agent) => agent.cleancodeMcpEnabled)).toEqual([true, false])
    expect(persisted.version).toBe(7)
    expect(persisted.workspaces[0]).toMatchObject({
      projectId: 'project-1',
      workspaceId: 'workspace-main'
    })
    expect(
      persisted.workspaces[0].agents.map((agent: { agentId: string }) => agent.agentId)
    ).toEqual(['agent-1', 'agent-2'])
    expect(persisted.workspaces[0].agents[0].providerSessionRef).toEqual({
      formatVersion: 1,
      kind: 'codex-thread',
      value: '0190d8a1-8b7d-7d75-9f62-7a663ef87e33'
    })
  })

  it('atomically initializes an empty workspace exactly once', async () => {
    const firstAgent = createAgent('agent-first', 'Agent 1')
    const secondAgent = createAgent('agent-second', 'Agent 1')

    const [firstResult, secondResult] = await Promise.all([
      repository.initializeWorkspace({
        agents: [firstAgent],
        projectId: 'project-1',
        workspaceId: 'workspace-main'
      }),
      repository.initializeWorkspace({
        agents: [secondAgent],
        projectId: 'project-1',
        workspaceId: 'workspace-main'
      })
    ])
    const stored = await repository.findWorkspace('project-1', 'workspace-main')

    expect(firstResult.map((agent) => agent.id)).toEqual(secondResult.map((agent) => agent.id))
    expect(stored?.map((agent) => agent.id)).toEqual(firstResult.map((agent) => agent.id))
    expect(stored).toHaveLength(1)
  })

  it('restores a Provider-neutral Claude Code binding without changing its codec value', async () => {
    const agent = AgentSession.create({
      agentId: 'agent-claude',
      layout: defaultLayout,
      name: 'Claude Agent',
      projectId: 'project-1',
      providerId: 'claude-code',
      workspaceId: 'workspace-main'
    })
    agent.bindProviderSession(
      createScope('agent-claude'),
      ProviderSessionRef.create(
        {
          formatVersion: 1,
          kind: 'claude-session',
          value: '550e8400-e29b-41d4-a716-446655440000'
        },
        'claude-code'
      )
    )
    await repository.save(agent)

    const reopened = await new FileSystemAgentSessionRepository(
      filePath,
      createProviderRegistry()
    ).findAgent('project-1', 'workspace-main', 'agent-claude')

    expect(reopened?.providerSessionRef?.toSnapshot()).toEqual({
      formatVersion: 1,
      kind: 'claude-session',
      value: '550e8400-e29b-41d4-a716-446655440000'
    })
  })

  it('clears the single Provider binding without deleting the canvas Agent', async () => {
    const agent = createAgent('agent-1', 'Agent 1')
    agent.bindProviderSession(
      createScope('agent-1'),
      codexThread('0190d8a1-8b7d-7d75-9f62-7a663ef87e33')
    )
    await repository.save(agent)

    await repository.delete(createScope('agent-1'))

    const reopened = await repository.findAgent('project-1', 'workspace-main', 'agent-1')
    expect(reopened).not.toBeNull()
    expect(reopened?.providerSessionRef).toBeNull()
  })

  it.each([5, 6])(
    'reads version %s without rewriting it and upgrades only on the next write',
    async (version) => {
      const agent = createAgent('legacy-agent', 'Legacy')
      await repository.save(agent)
      const store = JSON.parse(await readFile(filePath, 'utf8'))
      const contents = JSON.stringify({ ...store, version })
      await writeFile(filePath, contents)
      const reopened = new FileSystemAgentSessionRepository(filePath, createProviderRegistry())
      expect((await reopened.findWorkspace('project-1', 'workspace-main'))?.[0]?.id).toBe(
        'legacy-agent'
      )
      expect(await readFile(filePath, 'utf8')).toBe(contents)
      await reopened.save(createAgent('initialized-agent', 'Initialized'), 'new-initialization')
      expect(JSON.parse(await readFile(filePath, 'utf8'))).toMatchObject({ version: 7 })
      expect(
        await reopened.findCreation('project-1', 'workspace-main', 'new-initialization')
      ).toMatchObject({ agentId: 'initialized-agent' })
    }
  )

  it('rejects obsolete stores without migrating or rewriting them', async () => {
    const contents = JSON.stringify({ version: 4, workspaces: [] })
    await writeFile(filePath, contents)

    await expect(repository.findWorkspace('project-1', 'workspace-main')).rejects.toThrow(
      'Persisted Agent session store is invalid.'
    )
    await expect(readFile(filePath, 'utf8')).resolves.toBe(contents)
  })

  it('isolates unregistered Providers without losing their sessions or creation receipts', async () => {
    repository = new FileSystemAgentSessionRepository(
      filePath,
      new AgentProviderRegistry(createBuiltinAgentProviderContributions())
    )
    const current = createAgent('current', 'Current')
    const retired = {
      ...createAgent('archived', 'Archived').toSnapshot(),
      providerId: 'cline',
      providerSessionRef: { formatVersion: 1, kind: 'legacy-session', value: 'original-id' }
    }
    const creations = [{ operationId: 'original', agent: { ...retired, providerSessionRef: null } }]
    const scope = { projectId: 'project-1', workspaceId: 'workspace-main' }
    const original = JSON.stringify({
      version: 7,
      workspaces: [{ ...scope, agents: [retired, current.toSnapshot()], creations }]
    })
    await writeFile(filePath, original)
    expect(
      (await repository.findWorkspace(scope.projectId, scope.workspaceId))?.map(({ id }) => id)
    ).toEqual(['current'])
    expect(await repository.find(createScope('archived'))).toBeNull()
    expect(await repository.readNavigation([scope])).toEqual([
      { ...scope, agentId: 'current', name: 'Current', providerId: 'codex' }
    ])
    expect(await repository.findCreation(scope.projectId, scope.workspaceId, 'original')).toBeNull()
    expect(await readFile(filePath, 'utf8')).toBe(original)

    const initialized = await repository.initializeWorkspace({ ...scope, agents: [] })
    expect(initialized.map(({ id }) => id)).toEqual(['current'])
    await expect(repository.save(createAgent('archived', 'Replacement'))).rejects.toMatchObject({
      code: 'AGENT_CREATION_CONFLICT'
    })
    current.setCleancodeMcpEnabled(false)
    await repository.save(current)
    const [workspace] = JSON.parse(await readFile(filePath, 'utf8')).workspaces
    expect(workspace.agents).toEqual([retired, current.toSnapshot()])
    expect(workspace.creations).toEqual(creations)
  })

  it('does not save an Agent whose Provider is not registered', async () => {
    const agent = AgentSession.create({
      agentId: 'agent-unknown',
      layout: defaultLayout,
      name: 'Unknown Agent',
      projectId: 'project-1',
      providerId: 'unknown-provider',
      workspaceId: 'workspace-main'
    })

    await expect(repository.save(agent)).rejects.toMatchObject({
      code: 'AGENT_PROVIDER_NOT_FOUND'
    })
    await expect(readFile(filePath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

const defaultLayout = {
  position: { x: 540, y: 120 },
  size: { width: 440, height: 520 }
} as const

function createScope(agentId: string) {
  return AgentConversationScope.create({
    agentId,
    projectId: 'project-1',
    workspaceId: 'workspace-main'
  })
}

function createAgent(agentId: string, name: string): AgentSession {
  return AgentSession.create({
    agentId,
    layout: defaultLayout,
    name,
    projectId: 'project-1',
    providerId: 'codex',
    workspaceId: 'workspace-main'
  })
}

function codexThread(value: string) {
  return ProviderSessionRef.create({ formatVersion: 1, kind: 'codex-thread', value })
}

function createProviderRegistry(): AgentProviderRegistry {
  const installedDetector = {
    inspect: async () => ({ providerId: 'codex', status: 'installed' as const, version: 'test' })
  }
  return new AgentProviderRegistry([
    new PiAgentProviderContribution(),
    new HermesAgentProviderContribution(),
    new CodexAgentProviderContribution({ detector: installedDetector }),
    new ClaudeCodeAgentProviderContribution({
      detector: {
        inspect: async () => ({
          providerId: 'claude-code',
          status: 'installed' as const,
          version: 'test'
        })
      }
    })
  ])
}
