import type { WorkspaceDefaults } from '../../../src/contexts/project/application/dto/WorkspaceInitializationDetails'
import { WorkspaceDefaultsDialogLoader } from '../../../src/presentation/app-shell/coordinators/WorkspaceDefaultsControls'
import { WorkspaceDefaultsAutosave } from '../../../src/presentation/app-shell/coordinators/WorkspaceDefaultsAutosave'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { WorkspaceDefaultsSettingsPane } from '../../../src/presentation/app-shell/coordinators/WorkspaceDefaultsSettingsPane'
import { createWorkbenchSnapshot } from '../../fixtures/presentation/appShellFixtures'

describe('workspace defaults in application settings', () => {
  afterEach(() => {
    Object.defineProperty(window, 'cleancode', { configurable: true, value: undefined })
  })

  it('loads the latest unsaved settings draft instead of overwriting it with persisted data', async () => {
    const workbench = createWorkbenchSnapshot('/project', 'Project')
    let finishSave!: () => void
    const store = new WorkspaceDefaultsAutosave(
      (_directory, defaults) =>
        new Promise((resolve) => {
          finishSave = () => resolve({ defaults, removedTemplateIds: [] })
        })
    )
    store.edit('/project', { templates: [], agents: [{ providerId: 'test-agent', count: 2 }] })
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        getWorkspaceDefaults: vi.fn(async () => ({
          defaults: { templates: [], agents: [] },
          removedTemplateIds: []
        })),
        listBlockTemplates: vi.fn(async () => []),
        discoverCreatableAgentProviders: vi.fn(async () => [
          { descriptor: { id: 'test-agent', displayName: 'Test Agent', icon: null } }
        ]),
        getAgentProviderPreferences: vi.fn(async () => ({ disabledProviderIds: [] })),
        listWorkspaceInitializations: vi.fn(async () => [])
      }
    })
    render(
      <WorkspaceDefaultsDialogLoader
        workbench={workbench}
        autosaveStore={store}
        onResume={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    expect(await screen.findByRole('spinbutton', { name: 'Test Agent 数量' })).toHaveValue(2)
    expect(screen.getByRole('region', { name: '新工作区预览' })).toHaveTextContent('Test Agent × 2')
    const files = screen.getByLabelText('将这些文件复制到新工作区')
    fireEvent.change(files, { target: { value: '../secrets' } })
    expect(files).toHaveAttribute('aria-invalid', 'true')
    fireEvent.change(screen.getByLabelText('新分支名称前缀'), { target: { value: 'feat/' } })
    expect(screen.getByRole('region', { name: '新工作区预览' })).toHaveTextContent(
      'worktrees/project/feat/'
    )
    const preview = screen.getByRole('switch', { name: '预览新工作区' })
    fireEvent.click(preview)
    expect(screen.queryByRole('region', { name: '新工作区预览' })).toBeNull()
    fireEvent.click(preview)
    expect(screen.getByRole('region', { name: '新工作区预览' })).toHaveTextContent('Test Agent × 2')
    expect(store.get('/project')?.value.creation?.prefix).toBe('feat/')
    expect(store.get('/project')?.value.creation?.files).toEqual([])
    fireEvent.change(files, { target: { value: 'local.ini' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(store.get('/project')?.value.creation?.files).toEqual(['local.ini'])
    const prefix = screen.getByLabelText('新分支名称前缀')
    fireEvent.change(prefix, { target: { value: 'invalid..' } })
    expect(prefix).toHaveAttribute('aria-invalid', 'true')
    expect(store.get('/project')?.value.creation?.prefix).toBe('feat/')
    fireEvent.change(files, { target: { value: 'readme.md' } })
    expect(store.get('/project')?.value.creation?.files).toEqual(['readme.md'])
    expect(prefix).toHaveAttribute('aria-invalid', 'true')
    await act(async () => finishSave())
  })

  it('loads and saves the selected project without applying content to its existing canvas', async () => {
    const first = createWorkbenchSnapshot('/first', 'First')
    const second = createWorkbenchSnapshot('/second', 'Second')
    const saved = new Map<string, WorkspaceDefaults>()
    const save = vi.fn(async (input: { projectDirectory: string; defaults: WorkspaceDefaults }) => {
      saved.set(input.projectDirectory, input.defaults)
      return { defaults: input.defaults, removedTemplateIds: [] }
    })
    const apply = vi.fn()
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        getWorkspaceDefaults: vi.fn(async ({ projectDirectory }: { projectDirectory: string }) => ({
          defaults: saved.get(projectDirectory) ?? { templates: [], agents: [] },
          removedTemplateIds: []
        })),
        listBlockTemplates: vi.fn(async () => []),
        discoverCreatableAgentProviders: vi.fn(async () => [
          { descriptor: { id: 'test-agent', displayName: 'Test Agent', icon: null } }
        ]),
        getAgentProviderPreferences: vi.fn(async () => ({ disabledProviderIds: [] })),
        listWorkspaceInitializations: vi.fn(async () => []),
        saveWorkspaceDefaults: save,
        applyWorkspaceInitialization: apply
      }
    })
    const store = new WorkspaceDefaultsAutosave(async (projectDirectory, defaults) =>
      save({ projectDirectory, defaults })
    )
    render(
      <WorkspaceDefaultsSettingsPane
        autosaveStore={store}
        workbenches={[first, second]}
        currentProjectId={second.project.id}
        onResume={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    const switcher = screen.getByRole('button', { name: '切换项目：Second' })
    const projectContext = screen.getByText('项目', {
      selector: '.workspace-defaults-project-context-label'
    })
    expect(projectContext.parentElement).toContainElement(switcher)
    expect(switcher).toHaveTextContent('/second')
    fireEvent.click(switcher)
    expect(screen.getByRole('menuitemradio', { name: 'Second' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(screen.getByRole('menu', { name: '项目' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(screen.getByRole('menuitemradio', { name: 'First' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(switcher).toHaveFocus()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(switcher).toHaveTextContent('Second')
    fireEvent.click(await screen.findByRole('button', { name: '添加 Agent' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Test Agent' }))
    await waitFor(() =>
      expect(save).toHaveBeenLastCalledWith({
        projectDirectory: '/second',
        defaults: { templates: [], agents: [{ providerId: 'test-agent', count: 1 }] }
      })
    )
    fireEvent.click(switcher)
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'First' }))
    expect(screen.getByRole('button', { name: '切换项目：First' })).toHaveFocus()
    fireEvent.click(await screen.findByRole('button', { name: '添加 Agent' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Test Agent' }))
    await waitFor(() =>
      expect(save).toHaveBeenLastCalledWith({
        projectDirectory: '/first',
        defaults: { templates: [], agents: [{ providerId: 'test-agent', count: 1 }] }
      })
    )
    fireEvent.keyDown(screen.getByRole('button', { name: '切换项目：First' }), { key: 'ArrowDown' })
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(screen.getByRole('menuitemradio', { name: 'Second' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    expect(await screen.findByRole('spinbutton', { name: 'Test Agent 数量' })).toHaveValue(1)
    expect(screen.queryByRole('button', { name: '保存默认内容' })).not.toBeInTheDocument()
    expect(apply).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
