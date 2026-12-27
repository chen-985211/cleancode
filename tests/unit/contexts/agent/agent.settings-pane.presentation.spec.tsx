import { ManageAgentProvidersUseCase } from '../../../../src/contexts/agent/application/use-cases/ManageAgentProvidersUseCase'
import { defaultAgentProviderPreferences } from '../../../../src/contexts/agent/application/dto/AgentProviderPreferencesDefaults'
import type {
  AgentMaintenanceCommand,
  AgentMaintenanceSnapshot
} from '../../../../src/contexts/agent/application/dto/AgentMaintenance'
import type { AgentPackageLocal } from '../../../../src/contexts/agent/application/ports/AgentPackages'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { AgentProviderStateProvider } from '../../../../src/contexts/agent/presentation/components/AgentProviderStateProvider'
import { AgentSettingsPane } from '../../../../src/contexts/agent/presentation/components/AgentSettingsPane'
import type { AgentProviderDescriptor } from '../../../../src/contexts/agent/application/ports/AgentProviderContribution'
import { useAgentCreationProviders } from '../../../../src/contexts/agent/presentation/view-models/useAgentCreationProviders'
import { AgentProviderPreferences } from '../../../../src/contexts/agent/domain/aggregates/AgentProviderPreferences'
import { createRuntimeApi } from '../../../fixtures/presentation/appShellFixtures'
import { SettingsHarness } from '../../../fixtures/presentation/SettingsHarness'

const codex = {
  ...createProvider('codex', 'Codex', 'https://developers.openai.com/codex/'),
  launch: { executable: 'codex', defaultArguments: [], defaultEnvironment: {} }
}
const claude = {
  ...createProvider('claude-code', 'Claude Code'),
  icon: { viewBox: '0 0 24 24', paths: [{ d: 'M12 0L24 24H0Z' }] }
}
const openCode = createProvider('opencode', 'OpenCode', 'https://opencode.ai/docs/cli/')

describe('Agent settings pane', () => {
  let service: ManageAgentProvidersUseCase
  const local = vi.fn(async (): Promise<AgentPackageLocal> => ({ source: 'manual', version: null }))
  const apply = vi.fn<(id: string) => Promise<void>>(async () => {})
  const listeners = new Set<(s: AgentMaintenanceSnapshot) => void>()
  beforeEach(() => {
    local.mockReset()
    apply.mockReset()
    let preferences = AgentProviderPreferences.restore({
      ...defaultAgentProviderPreferences,
      defaultProviderId: codex.id
    }).toSnapshot()
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        getAgentProviderPreferences: vi.fn(async () => preferences),
        updateAgentProviderPreferences: vi.fn(async (command) => {
          preferences = AgentProviderPreferences.restore({
            ...preferences,
            ...command
          }).toSnapshot()
          return preferences
        }),
        discoverCreatableAgentProviders: vi.fn(async () =>
          [codex, claude].map((descriptor) => ({
            descriptor,
            availability: { providerId: descriptor.id, status: 'installed', version: '1' }
          }))
        ),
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
    service = new ManageAgentProvidersUseCase({
      providers: [codex, claude, openCode].map(({ id }) => ({ id, executable: id })),
      inspect: (providerId) => window.cleancode!.inspectAgentProvider({ providerId }),
      preferences: async () => defaultAgentProviderPreferences,
      packages: { local, apply, latest: async () => '2.0.0' },
      publish: (snapshot) => listeners.forEach((listener) => listener(snapshot))
    })
    Object.assign(window.cleancode!, {
      manageAgentProviders: vi.fn(async (command: AgentMaintenanceCommand) =>
        service.execute(command)
      ),
      onAgentMaintenanceChanged: (listener: (s: AgentMaintenanceSnapshot) => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      }
    })
  })

  afterEach(async () => {
    listeners.clear()
    await service.dispose()
    Reflect.deleteProperty(window, 'cleancode')
  })

  it('warms the list on opening settings and reuses it when switching pages or reopening', async () => {
    local.mockResolvedValue({ source: 'npm', version: '1.0.0' })
    const view = render(
      <AgentProviderStateProvider>
        <SettingsHarness />
      </AgentProviderStateProvider>
    )
    const button = (name: string) => screen.getByRole('button', { name })
    const api = window.cleancode!
    expect(api.manageAgentProviders).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(button('设置'))
    })
    expect(api.manageAgentProviders).toHaveBeenCalledWith({ type: 'check' })
    expect(api.listAgentProviders).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('article', { name: 'Codex' })).toBeNull()
    for (const leave of ['通用', '返回工作区']) {
      fireEvent.click(button('Agent'))
      expect(screen.getByRole('heading', { name: /已安装\s*2/ })).toBeVisible()
      expect(screen.getByRole('heading', { name: /未安装\s*1/ })).toBeVisible()
      expect(button('更新 Codex')).toBeEnabled()
      expect(document.querySelector('.agent-settings-spinner')).toBeNull()
      expect(screen.queryByText('正在检测')).toBeNull()
      fireEvent.click(button(leave))
    }
    fireEvent.click(button('设置'))
    fireEvent.click(button('Agent'))
    expect(button('安装 OpenCode')).toBeEnabled()
    expect(api.manageAgentProviders).toHaveBeenCalledTimes(1)
    view.unmount()
    expect(listeners.size).toBe(0)
  })

  it('retains discovered rows during a retry and restores a failed catalog', async () => {
    const api = window.cleancode!
    vi.mocked(api.listAgentProviders).mockRejectedValueOnce(new Error('offline'))
    vi.mocked(api.getAgentProviderPreferences).mockResolvedValueOnce({
      ...defaultAgentProviderPreferences,
      defaultProviderId: codex.id,
      disabledProviderIds: [claude.id]
    })
    render(<AgentSettingsHarness withDiscovery />)
    expect(await screen.findByRole('alert')).toHaveTextContent('无法加载完整列表')
    const row = screen.getByRole('article', { name: 'Codex' })
    expect(screen.getByRole('article', { name: 'Claude Code' })).toHaveTextContent('已停用')
    const selector = screen.getByRole('button', { name: '默认 Agent' })
    fireEvent.click(selector)
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(1)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })

    fireEvent.click(screen.getByRole('button', { name: '重新检测' }))
    expect(row).toBeVisible()
    expect(selector).toHaveTextContent('Codex')
    expect(await screen.findByRole('heading', { name: /未安装\s*1/ })).toBeVisible()
    expect(api.listAgentProviders).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('article', { name: 'Codex' })).toBe(row)
  })

  it('only replaces a discovered row once its own check resolves, including a timeout', async () => {
    let timeout!: () => void
    const inspect = vi.mocked(window.cleancode!.inspectAgentProvider)
    inspect.mockImplementationOnce(async ({ providerId }) => {
      await new Promise<void>((resolve) => {
        timeout = resolve
      })
      return { providerId, status: 'temporarily_unavailable', reason: 'timed_out', version: null }
    })
    render(<AgentSettingsHarness withDiscovery />)
    await screen.findByRole('heading', { name: /未安装\s*1/ })
    expect(screen.getByRole('heading', { name: /已安装\s*2/ })).toBeVisible()
    expect(screen.getByRole('button', { name: '配置 Codex' })).toBeEnabled()
    expect(screen.queryByText('正在检测')).toBeNull()
    await act(async () => timeout())
    expect(screen.getByText('检测超时')).toBeVisible()
    expect(screen.getByRole('heading', { name: /已安装\s*1/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: '配置 Codex' })).toBeNull()
  })

  it('checks again after the navigation cooldown and keeps the last result on failure', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
    try {
      const view = render(<AgentSettingsHarness />)
      await screen.findByRole('article', { name: 'Codex' })
      view.rerender(<AgentSettingsHarness hidden />)
      const manage = vi.mocked(window.cleancode!.manageAgentProviders)
      manage.mockRejectedValueOnce(new Error('offline'))
      clock.mockReturnValue(30_000)
      view.rerender(<AgentSettingsHarness />)
      expect(screen.getByRole('article', { name: 'Codex' })).toBeVisible()
      expect(await screen.findByRole('alert')).toBeVisible()
      expect(manage).toHaveBeenCalledTimes(2)
      expect(screen.getByRole('heading', { name: /未安装\s*1/ })).toBeVisible()
      view.rerender(<AgentSettingsHarness hidden />)
      await act(async () => {
        view.rerender(<AgentSettingsHarness />)
      })
      expect(manage).toHaveBeenCalledTimes(3)
      expect(screen.queryByRole('alert')).toBeNull()
      expect(document.querySelector('.agent-settings-spinner')).toBeNull()
    } finally {
      clock.mockRestore()
    }
  })

  it('keeps the last versions visible during silent checks and accepts results while away', async () => {
    local.mockResolvedValue({ source: 'npm', version: '1.0.0' })
    const view = render(<AgentSettingsHarness />)
    await screen.findByRole('button', { name: '全部更新' })
    view.rerender(<AgentSettingsHarness hidden />)
    let finish!: () => void
    local.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ source: 'npm', version: '2.0.0' })
        })
    )
    await act(async () => {
      service.execute({ type: 'refresh' })
    })
    view.rerender(<AgentSettingsHarness />)
    const row = within(screen.getByRole('article', { name: 'Codex' }))
    expect(row.getByText('1.0.0')).toBeVisible()
    expect(row.getByText('2.0.0')).toBeVisible()
    expect(row.getByRole('button', { name: '更新 Codex' })).toBeDisabled()
    expect(document.querySelector('.agent-settings-spinner')).toBeNull()
    expect(screen.getByRole('button', { name: '全部更新' })).toBeDisabled()
    view.rerender(<AgentSettingsHarness hidden />)
    await act(async () => finish())
    view.rerender(<AgentSettingsHarness />)
    expect(screen.getByLabelText('已是最新版本')).toBeVisible()
    expect(screen.queryByRole('button', { name: '更新 Codex' })).toBeNull()
  })

  it('shows versions, queues only installed updates, and keeps progress across a remount', async () => {
    local.mockResolvedValue({ source: 'npm', version: '1.0.0' })
    let finish!: () => void
    apply.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    const view = render(<AgentSettingsHarness />)
    const all = await screen.findByRole('button', { name: '全部更新' })
    expect(screen.getByRole('button', { name: '更新 Codex' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '安装 OpenCode' })).toBeEnabled()
    expect(screen.getAllByText('1.0.0')).toHaveLength(2)
    fireEvent.click(all)
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
    expect(screen.getByText('排队中')).toBeVisible()
    view.unmount()
    expect(listeners.size).toBe(0)
    render(<AgentSettingsHarness />)
    expect(await screen.findByText('更新中')).toBeVisible()
    local.mockResolvedValueOnce({ source: 'npm', version: '2.0.0' })
    apply.mockImplementationOnce(async () => {
      local.mockResolvedValueOnce({ source: 'npm', version: '2.0.0' })
    })
    await act(async () => finish())
    await waitFor(() => expect(screen.getAllByLabelText('已是最新版本')).toHaveLength(2))
    expect(apply.mock.calls.map(([id]) => id)).toEqual(['codex', 'claude-code'])
    expect(screen.queryByText('全部更新')).toBeNull()
  })

  it('keeps the missing group on failure and moves the row only after successful verification', async () => {
    local.mockResolvedValue({ source: 'npm', version: null })
    apply.mockRejectedValueOnce(new Error('private')).mockImplementationOnce(async () => {
      vi.mocked(window.cleancode!.inspectAgentProvider).mockImplementation(
        async ({ providerId }) => ({ providerId, status: 'installed', version: '2.0.0' })
      )
    })
    render(<AgentSettingsHarness />)
    fireEvent.click(await screen.findByRole('button', { name: '安装 OpenCode' }))
    const retry = await screen.findByRole('button', { name: '重试安装 OpenCode' })
    expect(screen.getByRole('heading', { name: /未安装\s*1/ })).toBeVisible()
    expect(screen.queryByText('private')).toBeNull()
    fireEvent.click(retry)
    expect(await screen.findByRole('heading', { name: /已安装\s*3/ })).toBeVisible()
  })

  it('ignores an older IPC response if a newer event has already arrived', async () => {
    let finish!: () => void
    vi.mocked(window.cleancode!.manageAgentProviders).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ revision: 0, items: [] })
        })
    )
    render(<AgentSettingsHarness />)
    await waitFor(() => expect(window.cleancode!.manageAgentProviders).toHaveBeenCalled())
    await act(async () => {
      service.execute({ type: 'refresh' })
    })
    expect(await screen.findByText('OpenCode')).toBeVisible()
    await act(async () => finish())
    expect(screen.getByText('OpenCode')).toBeVisible()
  })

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
    expect(indicator).toHaveClass('selection-motion-indicator')
    expect(indicator).toHaveAttribute('data-selection-motion-target', 'manual')
    fireEvent.click(within(permissions).getByRole('button', { name: 'Yolo' }))
    await waitFor(() => expect(indicator).toHaveAttribute('data-selection-motion-target', 'yolo'))
  })

  it('opens a keyboard accessible action menu and discards unsaved launch edits on Escape', async () => {
    render(<AgentSettingsHarness />)
    const trigger = await screen.findByRole('button', { name: '配置 Codex' })
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    fireEvent.keyDown(trigger, { key: 'ArrowUp' })
    const docs = screen.getByRole('menuitem', { name: '官方文档' })
    expect(docs).toHaveAttribute('href', codex.documentationUrl)
    expect(docs).toHaveFocus()
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.keyDown(docs, { key: 'Escape' })
    expect(trigger).toHaveFocus()
    fireEvent.click(trigger, { detail: 1 })
    const menu = screen.getByRole('menu', { name: '配置 Codex' })
    expect(menu).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    const toggle = screen.getByRole('menuitemcheckbox', { name: '启用 Codex' })
    expect(toggle).toHaveFocus()
    fireEvent.keyDown(toggle, { key: 'ArrowDown' })
    const launch = screen.getByRole('menuitem', { name: /启动配置/ })
    expect(launch).toHaveFocus()
    fireEvent.keyDown(launch, { key: 'Enter' })
    expect(screen.queryByRole('menu')).toBeNull()
    const dialog = screen.getByRole('dialog', { name: 'Codex 启动配置' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    const command = within(dialog).getByRole('textbox', { name: '命令' })
    expect(command).toHaveFocus()
    fireEvent.change(command, { target: { value: 'discard-me' } })
    fireEvent.keyDown(command, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger).toHaveFocus()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /启动配置/ }))
    expect(screen.getByRole('textbox', { name: '命令' })).toHaveValue('codex')
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(window.cleancode!.updateAgentProviderPreferences).not.toHaveBeenCalled()
  })

  it('validates the launch draft, saves only on submit and allows cancelling a reset', async () => {
    render(<AgentSettingsHarness />)
    const trigger = await screen.findByRole('button', { name: '配置 Codex' })
    const edit = () => {
      fireEvent.click(trigger)
      fireEvent.click(screen.getByRole('menuitem', { name: /启动配置/ }))
      return within(screen.getByRole('dialog'))
    }
    const dialog = edit()
    const submit = dialog.getByRole('button', { name: '保存' })
    const environment = dialog.getByRole('textbox', { name: '环境变量' })
    fireEvent.change(dialog.getByLabelText('命令'), { target: { value: 'local-cli' } })
    fireEvent.change(dialog.getByLabelText('附加参数'), { target: { value: '--test' } })
    fireEvent.change(environment, { target: { value: 'invalid' } })
    fireEvent.click(submit)
    expect(dialog.getByRole('alert')).toHaveTextContent('NAME=value')
    const update = vi.mocked(window.cleancode!.updateAgentProviderPreferences)
    expect(update).not.toHaveBeenCalled()
    fireEvent.change(environment, { target: { value: 'KEY=value=1' } })
    update.mockRejectedValueOnce(new Error('private'))
    fireEvent.click(submit)
    await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('保存失败'))
    expect(environment).toHaveValue('KEY=value=1')
    fireEvent.click(submit)
    await waitFor(() => expect(trigger).toHaveFocus())
    expect(update).toHaveBeenLastCalledWith({
      providerOverrides: {
        codex: { executable: 'local-cli', argumentsText: '--test', environment: { KEY: 'value=1' } }
      }
    })
    const reset = edit()
    fireEvent.click(reset.getByRole('button', { name: '恢复默认' }))
    expect(reset.getByLabelText('命令')).toHaveValue('codex')
    fireEvent.click(reset.getByRole('button', { name: '取消' }))
    expect(update).toHaveBeenCalledTimes(2)
    const reopened = edit()
    expect(reopened.getByLabelText('命令')).toHaveValue('local-cli')
    fireEvent.click(reopened.getByRole('button', { name: '恢复默认' }))
    fireEvent.click(reopened.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(trigger).toHaveFocus())
    expect(update).toHaveBeenLastCalledWith({ providerOverrides: {} })
  })

  it('allows cancelling even when both saving and reloading preferences fail', async () => {
    render(<AgentSettingsHarness />)
    const trigger = await screen.findByRole('button', { name: '配置 Codex' })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /启动配置/ }))
    vi.mocked(window.cleancode!.updateAgentProviderPreferences).mockRejectedValueOnce(new Error())
    vi.mocked(window.cleancode!.getAgentProviderPreferences).mockRejectedValueOnce(new Error())
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败')
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('keeps the launch editor and its draft when refreshing the installed list', async () => {
    render(<AgentSettingsHarness />)
    const editor = await screen.findByRole('button', { name: '配置 Codex' })
    const refresh = screen.getByRole('button', { name: '重新检测' })
    fireEvent.click(editor)
    fireEvent.click(screen.getByRole('menuitem', { name: /启动配置/ }))
    const command = screen.getByRole('textbox', { name: '命令' })
    fireEvent.change(command, { target: { value: 'local-command' } })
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
    expect(refresh.querySelector('.agent-settings-spinner')).toBeInTheDocument()
    expect(command).toBeInTheDocument()
    await act(async () => finish())
    expect(refresh).toBeEnabled()
    expect(document.querySelector('.agent-settings-spinner')).toBeNull()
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
    expect(await screen.findByRole('heading', { name: /已安装\s*2/ })).toBeVisible()
    await act(async () => finish())
    expect(screen.getByRole('heading', { name: /已安装\s*2/ })).toBeVisible()
  })

  it('shows completed checks immediately without counting pending checks as missing', async () => {
    let finish!: () => void
    vi.mocked(window.cleancode!.inspectAgentProvider).mockImplementationOnce(
      ({ providerId }) =>
        new Promise((resolve) => {
          finish = () => resolve({ providerId, status: 'installed', version: 'test' })
        })
    )
    render(<AgentSettingsHarness />)
    expect(await screen.findByRole('button', { name: '配置 Claude Code' })).toBeVisible()
    expect(screen.getByRole('heading', { name: /已安装\s*1/ })).toBeVisible()
    expect(screen.getByRole('heading', { name: /未安装\s*1/ })).toBeVisible()
    expect(screen.getByText('正在检测')).toBeVisible()
    expect(document.querySelector('.agent-settings-spinner')).toBeNull()
    await act(async () => finish())
    expect(screen.getByRole('heading', { name: /已安装\s*2/ })).toBeVisible()
    expect(screen.queryByText('正在检测')).toBeNull()
  })

  it('counts outdated CLIs as installed and keeps timeouts out of both counts until retry', async () => {
    vi.mocked(window.cleancode!.inspectAgentProvider)
      .mockResolvedValueOnce({
        providerId: codex.id,
        status: 'temporarily_unavailable',
        reason: 'timed_out',
        version: null
      })
      .mockResolvedValueOnce({
        providerId: claude.id,
        status: 'upgrade_required',
        version: '1.0',
        minimumVersion: '2.0',
        installCommand: 'upgrade'
      })
    render(<AgentSettingsHarness />)
    expect(await screen.findByText('需要升级')).toBeVisible()
    expect(screen.getByRole('heading', { name: /已安装\s*1/ })).toBeVisible()
    expect(screen.getByRole('heading', { name: /未安装\s*1/ })).toBeVisible()
    expect(screen.getByText('检测超时')).toBeVisible()
    expect(screen.queryByRole('button', { name: /^配置 / })).toBeNull()
    expect(screen.getByRole('button', { name: '默认 Agent' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '重新检测' }))
    expect(await screen.findByRole('heading', { name: /已安装\s*2/ })).toBeVisible()
    expect(screen.queryByText('检测超时')).toBeNull()
  })

  it('does not claim everything is installed if a check failed', async () => {
    const inspect = vi.mocked(window.cleancode!.inspectAgentProvider)
    inspect.mockRejectedValueOnce(new Error('no response'))
    inspect.mockResolvedValueOnce({ providerId: claude.id, status: 'installed', version: '1' })
    inspect.mockResolvedValueOnce({ providerId: openCode.id, status: 'installed', version: '1' })
    render(<AgentSettingsHarness />)
    expect(await screen.findByText('检测不可用')).toBeVisible()
    expect(screen.getByRole('heading', { name: /未安装\s*0/ })).toBeVisible()
    expect(screen.queryByText('全部 Agent 均已安装')).toBeNull()
    inspect.mockImplementation(async ({ providerId }) => ({
      providerId,
      status: 'installed',
      version: '1'
    }))
    fireEvent.click(screen.getByRole('button', { name: '重新检测' }))
    expect(await screen.findByText('全部 Agent 均已安装')).toBeVisible()
    expect(screen.getByRole('heading', { name: /已安装\s*3/ })).toBeVisible()
    expect(screen.queryByText('检测不可用')).toBeNull()
  })

  it('groups the catalog by installation, changes the default, and guides missing Providers', async () => {
    render(<AgentSettingsHarness />)

    expect(await screen.findByRole('heading', { name: /已安装\s*2/ })).toBeVisible()
    expect(screen.getByRole('article', { name: 'Codex' })).toBeVisible()
    expect(screen.getByRole('heading', { name: /未安装\s*1/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /更多 Agent/ })).toBeNull()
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

    const selector = within(screen.getByRole('region', { name: 'Agent 默认设置' })).getByRole(
      'button',
      { name: '默认 Agent' }
    )
    expect(selector).toHaveTextContent('Codex')
    const icon = (element: HTMLElement) => element.querySelector('.agent-provider-icon path')
    expect(icon(selector)).toHaveAttribute('d', 'M2 2H22V22H2Z')
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: /设为默认|^默认$|^启用$/ })).toBeNull()
    const codexRow = screen.getByRole('article', { name: 'Codex' })
    const claudeRow = screen.getByRole('article', { name: 'Claude Code' })
    expect(within(codexRow).getByText('默认')).toBeVisible()
    fireEvent.click(selector)
    const options = screen.getAllByRole('menuitemradio')
    expect(options.map((option) => option.textContent)).toEqual(['Codex', 'Claude Code'])
    expect(icon(options[0])).toHaveAttribute('d', 'M2 2H22V22H2Z')
    expect(icon(options[1])).toHaveAttribute('d', 'M12 0L24 24H0Z')
    expect(options[0]).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Claude Code' }))
    await waitFor(() => expect(selector).toHaveTextContent('Claude Code'))
    expect(icon(selector)).toHaveAttribute('d', 'M12 0L24 24H0Z')
    expect(window.cleancode!.updateAgentProviderPreferences).toHaveBeenCalledWith({
      defaultProviderId: claude.id
    })
    expect(window.cleancode!.createWorkspaceAgent).not.toHaveBeenCalled()
    expect(within(codexRow).queryByText('默认')).toBeNull()
    expect(within(claudeRow).getByText('默认')).toBeVisible()
    expect(selector).toHaveFocus()
  })

  it('keeps disabled Agents installed and editable, and follows the new Agent menu fallback', async () => {
    local.mockResolvedValue({ source: 'npm', version: '1.0.0' })
    render(<AgentSettingsHarness />)
    const trigger = await screen.findByRole('button', { name: '配置 Codex' })
    const selector = screen.getByRole('button', { name: '默认 Agent' })
    fireEvent.click(trigger)
    expect(screen.getByText('启用')).toBeVisible()
    const toggle = screen.getByRole('menuitemcheckbox', { name: '启用 Codex' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(toggle.querySelector('.application-settings-switch')).toHaveAttribute(
      'data-selection-motion-state',
      'open'
    )
    fireEvent.click(toggle)
    await waitFor(() => expect(selector).toHaveTextContent('Claude Code'))
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(trigger)
    expect(screen.getByRole('menuitemcheckbox')).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('menuitem', { name: /启动配置/ })).toBeEnabled()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.getByRole('heading', { name: /已安装\s*2/ })).toBeVisible()
    expect(within(screen.getByRole('article', { name: 'Codex' })).getByText('已停用')).toBeVisible()
    expect(screen.getByRole('button', { name: '更新 Codex' })).toBeEnabled()
    fireEvent.click(selector)
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(1)
    expect(screen.getByRole('menuitemradio', { name: 'Claude Code' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(selector).toHaveFocus()

    // A descriptor without editable launch metadata must still have a way back into the menu.
    fireEvent.click(screen.getByRole('button', { name: '配置 Claude Code' }))
    expect(screen.queryByRole('menuitem', { name: /启动配置/ })).toBeNull()
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '启用 Claude Code' }))
    await waitFor(() => expect(selector).toBeDisabled())
    expect(selector).toHaveTextContent('暂无可用 Agent')
    expect(screen.queryByText('默认')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '配置 Claude Code' }))
    const other = screen.getByRole('menuitemcheckbox', { name: '启用 Claude Code' })
    await waitFor(() => expect(other).toBeEnabled())
    fireEvent.click(other)
    await waitFor(() => expect(selector).toHaveTextContent('Claude Code'))
    expect(selector).toBeEnabled()
    expect(screen.getAllByText('已停用')).toHaveLength(1)
  })

  it('does not silently replace an unavailable preferred Agent with another installed CLI', async () => {
    vi.mocked(window.cleancode!.inspectAgentProvider).mockResolvedValueOnce({
      providerId: codex.id,
      status: 'missing',
      reason: 'not_found',
      version: null
    })
    render(<AgentSettingsHarness />)
    await screen.findByRole('heading', { name: /未安装\s*2/ })
    const selector = screen.getByRole('button', { name: '默认 Agent' })
    expect(selector).toHaveTextContent('选择 Agent')
    expect(screen.queryByText('默认')).toBeNull()
    fireEvent.click(selector)
    expect(screen.queryByRole('menuitemradio', { name: 'Codex' })).toBeNull()
    expect(screen.getByRole('menuitemradio', { name: 'Claude Code' })).toHaveAttribute(
      'aria-checked',
      'false'
    )
    expect(window.cleancode!.updateAgentProviderPreferences).not.toHaveBeenCalled()
  })
})

function AgentSettingsHarness({
  hidden = false,
  withDiscovery = false
}: {
  readonly hidden?: boolean
  readonly withDiscovery?: boolean
}) {
  const { effectiveAgentProviderId, agentProviderPreferences, creatableAgentProviders } =
    useAgentCreationProviders()
  return (
    <AgentProviderStateProvider>
      {!hidden && (
        <AgentSettingsPane
          defaultProviderId={effectiveAgentProviderId}
          discoveredProviders={withDiscovery ? creatableAgentProviders.state.providers : undefined}
          preferences={agentProviderPreferences.state.preferences}
          preferencesStatus={agentProviderPreferences.state.status}
          onPreferencesChange={agentProviderPreferences.update}
          onRefresh={() => creatableAgentProviders.refresh(true)}
        />
      )}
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
