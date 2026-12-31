import { AgentLaunchArtifactScope } from '../../../../src/contexts/agent/application/services/AgentLaunchArtifactScope'
import {
  builtinAgentProviderIds,
  createBuiltinAgentProviderContributions
} from '../../../../src/contexts/agent/infrastructure/providers/catalog/BuiltinAgentProviderCatalog'

describe('built-in Agent Provider catalog', () => {
  it('registers only the eleven selected Providers in order', () => {
    const selected = [
      'claude-code',
      'codex',
      'opencode',
      'pi',
      'hermes',
      'openclaw',
      'copilot',
      'antigravity',
      'grok',
      'amp',
      'omp'
    ]
    const descriptors = createBuiltinAgentProviderContributions().map(
      ({ descriptor }) => descriptor
    )
    expect(builtinAgentProviderIds).toEqual(selected)
    expect(descriptors.map(({ id }) => id)).toEqual(selected)
    expect(descriptors.find(({ id }) => id === 'grok')).toMatchObject({
      displayName: 'Grok Build',
      launch: { executable: 'grok' }
    })
  })

  it('contributes launch metadata, official documentation, and serializable icons', () => {
    const contributions = createBuiltinAgentProviderContributions()

    expect(contributions.map(({ descriptor }) => descriptor.id)).toEqual(builtinAgentProviderIds)
    for (const contribution of contributions) {
      expect(contribution.descriptor.documentationUrl).toMatch(/^https:\/\//)
      expect(contribution.descriptor.launch?.executable).not.toBe('')
      expect(() => structuredClone(contribution.descriptor)).not.toThrow()
    }
  })

  it.each([
    ['hermes', 'hermes', ['--tui']],
    ['openclaw', 'openclaw', ['tui', '--session', expect.stringMatching(/^cleancode-/)]]
  ] as const)('uses the adapted interactive launch for %s', async (id, executable, args) => {
    const contribution = createBuiltinAgentProviderContributions().find(
      (candidate) => candidate.descriptor.id === id
    )!
    const artifacts = new AgentLaunchArtifactScope()
    const launch = contribution.descriptor.launch!
    const plan = await contribution.launcher.createLaunchPlan({
      artifacts,
      launchProfile: {
        arguments: launch.defaultArguments,
        environment: launch.defaultEnvironment,
        executable: launch.executable
      },
      onProviderSessionIdentified: vi.fn(),
      workspaceDirectory: '/repo'
    })

    expect(plan).toMatchObject({ args, executable })
    await artifacts.dispose()
  })

  it('uses the audited executable, base arguments, and Yolo configuration', () => {
    const contributions = createBuiltinAgentProviderContributions()
    const executableById: Record<(typeof builtinAgentProviderIds)[number], string> = {
      amp: 'amp',
      antigravity: 'agy',
      'claude-code': 'claude',
      codex: 'codex',
      copilot: 'copilot',
      grok: 'grok',
      hermes: 'hermes',
      omp: 'omp',
      openclaw: 'openclaw',
      opencode: 'opencode',
      pi: 'pi'
    }
    const baseArgumentsById: Partial<
      Record<(typeof builtinAgentProviderIds)[number], readonly string[]>
    > = {
      hermes: ['--tui'],
      openclaw: ['tui']
    }
    const yoloArgumentsById: Partial<
      Record<(typeof builtinAgentProviderIds)[number], readonly string[]>
    > = {
      antigravity: ['--dangerously-skip-permissions'],
      'claude-code': ['--dangerously-skip-permissions'],
      codex: ['--dangerously-bypass-approvals-and-sandbox'],
      copilot: ['--yolo'],
      grok: ['--permission-mode', 'bypassPermissions'],
      hermes: ['--yolo']
    }

    for (const contribution of contributions) {
      const { id, launch } = contribution.descriptor
      const providerId = id as (typeof builtinAgentProviderIds)[number]
      expect(launch).toEqual({
        defaultArguments: baseArgumentsById[providerId] ?? [],
        defaultEnvironment: {},
        executable: executableById[providerId],
        ...(yoloArgumentsById[providerId]
          ? { permission: { arguments: yoloArgumentsById[providerId] } }
          : {})
      })
    }
  })

  it('uses the audited vector marks for providers with dedicated glyphs', () => {
    const descriptors = new Map(
      createBuiltinAgentProviderContributions().map(({ descriptor }) => [descriptor.id, descriptor])
    )

    expect(descriptors.get('grok')?.icon).toMatchObject({
      paths: [{ fill: 'currentColor', fillRule: 'evenodd' }],
      viewBox: '0 0 24 24'
    })
    expect(descriptors.get('omp')?.icon).toMatchObject({
      linearGradients: [{ id: 'brand' }],
      viewBox: '0 0 64 64'
    })
    expect(descriptors.get('copilot')?.icon).toMatchObject({ viewBox: '0 0 16 16' })
  })
})
