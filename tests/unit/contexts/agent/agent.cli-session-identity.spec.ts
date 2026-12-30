import type { ProviderSessionRefSnapshot } from '../../../../src/contexts/agent/domain/value-objects/ProviderSessionRef'
import { AgentLaunchArtifactScope } from '../../../../src/contexts/agent/application/services/AgentLaunchArtifactScope'
import { AgentProviderRegistry } from '../../../../src/contexts/agent/application/services/AgentProviderRegistry'
import { createBuiltinAgentProviderContributions } from '../../../../src/contexts/agent/infrastructure/providers/catalog/BuiltinAgentProviderCatalog'

const uuid = '0190d8a2-4f13-7e17-a0c1-64c303571909'
const registry = new AgentProviderRegistry(createBuiltinAgentProviderContributions())

async function launch(id: string, ref?: ProviderSessionRefSnapshot, extra: string[] = []) {
  const provider = registry.require(id)
  const artifacts = new AgentLaunchArtifactScope()
  const onProviderSessionIdentified = vi.fn()
  try {
    const plan = await provider.launcher.createLaunchPlan({
      artifacts,
      workspaceDirectory: '/repo',
      providerSessionRef: ref,
      onProviderSessionIdentified,
      launchProfile: {
        executable: 'custom-cli',
        arguments: [...provider.descriptor.launch!.defaultArguments, ...extra],
        environment: { CUSTOM_AGENT_SETTING: 'retained' }
      }
    })
    expect(plan.executable).toBe('custom-cli')
    expect(plan.env.CUSTOM_AGENT_SETTING).toBe('retained')
    expect(onProviderSessionIdentified).not.toHaveBeenCalled()
    return plan
  } finally {
    await artifacts.dispose()
  }
}

it('gives every built-in provider a checked recovery path for its own conversation', () => {
  for (const provider of registry.listDescriptors()) {
    expect(provider.capabilities, provider.id).toMatchObject({
      resume: true,
      sessionIdentityCapture: true,
      sessionRefCodec: true
    })
    const { resume, sessionRefCodec } = registry.require(provider.id)
    expect(resume?.createResumeArgs, provider.id).toBeTypeOf('function')
    expect(sessionRefCodec?.parse, provider.id).toBeTypeOf('function')
  }
})

it.each([
  ['grok', '-r' + uuid],
  ['antigravity', '-conversation=' + uuid],
  ['omp', '--from-claude'],
  ['amp', 'threads']
])('rejects conflicting %s CLI selectors even with alias spellings', async (id, argument) => {
  await expect(launch(id, undefined, [argument])).rejects.toMatchObject({
    code: 'AGENT_PROVIDER_ARGUMENTS_INVALID'
  })
})

it('accepts a normal Amp option value that happens to match a subcommand alias', async () => {
  const ref = { kind: 'amp-session', formatVersion: 1, value: 'T-' + uuid }
  expect((await launch('amp', ref, ['--label', 't'])).args).toEqual([
    '--label',
    't',
    'threads',
    'continue',
    ref.value
  ])
})

it.each([
  ['openclaw', '--session', '--session', 'cleancode-'],
  ['copilot', '--session-id', '--session-id', ''],
  ['grok', '--session-id', '--resume', ''],
  ['omp', '--session-id', '--session-id', '']
])(
  'reserves separate %s identities even with two launches in the same directory',
  async (id, createArg, resumeArg, prefix) => {
    const [one, two] = await Promise.all([launch(id), launch(id)])
    const first = one.providerSessionRefOnStarted!
    expect(first).toEqual({
      kind: id + '-session',
      formatVersion: 1,
      value: expect.stringMatching(new RegExp('^' + prefix + '[a-f0-9-]{36}$'))
    })
    expect(first.value).not.toBe(two.providerSessionRefOnStarted?.value)
    const base = id === 'openclaw' ? ['tui'] : []
    expect(one.args).toEqual([...base, createArg, first.value])
    expect(two.args).toEqual([...base, createArg, two.providerSessionRefOnStarted!.value])
    const restored = await launch(id, first, ['--model', 'chosen'])
    expect(restored.args).toEqual([...base, '--model', 'chosen', resumeArg, first.value])
    expect(restored.providerSessionRefOnStarted).toBeUndefined()
  }
)

it.each([
  ['openclaw', 'cleancode-' + uuid, ['--session'], '--session=main'],
  ['copilot', uuid, ['--session-id'], '--continue'],
  ['grok', uuid, ['--resume'], '--fork-session'],
  ['omp', uuid, ['--session-id'], '--no-session'],
  ['antigravity', uuid, ['--conversation'], '-c'],
  ['amp', 'T-' + uuid, ['threads', 'continue'], '--last']
] as const)(
  'rejects foreign, modified and ambiguous %s recovery targets',
  async (id, value, args, collision) => {
    const provider = registry.require(id)
    const ref = { kind: id + '-session', formatVersion: 1, value }
    expect(provider.resume!.createResumeArgs(ref)).toEqual([...args, value])
    expect(registry.parseSessionRef(id, ref).providerId).toBe(id)
    for (const other of [
      { ...ref, kind: 'another-session' },
      { ...ref, formatVersion: 2 },
      { ...ref, value: '--continue' },
      { ...ref, value: value + '\n' },
      { ...ref, value: value.slice(0, -1) }
    ]) {
      expect(() => registry.parseSessionRef(id, other)).toThrow()
      await expect(launch(id, other)).rejects.toMatchObject({ code: 'AGENT_SESSION_INVALID' })
    }
    await expect(launch(id, ref, [collision])).rejects.toMatchObject({
      code: 'AGENT_PROVIDER_ARGUMENTS_INVALID'
    })
  }
)
