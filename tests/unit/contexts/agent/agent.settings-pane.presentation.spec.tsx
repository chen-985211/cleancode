import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'

import { AgentProviderStateProvider } from '../../../../src/contexts/agent/presentation/components/AgentProviderStateProvider'
import { AgentSettingsPane } from '../../../../src/contexts/agent/presentation/components/AgentSettingsPane'
import type { AgentProviderDescriptor } from '../../../../src/contexts/agent/application/ports/AgentProviderContribution'
import type { AgentProviderPreferencesSnapshot } from '../../../../src/contexts/agent/domain/aggregates/AgentProviderPreferences'
import { createRuntimeApi } from '../../../fixtures/presentation/appShellFixtures'

const codex = {
  ...createProvider('codex', 'Codex'),
  launch: { executable: 'codex', defaultArguments: [], defaultEnvironment: {} }
}
const claude = createProvider('claude-code', 'Claude Code')
const openCode = createProvider('opencode', 'OpenCode', 'https://opencode.ai/docs/cli/')

describe('Agent settings pane', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        inspectAgentProvider: vi.fn(async ({ providerId }) =>
          providerId === 'opencode'
            ? {
                providerId,
                reason: 'not_found',
                status: 'missing',
                version: null
              }
            : {
                providerId,
                status: 'installed',
                version: 'hidden-version'
              }
        ),
        listAgentProviders: vi.fn(async () => [codex, claude, openCode])
      })
    })
  })

  afterEach(() => Reflect.deleteProperty(window, 'cleancode'))

  it('keeps the original permission labels and switches between the two saved modes', async () => {
    render(<AgentSettingsHarness />)
    await screen.findByRole('button', { name: '重新检测' })
    expect(screen.queryByText('检查 Agent 为什么无法启动')).not.toBeInTheDocument()
    const defaults = screen.getByRole('region', { name: 'Agent 默认设置' })
    expect(defaults).not.toHaveTextContent('下次启动时生效')
    const permissions = within(defaults).getByRole('group', { name: '智能体权限' })
    expect(
      within(permissions)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Yolo', '手动'])
    const manual = within(permissions).getByRole('button', { name: '手动' })
    fireEvent.click(manual)
    await waitFor(() => expect(manual).toHaveAttribute('aria-pressed', 'true'))
    const indicator = permissions.querySelector('.agent-settings-segmented__selection')
    expect(indicator).toHaveAttribute('data-selection-motion-target', 'manual')
    fireEvent.click(within(permissions).getByRole('button', { name: 'Yolo' }))
    await waitFor(() => expect(indicator).toHaveAttribute('data-selection-motion-target', 'yolo'))
  })

  it('keeps the launch editor and its draft when refreshing the installed list', async () => {
    render(<AgentSettingsHarness />)
    const editor = await screen.findByRole('button', { name: '编辑 Codex 启动配置' })
    expect(screen.queryByText('codex')).toBeNull()
    fireEvent.click(editor)
    expect(screen.getByText('codex')).toBeVisible()
    const command = screen.getByRole('textbox', { name: '命令' })
    fireEvent.change(command, { target: { value: 'local-command' } })
    const refresh = screen.getByRole('button', { name: '重新检测' })
    const inspect = vi.mocked(window.cleancode!.inspectAgentProvider)
    let finish!: () => void
    inspect.mockImplementationOnce(
      ({ providerId }) =>
        new Promise((resolve) => {
          finish = () => resolve({ providerId, status: 'installed', version: 'test' })
        })
    )
    fireEvent.click(refresh)
    expect(refresh).toBeDisabled()
    expect(command).toBeInTheDocument()
    await act(async () => finish())
    expect(refresh).toBeEnabled()
    expect(screen.getByRole('textbox', { name: '命令' })).toHaveValue('local-command')
  })

  it('ignores the initial check if a manual refresh finishes first', async () => {
    const inspect = vi.mocked(window.cleancode!.inspectAgentProvider)
    let finish!: () => void
    inspect.mockImplementationOnce(
      ({ providerId }) =>
        new Promise((resolve) => {
          finish = () =>
            resolve({ providerId, status: 'missing', reason: 'not_found', version: null })
        })
    )
    render(<AgentSettingsHarness />)
    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(3))
    fireEvent.click(screen.getByRole('button', { name: '重新检测' }))
    await waitFor(() => expect(screen.getAllByText('启用')).toHaveLength(2))
    await act(async () => finish())
    expect(screen.getAllByText('启用')).toHaveLength(2)
  })

  it('discloses additional Providers without losing launch drafts, default selection or install links', async () => {
    const extra: AgentProviderDescriptor = {
      ...createProvider('extra', 'Extra'),
      catalogGroup: 'additional',
      launch: { executable: 'extra-cli', defaultArguments: [], defaultEnvironment: {} }
    }
    vi.mocked(window.cleancode!.listAgentProviders).mockResolvedValue([
      codex,
      extra,
      { ...openCode, catalogGroup: 'additional' }
    ])
    render(<AgentSettingsHarness />)

    const toggle = await screen.findByRole('button', { name: /更多 Agent/ })
    expect(toggle).toHaveAttribute('data-setting', 'settings.agents.more')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveTextContent('2')
    expect(await screen.findByRole('button', { name: '编辑 Codex 启动配置' })).toBeVisible()
    expect(screen.queryByRole('button', { name: '编辑 Extra 启动配置' })).toBeNull()
    expect(screen.queryByRole('link', { name: '打开 OpenCode 文档' })).toBeNull()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: '打开 OpenCode 文档' })).toBeVisible()
    const extraRow = screen.getByText('Extra').closest('article')!
    fireEvent.click(within(extraRow).getByRole('button', { name: '设为默认' }))
    await waitFor(() => expect(extraRow).toHaveAttribute('data-default', 'true'))
    fireEvent.click(screen.getByRole('button', { name: '编辑 Extra 启动配置' }))
    const command = screen.getByRole('textbox', { name: '命令' })
    fireEvent.change(command, { target: { value: 'draft-cli' } })
    fireEvent.click(toggle)
    expect(command).not.toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '重新检测' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '重新检测' })).toBeEnabled())
    fireEvent.click(toggle)
    expect(screen.getByRole('textbox', { name: '命令' })).toHaveValue('draft-cli')
    expect(extraRow).toHaveAttribute('data-default', 'true')
  })

  it('shows the primary catalog, changes the default, and guides missing Providers', async () => {
    render(<AgentSettingsHarness />)

    await waitFor(() => expect(screen.getAllByText('启用')).toHaveLength(2))
    expect(screen.getByText('Codex')).toBeVisible()
    expect(screen.getByText('已安装')).toBeVisible()
    expect(screen.getByText('可安装')).toBeVisible()
    expect(await screen.findByText('未安装')).toBeVisible()
    expect(screen.queryByText('hidden-version')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '打开 OpenCode 文档' })).toHaveAttribute(
      'href',
      'https://opencode.ai/docs/cli/'
    )
    expect(screen.getByRole('button', { name: 'Yolo' })).toHaveAttribute('aria-pressed', 'true')
    const permissionSelection = document.querySelector('.agent-settings-segmented__selection')
    expect(permissionSelection).toHaveAttribute('data-selection-motion-target', 'yolo')
    expect(
      screen.queryByRole('switch', { name: '新 Agent 默认启用 CleanCode MCP' })
    ).not.toBeInTheDocument()
    expect(screen.queryByText('选择默认 Agent，并检查本机可用的 CLI。')).not.toBeInTheDocument()
    expect(
      screen.queryByText('Yolo 会在启动时加入该 Agent 支持的免确认参数。')
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText('只影响之后新建的 Agent，不会改动已有 Agent。')
    ).not.toBeInTheDocument()

    const claudeRow = screen.getByText('Claude Code').closest('.agent-settings-row')!
    const codexRow = screen.getByText('Codex').closest('.agent-settings-row')!
    expect(codexRow).toHaveAttribute('data-selection-motion-state', 'open')
    expect((codexRow as HTMLElement).style.getPropertyValue('--cc-selection-motion-progress')).toBe(
      '1'
    )
    expect(within(codexRow as HTMLElement).getByRole('switch')).toHaveAttribute(
      'data-selection-motion-state',
      'open'
    )
    fireEvent.click(within(claudeRow as HTMLElement).getByRole('button', { name: '设为默认' }))
    await waitFor(() => expect(claudeRow).toHaveAttribute('data-default', 'true'))
    expect(within(claudeRow as HTMLElement).getByRole('button', { name: '默认' })).toBeDisabled()
  })
})

function AgentSettingsHarness() {
  const [preferences, setPreferences] = useState<AgentProviderPreferencesSnapshot>({
    defaultCleancodeMcpEnabled: true,
    mcpToolCategories: { canvas: true, collaboration: true, todo: true },
    defaultProviderId: 'codex',
    disabledProviderIds: [],
    permissionMode: 'yolo',
    providerOverrides: {},
    version: 1
  })
  return (
    <AgentProviderStateProvider>
      <AgentSettingsPane
        defaultProviderId={preferences.defaultProviderId}
        preferences={preferences}
        onPreferencesChange={(command) =>
          setPreferences((current) => ({
            ...current,
            ...command,
            mcpToolCategories: { ...current.mcpToolCategories, ...command.mcpToolCategories },
            disabledProviderIds: [...(command.disabledProviderIds ?? current.disabledProviderIds)],
            providerOverrides: {
              ...(command.providerOverrides ?? current.providerOverrides)
            },
            version: 1
          }))
        }
        onRefresh={vi.fn()}
      />
    </AgentProviderStateProvider>
  )
}

function createProvider(
  id: string,
  displayName: string,
  documentationUrl?: string
): AgentProviderDescriptor {
  return {
    capabilities: {
      activityTracking: false,
      cleancodeMcp: false,
      launchInstructions: false,
      resume: false,
      sessionIdentityCapture: false,
      sessionRefCodec: false
    },
    displayName,
    ...(documentationUrl ? { documentationUrl } : undefined),
    icon: {
      paths: [{ d: 'M2 2H22V22H2Z' }],
      viewBox: '0 0 24 24'
    },
    id
  }
}
