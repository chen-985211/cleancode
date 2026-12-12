import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import type { BlockTemplateSnapshot } from '../../../../src/contexts/block-graph/application/dto/BlockTemplateSnapshot'
import { BlockTemplateLibraryRoot } from '../../../../src/contexts/block-graph/presentation/components/BlockTemplateLibraryRoot'
import type { BlockTemplateLibraryActions } from '../../../../src/contexts/block-graph/presentation/view-models/BlockTemplatePresentationActions'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'

let libraryActions: BlockTemplateLibraryActions

describe('block template library', () => {
  const projectTemplate = createTemplate({
    id: 'project-template',
    name: '本地构建',
    scope: { type: 'project', projectId: 'project-1' }
  })
  const globalTemplate = createTemplate({
    id: 'global-template',
    name: '共享发布',
    scope: { type: 'global' }
  })

  beforeEach(() => {
    libraryActions = {
      listTemplates: vi.fn(async ({ scope }) =>
        scope.type === 'project' ? [projectTemplate] : [globalTemplate]
      ),
      updateTemplate: vi.fn(async (command) => ({
        ...projectTemplate,
        name: command.name,
        description: command.description
      })),
      moveTemplate: vi.fn(async (command) => ({
        ...projectTemplate,
        scope: command.scope
      })),
      deleteTemplate: vi.fn(async () => undefined)
    }
  })

  it('opens on the current project scope, supports search, and begins quiet placement', async () => {
    const onBeginPlacement = vi.fn()
    renderLibrary(onBeginPlacement)

    const trigger = screen.getByRole('button', { name: '收藏模板' })
    expect(trigger).toHaveClass('toolbar-utility-button')
    fireEvent.click(trigger)

    const dialog = await screen.findByRole('dialog', { name: '收藏模板' })
    expect(dialog).toBeInTheDocument()
    expect(dialog).toHaveAttribute('data-surface-spring-preset', 'drawer-right')
    expect(screen.queryByText('保存并复用终端、流程和组合。')).not.toBeInTheDocument()
    expect(libraryActions.listTemplates).toHaveBeenCalledWith({
      scope: { type: 'project', projectId: 'project-1' }
    })
    expect(screen.getByText('本地构建')).toBeInTheDocument()
    const selectionIndicator = document.querySelector('.block-template-library-tabs__selection')
    expect(selectionIndicator).toHaveAttribute('data-selection-motion-target', 'project')

    const search = screen.getByRole('searchbox', { name: '搜索收藏模板' })
    expect(search).toHaveFocus()
    expect(screen.getByRole('status', { name: '显示 1 个模板' })).toBeInTheDocument()
    fireEvent.change(search, { target: { value: '不存在' } })
    expect(screen.queryByText('本地构建')).not.toBeInTheDocument()
    expect(screen.getByRole('status', { name: '显示 0 个模板' })).toBeInTheDocument()
    expect(screen.getByText('没有匹配的收藏模板。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '清除搜索' }))
    expect(search).toHaveValue('')
    expect(search).toHaveFocus()
    expect(screen.getByText('本地构建')).toBeInTheDocument()

    fireEvent.change(screen.getByRole('searchbox', { name: '搜索收藏模板' }), {
      target: { value: '本地' }
    })
    fireEvent.click(screen.getByRole('button', { name: '放置“本地构建”' }))

    expect(onBeginPlacement).toHaveBeenCalledWith(projectTemplate, false)
    expect(screen.queryByRole('dialog', { name: '收藏模板' })).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('switches to global templates and supports place-and-run without changing execution rules', async () => {
    const onBeginPlacement = vi.fn()
    renderLibrary(onBeginPlacement)

    fireEvent.click(screen.getByRole('button', { name: '收藏模板' }))
    await screen.findByText('本地构建')
    fireEvent.click(screen.getByRole('tab', { name: '全局' }))

    expect(await screen.findByText('共享发布')).toBeInTheDocument()
    expect(document.querySelector('.block-template-library-tabs__selection')).toHaveAttribute(
      'data-selection-motion-target',
      'global'
    )
    await waitFor(() =>
      expect(libraryActions.listTemplates).toHaveBeenCalledWith({
        scope: { type: 'global' }
      })
    )

    fireEvent.click(screen.getByRole('button', { name: '放置并运行“共享发布”' }))

    expect(onBeginPlacement).toHaveBeenCalledWith(globalTemplate, true)
  })

  it('keeps the closing drawer inert until its overlay exit completes', async () => {
    renderLibrary(vi.fn())
    const trigger = screen.getByRole('button', { name: '收藏模板' })
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: '收藏模板' })

    fireEvent.click(screen.getByRole('button', { name: '关闭收藏模板' }))

    expect(screen.queryByRole('dialog', { name: '收藏模板' })).toBeNull()
    expect(dialog).toHaveAttribute('data-surface-motion-state', 'closing')
    expect(dialog).toHaveAttribute('inert')

    fireEvent.transitionEnd(dialog, { propertyName: 'opacity' })

    expect(dialog).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it.each([
    ['terminal', '终端', 1],
    ['workflow', '流程', 3],
    ['combination', '组合', 2]
  ] as const)(
    'identifies a %s and keeps both placement actions directly available',
    async (type, label, count) => {
      const template = {
        ...projectTemplate,
        type,
        description: '编译前端',
        nodes: Array.from({ length: count }, (_, i) => ({
          ...projectTemplate.nodes[0],
          templateNodeId: String(i)
        }))
      }
      vi.mocked(libraryActions.listTemplates).mockResolvedValue([template])
      renderLibrary(vi.fn())
      fireEvent.click(screen.getByRole('button', { name: '收藏模板' }))
      const row = within(await screen.findByRole('article', { name: template.name }))
      expect(row.getByText(label)).toBeVisible()
      if (count > 1) expect(row.getByText(`${count} 个终端`)).toBeVisible()
      expect(row.getByText(template.description)).toBeVisible()
      expect(row.getByRole('button', { name: '放置“本地构建”' })).toBeEnabled()
      expect(row.getByRole('button', { name: '放置并运行“本地构建”' })).toBeEnabled()
      expect(row.queryByRole('menu')).toBeNull()
    }
  )

  it('navigates the template menu and returns focus without dismissing the drawer', async () => {
    renderLibrary(vi.fn())
    fireEvent.click(screen.getByRole('button', { name: '收藏模板' }))
    const trigger = await screen.findByRole('button', { name: '“本地构建”的更多操作' })
    fireEvent.keyDown(document, { key: 'Tab' })
    fireEvent.focus(trigger)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('“本地构建”的更多操作')
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    const rename = screen.getByRole('menuitem', { name: '重命名“本地构建”' })
    expect(rename).toHaveFocus()
    fireEvent.keyDown(rename, { key: 'End' })
    const remove = screen.getByRole('menuitem', { name: '删除“本地构建”' })
    expect(remove).toHaveFocus()
    fireEvent.keyDown(remove, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
    expect(libraryActions.deleteTemplate).not.toHaveBeenCalled()
  })

  it('keeps the project scope and move action unavailable without a project', async () => {
    renderLibrary(vi.fn(), null)
    fireEvent.click(screen.getByRole('button', { name: '收藏模板' }))
    await screen.findByText('共享发布')
    expect(screen.getByRole('tab', { name: '当前项目' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '“共享发布”的更多操作' }))
    expect(screen.getByRole('menuitem', { name: '移动“共享发布”到当前项目收藏' })).toBeDisabled()
    fireEvent.pointerDown(screen.getByRole('searchbox'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('does not leave keyboard actions attached to a row that scrolls away', async () => {
    renderLibrary(vi.fn())
    fireEvent.click(screen.getByRole('button', { name: '收藏模板' }))
    const trigger = await screen.findByRole('button', { name: '“本地构建”的更多操作' })
    fireEvent.keyDown(trigger, { key: 'ArrowUp' })
    expect(screen.getByRole('menuitem', { name: '删除“本地构建”' })).toHaveFocus()
    const panel = screen.getByRole('tabpanel')
    fireEvent.scroll(panel)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(panel).toHaveFocus()
  })

  it('cancels inline changes with Escape and discards the draft without closing the drawer', async () => {
    renderLibrary(vi.fn())
    fireEvent.click(screen.getByRole('button', { name: '收藏模板' }))
    const more = () => screen.getByRole('button', { name: '“本地构建”的更多操作' })
    await screen.findByText('本地构建')
    fireEvent.click(more())
    fireEvent.click(screen.getByRole('menuitem', { name: '重命名“本地构建”' }))
    const name = screen.getByRole('textbox', { name: '模板名称' })
    fireEvent.change(name, { target: { value: ' ' } })
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
    fireEvent.keyDown(name, { key: 'Escape' })
    expect(more()).toHaveFocus()
    fireEvent.click(more())
    fireEvent.click(screen.getByRole('menuitem', { name: '重命名“本地构建”' }))
    expect(screen.getByRole('textbox', { name: '模板名称' })).toHaveValue('本地构建')
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    fireEvent.click(more())
    fireEvent.click(screen.getByRole('menuitem', { name: '删除“本地构建”' }))
    fireEvent.keyDown(screen.getByRole('button', { name: '取消' }), { key: 'Escape' })
    expect(more()).toHaveFocus()
    expect(libraryActions.updateTemplate).not.toHaveBeenCalled()
    expect(libraryActions.deleteTemplate).not.toHaveBeenCalled()
  })

  it('keeps the full scope name accessible in the compact English header', async () => {
    renderLibrary(vi.fn(), 'project-1', 'en')
    fireEvent.click(screen.getByRole('button', { name: 'Favorite templates' }))
    await screen.findByText('本地构建')
    expect(screen.getByRole('tab', { name: 'Current project' })).toHaveTextContent(/^Project$/)
    expect(screen.getByRole('button', { name: 'Place and run “本地构建”' })).toBeEnabled()
  })

  it('keeps loading, a failed scope and an empty library distinct', async () => {
    renderLibrary(vi.fn())
    fireEvent.click(screen.getByRole('button', { name: '收藏模板' }))
    await screen.findByText('本地构建')
    vi.mocked(libraryActions.listTemplates)
      .mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce([])
    const project = screen.getByRole('tab', { name: '当前项目' })
    fireEvent.keyDown(project, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: '全局' })).toHaveFocus()
    expect(screen.getByText('正在载入模板…')).toBeVisible()
    expect(screen.queryByText('本地构建')).toBeNull()
    expect(await screen.findByRole('alert')).toHaveTextContent('收藏模板未能载入。')
    expect(screen.queryByText('这里还没有收藏模板。')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByText('这里还没有收藏模板。')).toBeVisible()
    expect(screen.getByText('右键点击画布上的终端或组合，即可收藏当前配置。')).toBeVisible()
  })

  it('renames, moves, and deletes through the application-level library API', async () => {
    renderLibrary(vi.fn())
    fireEvent.click(screen.getByRole('button', { name: '收藏模板' }))
    await screen.findByText('本地构建')

    fireEvent.click(screen.getByRole('button', { name: '“本地构建”的更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '重命名“本地构建”' }))
    expect(screen.getByRole('textbox', { name: '模板名称' })).toHaveFocus()
    fireEvent.change(screen.getByRole('textbox', { name: '模板名称' }), {
      target: { value: '本地测试' }
    })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() =>
      expect(libraryActions.updateTemplate).toHaveBeenCalledWith({
        templateId: 'project-template',
        name: '本地测试',
        description: ''
      })
    )

    fireEvent.click(screen.getByRole('button', { name: '“本地测试”的更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '移动“本地测试”到全局收藏' }))
    await waitFor(() =>
      expect(libraryActions.moveTemplate).toHaveBeenCalledWith({
        templateId: 'project-template',
        scope: { type: 'global' }
      })
    )
    expect(screen.queryByText('本地测试')).not.toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveFocus()

    fireEvent.click(screen.getByRole('tab', { name: '全局' }))
    await screen.findByText('共享发布')
    fireEvent.click(screen.getByRole('button', { name: '“共享发布”的更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '删除“共享发布”' }))
    expect(screen.getByRole('button', { name: '取消' })).toHaveFocus()
    expect(libraryActions.deleteTemplate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }))
    await waitFor(() =>
      expect(libraryActions.deleteTemplate).toHaveBeenCalledWith({
        templateId: 'global-template'
      })
    )
    expect(screen.getByRole('searchbox')).toHaveFocus()
  })
})

function renderLibrary(
  onBeginPlacement: (template: BlockTemplateSnapshot, runAfterPlacement: boolean) => void,
  currentProjectId: string | null = 'project-1',
  locale: 'zh-CN' | 'en' = 'zh-CN'
): void {
  render(
    <I18nProvider initialLocale={locale}>
      <BlockTemplateLibraryRoot
        actions={libraryActions}
        currentProjectId={currentProjectId}
        onBeginPlacement={onBeginPlacement}
      />
    </I18nProvider>
  )
}

function createTemplate(
  input: Pick<BlockTemplateSnapshot, 'id' | 'name' | 'scope'>
): BlockTemplateSnapshot {
  return {
    ...input,
    type: 'terminal',
    description: '',
    createdAt: '2026-07-30T00:00:00.000Z',
    updatedAt: '2026-07-30T00:00:00.000Z',
    nodes: [
      {
        templateNodeId: 'node-1',
        name: input.name,
        description: '',
        launchCommand: 'pnpm dev',
        executionConfig: { mode: 'task', successExitCodes: [0], timeoutMs: null },
        position: { x: 0, y: 0 },
        size: { width: 420, height: 300 }
      }
    ],
    connections: []
  }
}
