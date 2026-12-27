import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { AgentMaintenanceSnapshot } from '../../../../src/contexts/agent/application/dto/AgentMaintenance'
import { ManageAgentProvidersUseCase } from '../../../../src/contexts/agent/application/use-cases/ManageAgentProvidersUseCase'
import { defaultAgentProviderPreferences } from '../../../../src/contexts/agent/application/dto/AgentProviderPreferencesDefaults'
import { AgentProviderPreferences } from '../../../../src/contexts/agent/domain/aggregates/AgentProviderPreferences'
import { useAgentProviderPreferences } from '../../../../src/contexts/agent/presentation/view-models/useAgentProviderPreferences'
import { AgentProviderStateProvider } from '../../../../src/contexts/agent/presentation/components/AgentProviderStateProvider'
import { useAgentCreationProviders } from '../../../../src/contexts/agent/presentation/view-models/useAgentCreationProviders'
import { createRuntimeApi } from '../../../fixtures/presentation/appShellFixtures'
import { SettingsHarness } from '../../../fixtures/presentation/SettingsHarness'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('recovers the shared preferences on settings entry and allows retry from either pane', async () => {
  vi.stubGlobal('cleancode', createRuntimeApi())
  const read = vi.mocked(window.cleancode!.getAgentProviderPreferences)
  read
    .mockRejectedValueOnce(new Error('startup'))
    .mockRejectedValueOnce(new Error('open'))
    .mockRejectedValueOnce(new Error('retry'))
  function PreferencesHarness() {
    const { agentProviderPreferences } = useAgentCreationProviders()
    return (
      <AgentProviderStateProvider>
        <SettingsHarness agentPreferences={agentProviderPreferences} />
      </AgentProviderStateProvider>
    )
  }
  await act(async () => {
    render(<PreferencesHarness />)
  })
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  click('设置')
  click('Agent')
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  click('重试')
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3))
  click('CleanCode MCP')
  expect(screen.getAllByRole('switch')[0]).toBeDisabled()
  click('重试')
  await waitFor(() => expect(screen.getAllByRole('switch')[0]).toBeEnabled())
  click('返回工作区')
  click('设置')
  click('Agent')
  expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  expect(read).toHaveBeenCalledTimes(4)
  expect(window.cleancode!.discoverCreatableAgentProviders).toHaveBeenCalledOnce()
})

it('keeps confirmed MCP choices on failed save and reload, sharing a single retry', async () => {
  const confirmed = {
    ...AgentProviderPreferences.create().toSnapshot(),
    defaultCleancodeMcpEnabled: false,
    disabledProviderIds: ['custom']
  }
  const read = vi.fn(async () => confirmed)
  vi.stubGlobal('cleancode', {
    getAgentProviderPreferences: read,
    updateAgentProviderPreferences: vi.fn().mockRejectedValue(new Error('write'))
  })
  const { result } = renderHook(() => useAgentProviderPreferences())
  await waitFor(() => expect(result.current.state.status).toBe('ready'))
  read.mockRejectedValueOnce(new Error('read'))
  await act(async () => {
    await expect(result.current.update({ defaultCleancodeMcpEnabled: true })).rejects.toThrow(
      'write'
    )
  })
  expect(result.current.state.status).toBe('unavailable')
  expect(result.current.state.preferences).toEqual(confirmed)
  await act(async () => {
    await Promise.all([result.current.refresh(), result.current.refresh()])
  })
  expect(read).toHaveBeenCalledTimes(3)
  expect(result.current.state.status).toBe('ready')
})

it('syncs the creation menu and default on external CLI changes without refreshing for versions', async () => {
  let publish!: (snapshot: AgentMaintenanceSnapshot) => void
  vi.stubGlobal('cleancode', {
    ...createRuntimeApi(),
    onAgentMaintenanceChanged: (listener: typeof publish) => {
      publish = listener
    }
  })
  const discover = vi.mocked(window.cleancode!.discoverCreatableAgentProviders)
  const providers = await discover()
  let installed = false
  discover.mockClear().mockImplementation(async () => (installed ? providers : []))
  const service = new ManageAgentProvidersUseCase({
    providers: [{ id: 'codex', executable: 'codex' }],
    inspect: async (providerId) =>
      installed
        ? { providerId, status: 'installed', version: '1.0.0' }
        : { providerId, status: 'missing', version: null, reason: 'not_found' },
    preferences: async () => defaultAgentProviderPreferences,
    packages: {
      local: async () => ({ source: 'npm', version: '1.0.0' }),
      latest: async () => '2.0.0',
      apply: vi.fn()
    },
    publish: (snapshot) => publish(snapshot)
  })
  const clock = vi.spyOn(Date, 'now')
  try {
    const { result } = renderHook(useAgentCreationProviders)
    await waitFor(() => expect(result.current.creatableAgentProviders.state.status).toBe('ready'))
    expect(result.current.effectiveAgentProviderId).toBeNull()
    let now = Date.now()
    for (const available of [true, true, false]) {
      installed = available
      now += 61_000
      clock.mockReturnValue(now)
      await act(async () => {
        service.execute({ type: 'check' })
      })
      expect(result.current.effectiveAgentProviderId).toBe(available ? 'codex' : null)
      expect(result.current.enabledCreatableAgentProviders).toHaveLength(available ? 1 : 0)
      expect(result.current.creatableAgentProviders.state.status).toBe('ready')
    }
    expect(discover).toHaveBeenCalledTimes(3)
    expect(discover).toHaveBeenLastCalledWith(undefined)
  } finally {
    clock.mockRestore()
    await service.dispose()
  }
})
