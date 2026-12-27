import { defaultAgentProviderPreferences } from '../../../../src/contexts/agent/application/dto/AgentProviderPreferencesDefaults'
import { NodeAgentPackages } from '../../../../src/contexts/agent/infrastructure/providers/maintenance/NodeAgentPackages'
import { NodeAgentProviderShellPathHydrator } from '../../../../src/contexts/agent/infrastructure/providers/shared/NodeAgentProviderShellPathHydrator'
import { createAgentProviderRuntime } from '../../../../src/platform/electron-main/createAgentProviderRuntime'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

it('shares local startup probes with maintenance but rechecks on request and around installs', async () => {
  const runtime = createAgentProviderRuntime('/unused')
  const maintenance = runtime.agentMaintenance
  const versions = new Map([['codex', '1.0.0']])
  const check = () => maintenance.execute({ type: 'check' }).items
  const settle = () =>
    vi.waitFor(() => expect(check().every((item) => item.phase === 'idle')).toBe(true))
  try {
    vi.spyOn(runtime.agentProviderPreferencesRepository, 'load').mockResolvedValue(
      defaultAgentProviderPreferences
    )
    const prepare = vi
      .spyOn(NodeAgentProviderShellPathHydrator.prototype, 'prepare')
      .mockResolvedValue()
    const probe = vi
      .spyOn(runtime.agentProviderRegistry, 'inspect')
      .mockImplementation(async (providerId) => {
        const version = versions.get(providerId)
        return version
          ? { providerId, status: 'installed', version }
          : { providerId, status: 'missing', reason: 'not_found', version: null }
      })
    const local = vi
      .spyOn(NodeAgentPackages.prototype, 'local')
      .mockResolvedValue({ source: 'npm', version: null })
    const latest = vi.spyOn(NodeAgentPackages.prototype, 'latest').mockResolvedValue('2.0.0')
    vi.spyOn(NodeAgentPackages.prototype, 'apply').mockImplementation(async (id) => {
      versions.set(id, '2.0.0')
    })

    const startup = await runtime.discoverCreatableAgentProvidersUseCase.execute()
    expect(startup.map(({ descriptor }) => descriptor.id)).toEqual(['codex'])
    expect(local).not.toHaveBeenCalled()
    expect(latest).not.toHaveBeenCalled()
    await settle()
    expect(prepare).toHaveBeenCalledOnce()
    expect(probe).toHaveBeenCalledTimes(maintenance.providerIds.length)
    expect(check()).toContainEqual(
      expect.objectContaining({ providerId: 'codex', action: 'update' })
    )
    expect(check()).toContainEqual(
      expect.objectContaining({ providerId: 'opencode', action: 'install' })
    )

    probe.mockClear()
    maintenance.execute({ type: 'refresh' })
    await settle()
    expect(probe).toHaveBeenCalledTimes(maintenance.providerIds.length)
    probe.mockClear()
    maintenance.execute({ type: 'install', providerIds: ['opencode'] })
    await settle()
    expect(probe.mock.calls).toEqual([['opencode'], ['opencode']])
    expect(check()).toContainEqual(
      expect.objectContaining({ providerId: 'opencode', status: 'installed', version: '2.0.0' })
    )
  } finally {
    await runtime.stopProviderProbes()
    vi.restoreAllMocks()
  }
})
