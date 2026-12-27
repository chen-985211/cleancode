import type {
  WorkspaceDefaults,
  WorkspaceDefaultsResolution
} from '../../../src/contexts/project/application/dto/WorkspaceInitializationDetails'
import { WorkspaceSettingsHarness } from '../../fixtures/presentation/WorkspaceSettingsHarness'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { WorkspaceDefaultsAutosave } from '../../../src/presentation/app-shell/coordinators/WorkspaceDefaultsAutosave'
import { WorkspaceDefaultsSettingsPane } from '../../../src/presentation/app-shell/coordinators/WorkspaceDefaultsSettingsPane'
import { createWorkbenchSnapshot } from '../../fixtures/presentation/appShellFixtures'

const button = (name: string) => screen.getByRole('button', { name })
const first = createWorkbenchSnapshot('/alpha', 'Alpha')
const second = createWorkbenchSnapshot('/beta', 'Beta')
const provider = { descriptor: { id: 'test-agent', displayName: 'Test Agent', icon: null } }
const defaults = { agents: [{ providerId: 'test-agent', count: 2 }], templates: [] }
const result = { defaults, removedTemplateIds: [] }

function fixture() {
  const api = {
    getWorkspaceDefaults: vi.fn<
      (input: { projectDirectory: string }) => Promise<WorkspaceDefaultsResolution>
    >(async () => result),
    listWorkspaceInitializations: vi.fn(
      async (): Promise<
        { initialization: { mode: string; id: string; branchName: string; stage: string } }[]
      > => []
    ),
    listBlockTemplates: vi.fn(
      async (): Promise<{ id: string; name: string; type: string }[]> => []
    ),
    discoverCreatableAgentProviders: vi.fn(async () => [provider]),
    getAgentProviderPreferences: vi.fn(async () => ({ disabledProviderIds: [] as string[] }))
  }
  const save = vi.fn(async (_directory: string, value: WorkspaceDefaults) => ({
    ...result,
    defaults: value
  }))
  const store = new WorkspaceDefaultsAutosave(save)
  vi.stubGlobal('cleancode', api)
  const cancel = vi.fn(async () => {})
  const pane = (
    <WorkspaceDefaultsSettingsPane
      autosaveStore={store}
      workbenches={[first, second]}
      onCancel={cancel}
      onResume={vi.fn()}
    />
  )
  return { api, save, store, pane, cancel }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('keeps creation fields and templates editable during slow Agent discovery and recovery reads', async () => {
  const { api, store, pane } = fixture()
  let finish!: () => void
  api.discoverCreatableAgentProviders.mockReturnValue(
    new Promise((resolve) => {
      finish = () => resolve([provider])
    })
  )
  api.listWorkspaceInitializations.mockReturnValue(new Promise(() => {}))
  render(pane, { wrapper: WorkspaceSettingsHarness })
  const prefix = await screen.findByRole('button', { name: '分支名前缀' })
  expect(button('添加模板')).toBeEnabled()
  expect(button('添加 Agent')).toBeDisabled()
  expect(screen.queryByText(/不可用/)).toBeNull()
  fireEvent.click(prefix)
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'feat/' }))
  await act(async () => {
    await store.flush('/alpha')
  })
  expect(store.get('/alpha')?.value.agents).toEqual(defaults.agents)
  await act(async () => finish())
  expect(screen.getByRole('spinbutton', { name: 'Test Agent 数量' })).toHaveValue(2)
  expect(button('添加 Agent')).toBeEnabled()
  expect(button('分支名前缀')).toBe(prefix)
  expect(prefix).toHaveTextContent('feat/')
})

it('isolates a failed template source and retries it without resetting edits or other queries', async () => {
  const { api, pane } = fixture()
  api.listBlockTemplates.mockRejectedValueOnce(new Error('templates'))
  render(pane, { wrapper: WorkspaceSettingsHarness })
  await screen.findByRole('alert')
  expect(button('添加 Agent')).toBeEnabled()
  expect(button('添加模板')).toBeDisabled()
  fireEvent.click(button('手动输入路径'))
  const paths = screen.getByRole('textbox', { name: '文件路径' })
  fireEvent.change(paths, { target: { value: '../local' } })
  fireEvent.click(button('重试'))
  await waitFor(() => expect(button('添加模板')).toBeEnabled())
  expect(screen.getByRole('textbox', { name: '文件路径' })).toHaveValue('../local')
  expect(api.getWorkspaceDefaults).toHaveBeenCalledOnce()
  expect(api.listWorkspaceInitializations).toHaveBeenCalledOnce()
  expect(api.listBlockTemplates).toHaveBeenCalledTimes(3)
  expect(api.discoverCreatableAgentProviders).toHaveBeenCalledOnce()
  expect(api.getAgentProviderPreferences).toHaveBeenCalledOnce()
})

it('shares global reads and in-flight project data while switching projects and revisiting the pane', async () => {
  const { api, pane, save } = fixture()
  let finish!: () => void
  api.getWorkspaceDefaults.mockImplementation(({ projectDirectory }) =>
    projectDirectory === '/alpha'
      ? new Promise((resolve) => {
          finish = () => resolve(result)
        })
      : Promise.resolve({ ...result, defaults: { agents: [], templates: [] } })
  )
  function select(from: string, to: string) {
    fireEvent.click(button('切换项目：' + from))
    fireEvent.click(screen.getByRole('menuitemradio', { name: to }))
  }
  const { rerender } = render(pane, { wrapper: WorkspaceSettingsHarness })
  select('Alpha', 'Beta')
  await screen.findByRole('form')
  select('Beta', 'Alpha')
  expect(screen.queryByRole('form')).toBeNull()
  expect(api.getWorkspaceDefaults).toHaveBeenCalledTimes(2)
  select('Alpha', 'Beta')
  await act(async () => finish())
  expect(screen.queryByRole('spinbutton')).toBeNull()
  select('Beta', 'Alpha')
  expect(screen.getByRole('spinbutton')).toHaveValue(2)
  rerender(<div />)
  rerender(pane)
  expect(screen.getByRole('spinbutton')).toHaveValue(2)
  expect(api.getWorkspaceDefaults).toHaveBeenCalledTimes(2)
  expect(api.listBlockTemplates).toHaveBeenCalledTimes(3)
  expect(api.discoverCreatableAgentProviders).toHaveBeenCalledOnce()
  expect(api.getAgentProviderPreferences).toHaveBeenCalledOnce()
  expect(save).not.toHaveBeenCalled()
})

it('keeps the current draft usable when a read fails and ignores late defaults after a new save', async () => {
  const { api, pane, store } = fixture()
  store.seed('/alpha', defaults)
  api.getWorkspaceDefaults.mockRejectedValueOnce(new Error('offline'))
  let finish!: () => void
  api.getWorkspaceDefaults.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve(result)
    })
  )
  render(pane, { wrapper: WorkspaceSettingsHarness })
  await screen.findByRole('alert')
  expect(screen.getByRole('spinbutton')).toHaveValue(2)
  fireEvent.click(button('重试'))
  fireEvent.click(button('分支名前缀'))
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'fix/' }))
  await act(async () => {
    await store.flush('/alpha')
    finish()
  })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(button('分支名前缀')).toHaveTextContent('fix/')
})

it('reuses a pending read on reopening and rechecks changed defaults without dropping confirmed content', async () => {
  const { api, pane, store } = fixture()
  let finish!: () => void
  api.getWorkspaceDefaults.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve(result)
    })
  )
  const settings = (open: boolean) => (
    <WorkspaceSettingsHarness open={open}>{open && pane}</WorkspaceSettingsHarness>
  )
  const { rerender } = render(settings(true))
  rerender(settings(false))
  rerender(settings(true))
  expect(api.getWorkspaceDefaults).toHaveBeenCalledOnce()
  await act(async () => finish())
  expect(screen.getByRole('spinbutton')).toHaveValue(2)
  rerender(settings(false))
  api.getWorkspaceDefaults.mockResolvedValueOnce({
    ...result,
    defaults: { agents: [], templates: [] }
  })
  rerender(settings(true))
  expect(screen.getByRole('spinbutton')).toHaveValue(2)
  expect(button('添加模板')).toBeEnabled()
  await waitFor(() => expect(store.get('/alpha')?.value.agents).toEqual([]))
  expect(api.getWorkspaceDefaults).toHaveBeenCalledTimes(2)
})

it('retries only failed Agent preferences, never offering disabled providers while preferences are unknown', async () => {
  const { api, pane } = fixture()
  api.getAgentProviderPreferences
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ disabledProviderIds: ['test-agent'] })
  render(pane, { wrapper: WorkspaceSettingsHarness })
  await screen.findByRole('alert')
  expect(button('添加 Agent')).toBeDisabled()
  expect(button('添加模板')).toBeEnabled()
  fireEvent.click(button('重试'))
  await waitFor(() => expect(button('添加 Agent')).toBeEnabled())
  fireEvent.click(button('添加 Agent'))
  expect(screen.queryByRole('menuitem', { name: 'Test Agent' })).toBeNull()
  expect(api.getAgentProviderPreferences).toHaveBeenCalledTimes(2)
  expect(api.discoverCreatableAgentProviders).toHaveBeenCalledOnce()
  expect(api.getWorkspaceDefaults).toHaveBeenCalledOnce()
})

it('keeps other recovery actions and the failed operation available after cancellation fails', async () => {
  const { api, pane, cancel } = fixture()
  const operations = ['one', 'two'].map((id) => ({
    initialization: { id, branchName: id, mode: 'new-workspace', stage: 'failed' }
  }))
  api.listWorkspaceInitializations
    .mockResolvedValueOnce(operations)
    .mockResolvedValue([operations[1]!])
  cancel.mockRejectedValueOnce(new Error('offline'))
  render(pane, { wrapper: WorkspaceSettingsHarness })
  fireEvent.click(await screen.findByRole('button', { name: '跳过 one' }))
  await screen.findByRole('alert')
  expect(button('重试 two')).toBeEnabled()
  fireEvent.click(button('跳过 one'))
  await waitFor(() => expect(screen.queryByRole('button', { name: '跳过 one' })).toBeNull())
  expect(button('重试 two')).toBeEnabled()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('discards recovery actions from a previous visit even when the close animation is reversed', async () => {
  const { api, pane } = fixture()
  const entry = (id: string) => ({
    initialization: { id, branchName: id, mode: 'new-workspace', stage: 'failed' }
  })
  let finish!: () => void
  api.listWorkspaceInitializations
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve([entry('old')])
      })
    )
    .mockResolvedValueOnce([entry('current')])
  const settings = (open: boolean) => (
    <WorkspaceSettingsHarness open={open}>{pane}</WorkspaceSettingsHarness>
  )
  const { rerender } = render(settings(true))
  rerender(settings(false))
  rerender(settings(true))
  await act(async () => finish())
  expect(screen.queryByRole('button', { name: '重试 old' })).toBeNull()
  expect(button('重试 current')).toBeEnabled()
})

it('keeps confirmed template names during a failed background refresh and replaces them after retry', async () => {
  const { api, pane } = fixture()
  const template = { id: 'id', type: 'terminal', name: 'Build' }
  api.getWorkspaceDefaults.mockResolvedValue({
    defaults: { agents: [], templates: [{ templateId: 'id', runAfterPlacement: false }] },
    removedTemplateIds: []
  })
  api.listBlockTemplates.mockResolvedValueOnce([template])
  const settings = (open: boolean) => (
    <WorkspaceSettingsHarness open={open}>{open && pane}</WorkspaceSettingsHarness>
  )
  const { rerender } = render(settings(true))
  expect(await screen.findByText('Build')).toBeVisible()
  rerender(settings(false))
  let fail!: () => void
  api.listBlockTemplates
    .mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = () => reject(new Error('offline'))
      })
    )
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ ...template, name: 'Build 2' }])
  rerender(settings(true))
  fireEvent.click(button('添加模板'))
  expect(button('添加模板')).toHaveAttribute('aria-expanded', 'true')
  await act(async () => fail())
  await screen.findByRole('alert')
  expect(screen.getByTitle('Build')).toBeVisible()
  expect(button('添加模板')).toBeDisabled()
  expect(button('添加模板')).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(button('重试'))
  expect(await screen.findByText('Build 2')).toBeVisible()
  expect(button('添加模板')).toBeEnabled()
  expect(button('添加模板')).toHaveAttribute('aria-expanded', 'false')
})
