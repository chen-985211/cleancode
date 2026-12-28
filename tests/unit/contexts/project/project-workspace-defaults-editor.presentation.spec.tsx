import { useState } from 'react'
import type { WorkspaceDefaults } from '../../../../src/contexts/project/application/dto/WorkspaceInitializationDetails'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { WorkspaceDefaultsEditor } from '../../../../src/contexts/project/presentation/components/WorkspaceDefaultsEditor'

describe('workspace defaults editor', () => {
  it.each(['idle', 'saving', 'saved'])('keeps normal autosave feedback quiet (%s)', (status) => {
    render(
      <WorkspaceDefaultsEditor
        defaults={{ templates: [], agents: [{ providerId: 'test-agent', count: 2 }] }}
        templates={[]}
        providers={[{ id: 'test-agent', name: 'Test Agent', icon: null }]}
        autosave={{ status, error: null, onChange: vi.fn(), onRetry: vi.fn() }}
      />
    )
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByText(/这些 Agent 共享/)).not.toBeInTheDocument()
    const quantity = screen.getByRole('spinbutton', { name: 'Test Agent 数量' })
    expect(quantity).toBeEnabled()
    expect(quantity).toHaveValue(2)
    expect(screen.getByRole('form')).toHaveAttribute('aria-busy', `${status === 'saving'}`)
  })

  it('keeps failed autosave actionable and removes the feedback after retry succeeds', () => {
    const retry = vi.fn()
    const props = {
      defaults: { templates: [], agents: [] },
      templates: [],
      providers: []
    }
    const { rerender } = render(
      <WorkspaceDefaultsEditor
        {...props}
        autosave={{
          status: 'failed',
          error: new Error('save failed'),
          onChange: vi.fn(),
          onRetry: retry
        }}
      />
    )
    const retryButton = within(screen.getByRole('alert')).getByRole('button', { name: '重试' })
    expect(retryButton).toHaveClass('settings-action')
    fireEvent.click(retryButton)
    expect(retry).toHaveBeenCalledOnce()
    rerender(
      <WorkspaceDefaultsEditor
        {...props}
        autosave={{ status: 'saved', error: null, onChange: vi.fn(), onRetry: retry }}
      />
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('autosaves added providers, quantities and templates immediately', () => {
    const change = vi.fn()
    function SettingsEditor() {
      const [defaults, setDefaults] = useState<WorkspaceDefaults>({ templates: [], agents: [] })
      return (
        <WorkspaceDefaultsEditor
          defaults={defaults}
          templates={[{ id: 'dev', name: 'Dev server', type: 'terminal', source: 'project' }]}
          providers={[
            { id: 'test-agent', name: 'Test Agent', icon: <svg data-testid="provider-icon" /> }
          ]}
          autosave={{
            status: 'saved',
            error: null,
            onChange: (value) => {
              change(value)
              setDefaults(value)
            },
            onRetry: vi.fn()
          }}
        />
      )
    }
    render(<SettingsEditor />)
    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'Agent',
      '模板'
    ])
    const creation = screen.getByRole('group', { name: '目录、分支与文件' })
    expect(within(creation).getByRole('button', { name: '工作区目录' })).toHaveTextContent(
      '../worktrees'
    )
    expect(within(creation).getByRole('button', { name: '手动输入路径' })).toBeEnabled()
    expect(within(creation).getByText('自动复制文件')).toBeVisible()
    expect(within(creation).getByRole('button', { name: '分支名前缀' })).toBeEnabled()
    expect(screen.getByRole('region', { name: 'Agent' }).querySelector('header p')).toBeNull()
    expect(
      screen.getByRole('button', { name: '基准分支' }).closest('.pref-row')?.querySelector('p')
    ).toBeNull()
    expect(screen.getByText('复制 .env 前请检查其中的密钥。')).toBeVisible()
    expect(screen.getByRole('button', { name: '添加 Agent' })).toHaveTextContent(/^添加$/)
    expect(screen.getByRole('button', { name: '添加模板' })).toHaveTextContent(/^添加$/)
    fireEvent.click(screen.getByRole('button', { name: '添加 Agent' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Test Agent' }))
    expect(
      within(screen.getByRole('region', { name: 'Agent' })).getByTestId('provider-icon')
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '减少 Test Agent 数量' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '增加 Test Agent 数量' }))
    expect(screen.getByRole('spinbutton', { name: 'Test Agent 数量' })).toHaveValue(2)
    const templates = within(screen.getByRole('region', { name: '模板' }))
    expect(templates.queryByText('自动运行')).not.toBeInTheDocument()
    expect(templates.queryByText('快捷执行栏')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '添加模板' }))
    expect(screen.getByRole('group', { name: '当前项目' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: '全局' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dev server' }))
    expect(screen.getByRole('switch', { name: '自动运行 Dev server' })).not.toBeChecked()
    expect(change).toHaveBeenLastCalledWith({
      templates: [{ templateId: 'dev', runAfterPlacement: false }],
      agents: [{ providerId: 'test-agent', count: 2 }]
    })
    expect(screen.queryByRole('button', { name: '保存默认内容' })).not.toBeInTheDocument()
  })

  it('keeps saved Agents and templates editable in separate cards with static headings', () => {
    const change = vi.fn()
    function Editor() {
      const [defaults, setDefaults] = useState<WorkspaceDefaults>({
        agents: [{ providerId: 'test-agent', count: 1 }],
        templates: [
          { templateId: 'dev', runAfterPlacement: false },
          { templateId: 'api', runAfterPlacement: true }
        ]
      })
      return (
        <WorkspaceDefaultsEditor
          defaults={defaults}
          templates={[
            { id: 'dev', name: 'Frontend', type: 'terminal', source: 'project' },
            { id: 'api', name: 'API', type: 'workflow', source: 'global' }
          ]}
          providers={[{ id: 'test-agent', name: 'Test Agent', icon: null }]}
          autosave={{
            status: 'saved',
            error: null,
            onRetry: vi.fn(),
            onChange: (value) => {
              change(value)
              setDefaults(value)
            }
          }}
        />
      )
    }
    render(<Editor />)
    const group = screen.getByRole('group', { name: '默认内容' })
    expect(group).not.toHaveClass('settings-group-surface')
    for (const name of ['Agent', '模板']) {
      const card = within(group).getByRole('region', { name })
      expect(card).toHaveClass('settings-group-surface')
      expect(within(card).getByRole('heading', { name })).toBeVisible()
      expect(within(card).queryByRole('button', { name })).not.toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: '添加 Agent' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '添加模板' })).toBeEnabled()
    const templates = within(screen.getByRole('region', { name: '模板' }))
    for (const column of ['自动运行', '快捷执行栏']) {
      expect(templates.getByText(column).closest('header')).toBeVisible()
    }
    for (const name of ['Frontend', 'API']) {
      expect(templates.getByText(name)).toHaveAttribute('title', name)
      expect(templates.getByRole('switch', { name: `将 ${name} 加入快捷执行栏` })).toBeEnabled()
    }
    expect(screen.getByRole('switch', { name: '自动运行 API' })).toBeChecked()
    fireEvent.click(screen.getByRole('switch', { name: '自动运行 Frontend' }))
    fireEvent.click(screen.getByRole('button', { name: '增加 Test Agent 数量' }))
    expect(screen.getByRole('spinbutton', { name: 'Test Agent 数量' })).toHaveValue(2)
    expect(screen.getByRole('switch', { name: '自动运行 Frontend' })).toBeChecked()
    expect(change).toHaveBeenCalledTimes(2)
  })

  it('limits quick execution selections independently of auto-run and frees a slot on deselection', () => {
    const templates = Array.from({ length: 6 }, (_, index) => ({
      id: String(index),
      name: String(index),
      source: 'project' as const,
      type: 'terminal' as const
    }))
    function Editor() {
      const [defaults, setDefaults] = useState<WorkspaceDefaults>({
        templates: templates.map(({ id }) => ({ templateId: id, runAfterPlacement: id === '5' })),
        agents: []
      })
      return (
        <WorkspaceDefaultsEditor
          defaults={defaults}
          templates={templates}
          providers={[]}
          autosave={{ status: 'saved', error: null, onRetry: vi.fn(), onChange: setDefaults }}
        />
      )
    }
    render(<Editor />)
    const toggle = (id: string) => screen.getByRole('switch', { name: `将 ${id} 加入快捷执行栏` })
    const limit = '最多可将 5 个模板加入快捷执行栏。'
    expect(screen.queryByText(limit)).toBeNull()
    expect(toggle('0')).not.toBeChecked()
    for (const { id } of templates.slice(0, 5)) fireEvent.click(toggle(id))
    expect(screen.getByText(limit)).toBeVisible()
    expect(toggle('5')).toBeDisabled()
    fireEvent.click(toggle('0'))
    expect(screen.queryByText(limit)).toBeNull()
    expect(toggle('5')).toBeEnabled()
    fireEvent.click(toggle('5'))
    expect(toggle('5')).toBeChecked()
    expect(screen.getByRole('switch', { name: '自动运行 5' })).toBeChecked()
    expect(screen.getByRole('switch', { name: '自动运行 1' })).not.toBeChecked()
  })

  it.each([
    ['terminal', 'terminal'],
    ['workflow', 'workflow'],
    ['combination', 'terminal-group']
  ] as const)('shows the %s icon in both the template picker and selected rows', (type, role) => {
    const templates = (['project', 'global'] as const).map((source) => ({
      id: source,
      name: `${source} template`,
      source,
      type
    }))
    render(
      <WorkspaceDefaultsEditor
        defaults={{
          templates: templates.map(({ id }) => ({ templateId: id, runAfterPlacement: false })),
          agents: []
        }}
        templates={templates}
        providers={[]}
        autosave={{ status: 'idle', error: null, onChange: vi.fn(), onRetry: vi.fn() }}
      />
    )
    const section = screen.getByRole('region', { name: '模板' })
    fireEvent.click(within(section).getByRole('button', { name: '添加模板' }))
    for (const { name } of templates) {
      const choice = screen.getByRole('menuitem', { name })
      const row = within(section).getByText(name).closest('.workspace-defaults-row')
      for (const entry of [choice, row]) {
        expect.soft(entry?.querySelector('svg')).toHaveAttribute('data-icon-role', role)
      }
    }
  })

  it('keeps missing selections removable and autosaves each edit without a save button', () => {
    const change = vi.fn()
    render(
      <WorkspaceDefaultsEditor
        defaults={{
          templates: [{ templateId: 'missing', runAfterPlacement: true }],
          agents: [{ providerId: 'offline', count: 2 }]
        }}
        templates={[]}
        providers={[]}
        autosave={{ status: 'saving', error: null, onChange: change, onRetry: vi.fn() }}
      />
    )
    const missingTemplate = screen.getByText('missing（不可用）').closest('.workspace-defaults-row')
    expect(missingTemplate?.querySelector('svg')).toHaveAttribute('data-icon-role', 'warning')
    const missingAgent = screen.getByText('offline（不可用）').closest('.workspace-defaults-row')
    expect(missingAgent?.querySelector('svg')).toHaveAttribute('data-icon-glyph', 'agent-spark')
    expect(screen.queryByRole('button', { name: '保存默认内容' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } })
    expect(change).toHaveBeenLastCalledWith(
      expect.objectContaining({ agents: [{ providerId: 'offline', count: 3 }] })
    )
    fireEvent.click(screen.getByRole('button', { name: '移除 offline（不可用）' }))
    expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ agents: [] }))
  })
})
