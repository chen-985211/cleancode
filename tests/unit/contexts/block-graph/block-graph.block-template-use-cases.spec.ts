import { createBlockTemplate } from '../../../../src/contexts/block-graph/domain/services/BlockTemplateProjection'
import { BlockGraph } from '../../../../src/contexts/block-graph/domain/aggregates/BlockGraph'
import { BlockTemplateLibrary } from '../../../../src/contexts/block-graph/domain/aggregates/BlockTemplateLibrary'
import type { BlockTemplateLibrarySnapshot } from '../../../../src/contexts/block-graph/domain/aggregates/BlockTemplateTypes'
import type { BlockGraphRepository } from '../../../../src/contexts/block-graph/application/ports/BlockGraphRepository'
import type { BlockTemplateRepository } from '../../../../src/contexts/block-graph/application/ports/BlockTemplateRepository'
import { SaveBlockTemplateUseCase } from '../../../../src/contexts/block-graph/application/use-cases/SaveBlockTemplateUseCase'
import { ListBlockTemplatesUseCase } from '../../../../src/contexts/block-graph/application/use-cases/ListBlockTemplatesUseCase'
import { InstantiateBlockTemplateUseCase } from '../../../../src/contexts/block-graph/application/use-cases/InstantiateBlockTemplateUseCase'
import { PrepareBlockTemplateUseCase } from '../../../../src/contexts/block-graph/application/use-cases/PrepareBlockTemplateUseCase'

describe('block template use cases', () => {
  it('prepares standalone group members at workflow size without rewriting the library', async () => {
    const source = createGraph('project-1')
    const saved = createBlockTemplate({
      graph: source.toSnapshot(),
      id: 'pair',
      name: 'Pair',
      description: '',
      scope: { type: 'global' },
      createdAt: '2026-08-06',
      selectedBlockIds: ['install', 'build']
    })
    const template = {
      ...saved,
      type: 'combination' as const,
      connections: [],
      nodes: saved.nodes.map((node, index) => ({
        ...node,
        position: { x: index * 850, y: 0 },
        size: index ? { width: 615, height: 383 } : { width: 720, height: 460 },
        isCollapsed: false
      }))
    }
    const templates = new InMemoryTemplateRepository()
    await templates.transact((library) => library.add(template))
    const prepare = new PrepareBlockTemplateUseCase(templates, new InMemoryTemplateRepository())
    const frozen = await prepare.execute({
      operationId: 'item',
      templateId: 'pair',
      projectId: 'project-1'
    })
    expect(frozen.nodes.map((n) => n.size)).toEqual([
      { width: 420, height: 280 },
      { width: 615, height: 383 }
    ])
    expect(frozen.nodes.map((n) => n.position)).toEqual(template.nodes.map((n) => n.position))
    expect((await templates.get()).templates[0]).toEqual(template)
    const target = BlockGraph.createDefault({ projectId: 'project-1', workspaceId: 'new' })
    target.instantiateBlockTemplate(frozen, { x: 0, y: 0 })
    expect(target.blocks.map((b) => b.size)).toEqual(frozen.nodes.map((n) => n.size))
  })

  it('freezes a selected template independently of later source deletion', async () => {
    const templates = new InMemoryTemplateRepository()
    await new SaveBlockTemplateUseCase(
      new InMemoryGraphRepository(createGraph('project-1')),
      templates,
      { createId: () => 'startup', now: () => '2026-09-06T00:00:00.000Z' }
    ).execute({
      name: 'Startup',
      description: '',
      projectDirectory: '/project',
      workspaceId: 'workspace-1',
      scope: { type: 'project', projectId: 'project-1' },
      selectedBlockIds: ['install', 'build']
    })
    const prepared = new InMemoryTemplateRepository()
    const prepare = new PrepareBlockTemplateUseCase(templates, prepared)
    const command = { operationId: 'request:item', templateId: 'startup', projectId: 'project-1' }
    const frozen = await prepare.execute(command)
    templates.snapshot = BlockTemplateLibrary.empty().toSnapshot()
    expect(await new PrepareBlockTemplateUseCase(templates, prepared).execute(command)).toEqual(
      frozen
    )
    await expect(prepare.execute({ ...command, projectId: 'other-project' })).rejects.toMatchObject(
      { code: 'BLOCK_TEMPLATE_PROJECT_SCOPE_INVALID' }
    )
  })
  it.each([
    { width: 720, height: 460, gap: 64 },
    { width: 720, height: 460, isCollapsed: false, gap: 601 },
    { width: 720, height: 460, isCollapsed: true, gap: 601 },
    { width: 560, height: 340, gap: 64 },
    { width: 420, height: 280, gap: 601 },
    { width: 640, height: 380, gap: 381 }
  ])(
    'prepares matching group geometry for placement and creation at $width × $height',
    async ({ width, height, gap, isCollapsed }) => {
      const source = createGraph('project-1')
      source.createTerminalGroup({ name: 'Pair', memberBlockIds: ['install', 'build'] }, 'preserve')
      const saved = createBlockTemplate({
        graph: source.toSnapshot(),
        id: 'pair',
        name: 'Pair',
        description: '',
        scope: { type: 'global' },
        createdAt: '2026-08-06',
        selectedBlockIds: ['install', 'build']
      })
      const template = {
        ...saved,
        nodes: saved.nodes.map((node, i) => ({
          ...node,
          ...(isCollapsed === undefined ? {} : { isCollapsed }),
          position: { x: i * 1021, y: i * 53 },
          size: { width, height }
        }))
      }
      const templates = new InMemoryTemplateRepository()
      await templates.transact((library) => library.add(template))
      const prepared = new PrepareBlockTemplateUseCase(templates, new InMemoryTemplateRepository())
      const command = { operationId: 'item', templateId: 'pair', projectId: 'project-1' }
      const frozen = await prepared.execute(command)
      expect(await prepared.find('item')).toEqual(frozen)
      const [first, next] = frozen.nodes
      expect(next.position.x - first.position.x - first.size.width).toBe(gap)
      expect(next.position.y - first.position.y).toBe(gap === 64 ? 0 : 53)
      const graph = BlockGraph.createDefault({ projectId: 'project-1', workspaceId: 'new' })
      graph.instantiateBlockTemplate(frozen, { x: 0, y: 0 })
      expect(graph.toSnapshot().blocks.map(({ position, size }) => ({ position, size }))).toEqual(
        frozen.nodes.map(({ position, size }) => ({ position, size }))
      )
      expect((await templates.get()).templates[0]).toEqual(template)
    }
  )

  it('commits a workspace initialization template once across retries and object deletion', async () => {
    const source = createGraph('project-1')
    const templates = new InMemoryTemplateRepository()
    await new SaveBlockTemplateUseCase(new InMemoryGraphRepository(source), templates, {
      createId: () => 'startup',
      now: () => '2026-09-06T00:00:00.000Z'
    }).execute({
      name: 'Startup',
      description: '',
      projectDirectory: '/project',
      workspaceId: 'workspace-1',
      scope: { type: 'project', projectId: 'project-1' },
      selectedBlockIds: ['install', 'build']
    })
    const target = BlockGraph.createDefault({
      projectId: 'project-1',
      workspaceId: 'new-workspace'
    })
    const command = {
      projectDirectory: '/project',
      workspaceId: 'new-workspace',
      templateId: 'startup',
      origin: { x: 0, y: 0 },
      operationId: 'initialization-1:template-1'
    }
    const instantiate = new InstantiateBlockTemplateUseCase(
      new InMemoryGraphRepository(target),
      templates
    )
    const first = await instantiate.execute(command)
    const repeated = await instantiate.execute(command)
    expect(repeated.instance).toEqual(first.instance)
    expect(target.blocks).toHaveLength(2)
    for (const id of first.instance.blockIds) target.deleteBlock(id)
    const restored = BlockGraph.fromSnapshot(target.toSnapshot())
    const afterDeletion = await new InstantiateBlockTemplateUseCase(
      new InMemoryGraphRepository(restored),
      templates
    ).execute(command)
    expect(afterDeletion.instance).toEqual(first.instance)
    expect(restored.blocks).toHaveLength(0)
  })

  it('saves from the authoritative graph and lists only the requested scope', async () => {
    const graph = createGraph('project-1')
    const templates = new InMemoryTemplateRepository()
    const save = new SaveBlockTemplateUseCase(new InMemoryGraphRepository(graph), templates, {
      createId: () => 'template-1',
      now: () => '2026-07-30T08:00:00.000Z'
    })

    const saved = await save.execute({
      description: 'Build workflow.',
      name: 'Build',
      projectDirectory: '/project',
      scope: { projectId: 'project-1', type: 'project' },
      selectedBlockIds: ['install', 'build'],
      workspaceId: 'workspace-1'
    })

    expect(saved.type).toBe('workflow')
    await templates.transact((library) => {
      library.add({
        ...saved,
        id: 'global-template',
        scope: { type: 'global' }
      })
    })
    const list = new ListBlockTemplatesUseCase(templates)

    await expect(
      list.execute({ scope: { projectId: 'project-1', type: 'project' } })
    ).resolves.toEqual([saved])
    await expect(list.execute({ scope: { type: 'global' } })).resolves.toEqual([
      expect.objectContaining({ id: 'global-template' })
    ])
  })

  it('rejects saving a project template into a different project scope', async () => {
    const save = new SaveBlockTemplateUseCase(
      new InMemoryGraphRepository(createGraph('project-1')),
      new InMemoryTemplateRepository(),
      {
        createId: () => 'template-1',
        now: () => '2026-07-30T08:00:00.000Z'
      }
    )

    await expect(
      save.execute({
        description: '',
        name: 'Build',
        projectDirectory: '/project',
        scope: { projectId: 'project-2', type: 'project' },
        selectedBlockIds: ['install', 'build'],
        workspaceId: 'workspace-1'
      })
    ).rejects.toMatchObject({ code: 'BLOCK_TEMPLATE_PROJECT_SCOPE_INVALID' })
  })

  it('instantiates a visible template atomically into the target graph', async () => {
    const graph = createGraph('project-1')
    const templates = new InMemoryTemplateRepository()
    const save = new SaveBlockTemplateUseCase(new InMemoryGraphRepository(graph), templates, {
      createId: () => 'template-1',
      now: () => '2026-07-30T08:00:00.000Z'
    })
    await save.execute({
      description: '',
      name: 'Build',
      projectDirectory: '/project',
      scope: { projectId: 'project-1', type: 'project' },
      selectedBlockIds: ['install', 'build'],
      workspaceId: 'workspace-1'
    })
    const targetGraph = BlockGraph.createDefault({
      id: 'target-graph',
      projectId: 'project-1',
      workspaceId: 'workspace-2'
    })
    const instantiate = new InstantiateBlockTemplateUseCase(
      new InMemoryGraphRepository(targetGraph),
      templates
    )

    const result = await instantiate.execute({
      origin: { x: 800, y: 500 },
      projectDirectory: '/project',
      templateId: 'template-1',
      workspaceId: 'workspace-2'
    })

    expect(result.graph.blocks).toHaveLength(2)
    expect(result.graph.connections).toHaveLength(1)
    expect(result.instance.blockIds).toEqual(result.graph.blocks.map((block) => block.id))
    expect(result.instance.executionScope).toEqual({
      blockIds: result.instance.blockIds,
      type: 'block-set'
    })
  })

  it('does not apply a project template to another project', async () => {
    const templates = new InMemoryTemplateRepository()
    const library = BlockTemplateLibrary.empty()
    library.add({
      id: 'template-1',
      type: 'terminal',
      name: 'API',
      description: '',
      scope: { projectId: 'project-1', type: 'project' },
      createdAt: '2026-07-30T08:00:00.000Z',
      updatedAt: '2026-07-30T08:00:00.000Z',
      nodes: [
        {
          templateNodeId: 'template-node-1',
          name: 'API',
          description: '',
          launchCommand: 'pnpm api',
          executionConfig: { mode: 'task', successExitCodes: [0], timeoutMs: null },
          position: { x: 0, y: 0 },
          size: { width: 640, height: 360 }
        }
      ],
      connections: []
    })
    templates.snapshot = library.toSnapshot()
    const targetGraph = BlockGraph.createDefault({
      id: 'target-graph',
      projectId: 'project-2',
      workspaceId: 'workspace-2'
    })

    await expect(
      new InstantiateBlockTemplateUseCase(
        new InMemoryGraphRepository(targetGraph),
        templates
      ).execute({
        origin: { x: 0, y: 0 },
        projectDirectory: '/other-project',
        templateId: 'template-1',
        workspaceId: 'workspace-2'
      })
    ).rejects.toMatchObject({ code: 'BLOCK_TEMPLATE_PROJECT_SCOPE_INVALID' })
    expect(targetGraph.toSnapshot().blocks).toEqual([])
  })
})

class InMemoryTemplateRepository implements BlockTemplateRepository {
  snapshot: BlockTemplateLibrarySnapshot = BlockTemplateLibrary.empty().toSnapshot()

  async get(): Promise<BlockTemplateLibrarySnapshot> {
    return this.snapshot
  }

  async transact<TResult>(
    transaction: (library: BlockTemplateLibrary) => TResult | Promise<TResult>
  ) {
    const library = BlockTemplateLibrary.restore(this.snapshot)
    const result = await transaction(library)
    this.snapshot = library.toSnapshot()
    return { library: this.snapshot, result }
  }
}

class InMemoryGraphRepository implements BlockGraphRepository {
  constructor(private readonly graph: BlockGraph) {}

  async initializeDefaultGraph() {
    return this.graph.toSnapshot()
  }

  async findDefaultGraph() {
    return this.graph
  }

  async findDefaultGraphSnapshot() {
    return this.graph.toSnapshot()
  }

  async transactDefaultGraph<TResult>(
    _projectDirectory: string,
    _workspaceId: string,
    transaction: (graph: BlockGraph) => TResult | Promise<TResult>
  ) {
    const result = await transaction(this.graph)
    return { graph: this.graph.toSnapshot(), result }
  }
}

function createGraph(projectId: string): BlockGraph {
  const graph = BlockGraph.createDefault({
    id: 'graph-1',
    projectId,
    workspaceId: 'workspace-1'
  })
  graph.createTerminalBlock({
    id: 'install',
    name: 'Install',
    description: '',
    launchCommand: 'pnpm install',
    position: { x: 100, y: 100 }
  })
  graph.createTerminalBlock({
    id: 'build',
    name: 'Build',
    description: '',
    launchCommand: 'pnpm build',
    position: { x: 900, y: 100 }
  })
  graph.connectTerminalBlocks({
    id: 'install-build',
    sourceBlockId: 'install',
    targetBlockId: 'build'
  })

  return graph
}
