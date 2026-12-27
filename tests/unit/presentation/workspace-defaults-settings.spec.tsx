import { WorkspaceSettingsHarness } from '../../fixtures/presentation/WorkspaceSettingsHarness'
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
      />,
      { wrapper: WorkspaceSettingsHarness }
    )
    expect(await screen.findByRole('spinbutton', { name: 'Test Agent 数量' })).toHaveValue(2)
    expect(screen.queryByRole('region', { name: '新工作区预览' })).toBeNull()
    expect(screen.queryByRole('switch', { name: '预览新工作区' })).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '手动输入路径' }))
    const files = screen.getByRole('textbox', { name: '文件路径' })
    fireEvent.change(files, { target: { value: '../secrets' } })
    expect(files).toHaveAttribute('aria-invalid', 'true')
    const choosePrefix = screen.getByRole('button', { name: '分支名前缀' })
    expect(choosePrefix).toHaveTextContent('不添加前缀')
    fireEvent.click(choosePrefix)
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'feat/' }))
    expect(store.get('/project')?.value.creation?.prefix).toBe('feat/')
    expect(store.get('/project')?.value.creation?.files).toEqual([])
    fireEvent.change(files, { target: { value: 'local.ini' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(store.get('/project')?.value.creation?.files).toEqual(['local.ini'])
    fireEvent.click(choosePrefix)
    const managementAction = () => screen.getByRole('menuitem', { name: '管理自定义前缀…' })
    expect(managementAction().querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    const manage = () => fireEvent.click(managementAction())
    expect(screen.getByRole('menuitemradio', { name: 'refactor/' })).toBeEnabled()
    manage()
    const prefix = screen.getByRole('textbox', { name: '自定义前缀' })
    expect(prefix).toHaveFocus()
    fireEvent.change(prefix, { target: { value: 'invalid..' } })
    expect(prefix).toHaveAttribute('aria-invalid', 'true')
    expect(store.get('/project')?.value.creation?.prefix).toBe('feat/')
    fireEvent.change(files, { target: { value: 'readme.md' } })
    expect(store.get('/project')?.value.creation?.files).toEqual(['readme.md'])
    expect(prefix).toHaveAttribute('aria-invalid', 'true')
    fireEvent.change(prefix, { target: { value: 'team/' } })
    const saved = () => store.get('/project')?.value.creation
    expect(saved()?.prefix).toBe('feat/')
    const confirm = () => fireEvent.click(screen.getByRole('button', { name: '确定' }))
    confirm()
    expect(saved()).toMatchObject({ prefix: 'team/', customPrefixes: ['team/'] })
    expect(choosePrefix).toHaveTextContent('team/')
    expect(choosePrefix).toHaveFocus()
    const openManager = () => {
      fireEvent.click(choosePrefix)
      manage()
      return screen.getByRole('textbox', { name: '自定义前缀' })
    }
    const second = openManager()
    for (const duplicate of ['team/', 'refactor/']) {
      fireEvent.change(second, { target: { value: duplicate } })
      expect(second).toHaveAttribute('aria-invalid', 'true')
    }
    fireEvent.change(second, { target: { value: 'infra/' } })
    confirm()
    expect(saved()).toMatchObject({ prefix: 'infra/', customPrefixes: ['team/', 'infra/'] })
    const draft = openManager()
    fireEvent.click(screen.getByRole('button', { name: '删除 infra/' }))
    expect(screen.getByText(/将改为.*不添加前缀/)).toBeVisible()
    fireEvent.keyDown(draft, { key: 'Escape' })
    expect(saved()?.prefix).toBe('infra/')
    const editing = openManager()
    fireEvent.click(screen.getByRole('button', { name: '编辑 team/' }))
    expect(editing).toHaveValue('team/')
    fireEvent.change(editing, { target: { value: 'client/' } })
    confirm()
    expect(saved()?.customPrefixes).toEqual(['client/', 'infra/'])
    fireEvent.click(choosePrefix)
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'client/' }))
    expect(saved()?.prefix).toBe('client/')
    openManager()
    fireEvent.click(screen.getByRole('button', { name: '删除 client/' }))
    confirm()
    expect(saved()).toMatchObject({ prefix: '', customPrefixes: ['infra/'] })
    fireEvent.click(choosePrefix)
    fireEvent.click(screen.getByRole('menuitemradio', { name: '不添加前缀' }))
    expect(store.get('/project')?.value.creation?.prefix).toBe('')
    expect(screen.queryByRole('textbox', { name: '自定义前缀' })).toBeNull()
    await act(async () => finishSave())
  })

  it.each([
    ['/repo', '/repo/', '/repo-other/config'],
    ['C:\\Users\\Repo\\', 'C:\\Users\\Repo\\', 'C:\\Users\\Repo-old\\config']
  ])(
    'picks only files in %s and keeps existing settings on errors',
    async (directory, root, outside) => {
      const workbench = createWorkbenchSnapshot(directory, 'Project')
      const paths = new Map<File, string>()
      const initial: WorkspaceDefaults = {
        templates: [],
        agents: [],
        creation: { base: 'local', location: 'home', prefix: 'team/', files: ['.env'] }
      }
      const store = new WorkspaceDefaultsAutosave(async (_, defaults) => ({
        defaults,
        removedTemplateIds: []
      }))
      Object.defineProperty(window, 'cleancode', {
        configurable: true,
        value: {
          getWorkspaceDefaults: async () => ({ defaults: initial, removedTemplateIds: [] }),
          listBlockTemplates: async () => [],
          discoverCreatableAgentProviders: async () => [],
          getAgentProviderPreferences: async () => ({ disabledProviderIds: [] }),
          listWorkspaceInitializations: async () => [],
          getPathForFile: (file: File) => paths.get(file)
        }
      })
      render(
        <WorkspaceDefaultsDialogLoader
          workbench={workbench}
          autosaveStore={store}
          onResume={vi.fn()}
          onCancel={vi.fn()}
        />,
        { wrapper: WorkspaceSettingsHarness }
      )
      const pick = await screen.findByRole('button', { name: '选择文件' })
      expect(screen.queryByRole('textbox', { name: '自定义前缀' })).toBeNull()
      expect(screen.getByRole('button', { name: '工作区目录' })).toHaveTextContent(
        '~/.cleancode/worktrees'
      )
      expect(screen.getByRole('button', { name: '基准分支' })).toHaveTextContent('优先当前本地分支')
      expect(screen.getByRole('button', { name: '分支名前缀' })).toHaveTextContent('team/')
      const chooser = document.querySelector<HTMLInputElement>('input[type="file"]')!
      expect(chooser.multiple).toBe(true)
      const open = vi.spyOn(chooser, 'click')
      fireEvent.click(pick)
      expect(open).toHaveBeenCalled()
      const select = (...names: string[]) => {
        const files = names.map((name) => {
          const file = new File([], name.split(/[\\/]/).at(-1)!)
          paths.set(file, name)
          return file
        })
        fireEvent.change(chooser, { target: { files } })
      }
      select(root + '.env', root + 'config' + root.slice(-1) + 'app.ini', root + 'notes.txt')
      const saved = () => store.get(directory)?.value.creation
      expect(saved()).toEqual({
        ...initial.creation,
        customPrefixes: ['team/'],
        files: ['.env', 'config/app.ini', 'notes.txt']
      })
      select(root + 'other.txt', outside)
      expect(screen.getByRole('alert')).toHaveTextContent('当前项目')
      expect(saved()?.files).toEqual(['.env', 'config/app.ini', 'notes.txt'])
      select(root + '../bad')
      expect(screen.getByRole('alert')).toBeInTheDocument()
      const large = new File([], 'large')
      Object.defineProperty(large, 'size', { value: 16 * 1024 * 1024 + 1 })
      paths.set(large, root + 'large')
      fireEvent.change(chooser, { target: { files: [large] } })
      expect(screen.getByRole('alert')).toHaveTextContent('16 MiB')
      select(...Array.from({ length: 62 }, (_, index) => root + 'file' + index))
      expect(screen.getByRole('alert')).toHaveTextContent('64')
      expect(saved()?.files).toEqual(['.env', 'config/app.ini', 'notes.txt'])
      fireEvent.click(screen.getByRole('button', { name: '移除 config/app.ini' }))
      expect(screen.getByRole('button', { name: '移除 notes.txt' })).toHaveFocus()
      expect(saved()?.files).toEqual(['.env', 'notes.txt'])
      expect(screen.queryByRole('alert')).toBeNull()
      select()
      expect(saved()?.files).toEqual(['.env', 'notes.txt'])
      fireEvent.click(screen.getByRole('button', { name: '手动输入路径' }))
      const manual = screen.getByRole('textbox', { name: '文件路径' })
      expect(manual).toHaveValue('.env\nnotes.txt')
      fireEvent.change(manual, { target: { value: 'custom.ini' } })
      fireEvent.click(screen.getByRole('button', { name: '完成' }))
      expect(screen.getByRole('button', { name: '移除 custom.ini' })).toBeInTheDocument()
      await waitFor(() => expect(saved()?.files).toEqual(['custom.ini']))
    }
  )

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
      />,
      { wrapper: WorkspaceSettingsHarness }
    )
    const switcher = screen.getByRole('button', { name: '切换项目：Second' })
    expect(switcher).toHaveAccessibleDescription('仅对所选项目的新工作区生效。')
    expect(switcher).not.toHaveTextContent('/second')
    expect(switcher).toHaveAttribute('title', '/second')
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
    for (const [label, choice] of [
      ['工作区目录', '~/.cleancode/worktrees'],
      ['基准分支', '优先当前本地分支'],
      ['分支名前缀', 'fix/']
    ]) {
      fireEvent.click(screen.getByRole('button', { name: label }))
      fireEvent.click(screen.getByRole('menuitemradio', { name: choice }))
    }
    await waitFor(() =>
      expect(saved.get('/second')?.creation).toEqual({
        location: 'home',
        base: 'local',
        prefix: 'fix/',
        files: []
      })
    )
    fireEvent.click(switcher)
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'First' }))
    expect(screen.getByRole('button', { name: '切换项目：First' })).toHaveFocus()
    expect(await screen.findByRole('button', { name: '分支名前缀' })).toHaveTextContent(
      '不添加前缀'
    )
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
    expect(screen.getByRole('button', { name: '分支名前缀' })).toHaveTextContent('fix/')
    expect(screen.queryByRole('button', { name: '保存默认内容' })).not.toBeInTheDocument()
    expect(apply).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
