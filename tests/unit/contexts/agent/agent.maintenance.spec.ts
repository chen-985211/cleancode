import { ManageAgentProvidersUseCase } from '../../../../src/contexts/agent/application/use-cases/ManageAgentProvidersUseCase'
import { defaultAgentProviderPreferences } from '../../../../src/contexts/agent/application/dto/AgentProviderPreferencesDefaults'
import type { AgentProviderAvailability } from '../../../../src/contexts/agent/application/ports/AgentProviderContribution'
import type { AgentMaintenanceSnapshot } from '../../../../src/contexts/agent/application/dto/AgentMaintenance'

function setup() {
  const ids = ['one', 'two', 'missing']
  const versions = new Map([
    ['one', '1.0.9'],
    ['two', '2.0.0']
  ])
  const inspect = vi.fn(async (providerId: string): Promise<AgentProviderAvailability> => {
    const version = versions.get(providerId)
    return version
      ? { providerId, status: 'installed', version }
      : { providerId, status: 'missing', reason: 'not_found', version: null }
  })
  const preferences = vi.fn(async () => defaultAgentProviderPreferences)
  const latest = vi.fn(async () => '2.1.0')
  const local = vi.fn(async () => ({ source: 'npm' as const, version: null, location: 'original' }))
  const apply = vi.fn(async (id: string) => {
    versions.set(id, '2.1.0')
  })
  const snapshots: AgentMaintenanceSnapshot[] = []
  const service = new ManageAgentProvidersUseCase({
    providers: ids.map((id) => ({ id, executable: id })),
    inspect,
    preferences,
    packages: { local, latest, apply },
    publish: (snapshot) => snapshots.push(snapshot)
  })
  const row = (id = 'one') => service.snapshot().items.find((item) => item.providerId === id)!
  const settle = async () =>
    vi.waitFor(() =>
      expect(service.snapshot().items.every((item) => item.phase === 'idle')).toBe(true)
    )
  const check = async () => {
    service.execute({ type: 'check' })
    await settle()
  }
  return {
    versions,
    inspect,
    preferences,
    latest,
    local,
    apply,
    snapshots,
    service,
    row,
    settle,
    check
  }
}

describe('Agent CLI maintenance', () => {
  it('publishes local results while a release is slow, coalesces repeated checks and refreshes on demand', async () => {
    const { service, inspect, latest, row, settle } = setup()
    let finish!: (v: string) => void
    latest.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    service.execute({ type: 'check' })
    service.execute({ type: 'check' })
    await vi.waitFor(() => expect(row('missing').action).toBe('install'))
    expect(row()).toMatchObject({ status: 'installed', version: '1.0.9', phase: 'checking' })
    expect(inspect).toHaveBeenCalledTimes(3)
    finish('1.0.10')
    await settle()
    expect(row()).toMatchObject({ latest: '1.0.10', action: 'update' })
    service.execute({ type: 'check' })
    expect(inspect).toHaveBeenCalledTimes(3)
    service.execute({ type: 'refresh' })
    await settle()
    expect(inspect).toHaveBeenCalledTimes(6)
    expect(latest).toHaveBeenCalledTimes(4)
  })

  it('serializes updates, ignores ineligible and duplicate requests, and continues after failure', async () => {
    const { service, apply, settle, check, row, snapshots } = setup()
    await check()
    let release!: () => void
    apply.mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          release = () => reject(new Error('secret output'))
        })
    )
    const command = { type: 'update', providerIds: ['one', 'two', 'missing'] } as const
    service.execute(command)
    service.execute(command)
    await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
    expect(row('two').phase).toBe('queued')
    release()
    await settle()
    expect(apply.mock.calls.map((call) => call[0])).toEqual(['one', 'two'])
    expect(row()).toMatchObject({ action: 'update', error: 'failed' })
    expect(row('two')).toMatchObject({ version: '2.1.0', action: null, error: null })
    expect(JSON.stringify(snapshots)).not.toContain('secret')
    service.execute({ type: 'update', providerIds: ['one'] })
    await settle()
    expect(row()).toMatchObject({ version: '2.1.0', action: null, error: null })
  })

  it('rechecks after install and never accepts exit code alone as success', async () => {
    const { service, apply, row, settle, check } = setup()
    await check()
    apply.mockResolvedValueOnce(undefined)
    const command = { type: 'install', providerIds: ['missing'] } as const
    service.execute(command)
    await settle()
    expect(row('missing')).toMatchObject({
      status: 'missing',
      action: 'install',
      error: 'unchanged'
    })
    service.execute(command)
    await settle()
    expect(row('missing')).toMatchObject({ status: 'installed', version: '2.1.0', action: null })
  })

  it('keeps local detection when offline and never downgrades or acts on an unknown source', async () => {
    const { service, check, latest, row, apply, versions, settle } = setup()
    latest.mockRejectedValueOnce(new Error('offline'))
    versions.set('two', '2026.2.1')
    await check()
    expect(row()).toMatchObject({
      status: 'installed',
      version: '1.0.9',
      latest: null,
      action: null
    })
    expect(row('two').action).toBeNull()
    service.execute({ type: 'update', providerIds: ['one', 'two', 'unknown'] })
    await settle()
    expect(apply).not.toHaveBeenCalled()
  })

  it('refuses an override introduced after detection and respects PATH overrides even for missing tools', async () => {
    const { preferences, service, apply, check, row, settle } = setup()
    await check()
    preferences.mockResolvedValue({
      ...defaultAgentProviderPreferences,
      providerOverrides: {
        one: { executable: '/local/bin/custom', argumentsText: '', environment: {} },
        missing: { argumentsText: '', environment: { Path: '/local/bin' } }
      }
    })
    service.execute({ type: 'install', providerIds: ['missing'] })
    service.execute({ type: 'update', providerIds: ['one'] })
    await settle()
    expect(apply).not.toHaveBeenCalled()
    expect(row('missing')).toMatchObject({ source: 'custom', action: null })
    expect(row()).toMatchObject({ source: 'custom', action: null })
  })

  it('skips a replacement executable at the same version without leaking its path', async () => {
    const { local, check, service, apply, settle, snapshots } = setup()
    await check()
    local.mockResolvedValue({ source: 'npm', version: null, location: 'other-workspace' })
    service.execute({ type: 'update', providerIds: ['one'] })
    await settle()
    expect(apply).not.toHaveBeenCalled()
    expect(JSON.stringify(snapshots)).not.toContain('other-workspace')
  })

  it('shares successful release checks for an hour but retries offline lookups sooner', async () => {
    const { check, latest } = setup()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
    try {
      latest.mockRejectedValueOnce(new Error('offline'))
      await check()
      expect(latest).toHaveBeenCalledTimes(2)
      clock.mockReturnValue(62000)
      await check()
      expect(latest).toHaveBeenCalledTimes(2)
      clock.mockReturnValue(123000)
      await check()
      expect(latest).toHaveBeenCalledTimes(3)
      clock.mockReturnValue(3724000)
      await check()
      expect(latest).toHaveBeenCalledTimes(5)
    } finally {
      clock.mockRestore()
    }
  })

  it('drops queued work and interrupts running commands at shutdown', async () => {
    const { service, apply, check } = setup()
    await check()
    apply.mockImplementationOnce(
      (...args: unknown[]) =>
        new Promise((_, reject) => {
          const signal = args.at(-1) as AbortSignal
          signal.addEventListener('abort', () => reject(new Error('aborted')))
        })
    )
    service.execute({ type: 'update', providerIds: ['one', 'two'] })
    await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
    await service.dispose()
    expect(apply).toHaveBeenCalledTimes(1)
  })
})
