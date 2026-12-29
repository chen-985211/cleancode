import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { ProjectSidebar } from '../../../../src/contexts/project/presentation/components/ProjectSidebar'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'

const longName = 'this-is-a-very-long-project-name-that-should-wrap-without-ellipsis'
const workbenches = ['alpha', longName, 'tools', 'cli', 'another', 'last'].map((name) =>
  createWorkbenchSnapshot('/tmp/' + name, name, { gitBranch: 'main' })
)
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const menuItem = (name: string | RegExp) => screen.getByRole('menuitem', { name })
function changeStyle(name: string) {
  fireEvent.click(button('项目样式'))
  fireEvent.click(screen.getByRole('menuitemradio', { name }))
}

function setup() {
  const sessions = {
    items: workbenches.slice(0, 2).flatMap(({ project }, i) =>
      ['One', 'Two', 'Three', 'Four'].map((title, index) => ({
        key: project.id + index,
        name: title + i,
        providerName: 'Codex',
        order: index,
        projectId: project.id,
        workspaceId: 'main',
        current: i === 0 && index === 3,
        icon: <i data-testid="provider" />,
        open: vi.fn()
      }))
    ),
    loading: false,
    failed: false,
    retry: vi.fn()
  }
  const props = {
    workbenches,
    currentWorkbench: workbenches[0],
    sessions,
    isDesktopRuntime: true,
    onAddProject: vi.fn(),
    onSelectWorkspace: vi.fn(),
    onArchiveBranchWorkspace: vi.fn(),
    onCheckoutMainBranch: vi.fn(),
    onCreateBranchWorkspace: vi.fn(),
    onRemoveProject: vi.fn(),
    onReorderProject: vi.fn()
  }
  return { props, ...render(<ProjectSidebar {...props} />) }
}

describe('sidebar project and session views', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => window.localStorage.clear())

  it('uses the standard menu keyboard order without committing a style or project on Tab', () => {
    const { props } = setup()
    const style = button('项目样式')
    fireEvent.click(style)
    const menu = screen.getByRole('menu', { name: '项目样式' })
    expect(menu).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowUp' })
    const tree = screen.getByRole('menuitemradio', { name: '树状' })
    expect(tree).toHaveFocus()
    expect(fireEvent.keyDown(tree, { key: 'Tab' })).toBe(true)
    expect(style).toHaveFocus()
    expect(style).toHaveAttribute('aria-expanded', 'false')
    fireEvent.keyDown(style, { key: 'ArrowDown' })
    const tabs = screen.getByRole('menuitemradio', { name: '标签', checked: true })
    expect(tabs).toHaveFocus()
    fireEvent.keyDown(tabs, { key: 'Escape' })
    const current = button(/alpha.*切换项目/)
    fireEvent.click(current)
    const search = screen.getByRole('searchbox')
    expect(fireEvent.keyDown(search, { key: 'Tab', shiftKey: true })).toBe(true)
    expect(current).toHaveFocus()
    expect(current).toHaveAttribute('aria-expanded', 'false')
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
  })

  it('keeps a single add action, wraps text-only tabs and searches beyond the visible set', () => {
    const { props } = setup()
    expect(button('添加项目')).toBeInTheDocument()
    const tabs = screen.getByRole('group', { name: '常用项目' })
    expect(within(tabs).getAllByRole('button')).toHaveLength(4)
    expect(button(longName)).toHaveTextContent(longName)
    expect(screen.queryByRole('button', { name: '新建分支工作区' })).toBeNull()
    expect(screen.getByText('工作区')).toBeInTheDocument()
    fireEvent.click(button(longName))
    expect(props.onSelectWorkspace).toHaveBeenCalledWith(workbenches[1], 'main')
    fireEvent.click(button(/alpha.*切换项目/))
    const search = screen.getByRole('searchbox', { name: '搜索项目' })
    expect(search).toHaveFocus()
    fireEvent.change(search, { target: { value: 'LAST' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(props.onSelectWorkspace).toHaveBeenLastCalledWith(workbenches[5], 'main')
    expect(screen.queryByRole('searchbox')).toBeNull()
  })

  it.each(['标签', '下拉框'])(
    'returns focus to the chosen project in %s after switching from search',
    (style) => {
      const { props, rerender } = setup()
      changeStyle(style)
      fireEvent.click(button(/切换项目/))
      const search = screen.getByRole('searchbox')
      fireEvent.change(search, { target: { value: 'last' } })
      fireEvent.keyDown(search, { key: 'Enter' })
      rerender(<ProjectSidebar {...props} currentWorkbench={workbenches[5]} />)
      expect(button(/切换项目/)).toHaveTextContent('last')
      expect(button(/切换项目/)).toHaveFocus()
    }
  )

  it('does not take keyboard focus back after the user has moved on during a project switch', () => {
    const { props, rerender } = setup()
    fireEvent.click(button('tools'))
    const add = button('添加项目')
    act(() => add.focus())
    rerender(<ProjectSidebar {...props} currentWorkbench={workbenches[2]} />)
    expect(button(/切换项目/)).toHaveTextContent('tools')
    expect(add).toHaveFocus()
  })

  it('keeps pins first without navigating or overwriting the registered order, across styles and remounts', () => {
    const { props, unmount } = setup()
    fireEvent.contextMenu(button('tools'))
    fireEvent.click(menuItem('置顶'))
    expect(screen.getByRole('group', { name: '常用项目' }).firstElementChild).toHaveTextContent(
      'tools'
    )
    changeStyle('下拉框')
    expect(screen.queryByRole('button', { name: '新建分支工作区' })).toBeNull()
    const picker = button(/切换项目.*alpha/)
    fireEvent.click(picker)
    expect(screen.getByText('已置顶')).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
    expect(picker).toHaveFocus()
    changeStyle('树状')
    expect(screen.queryByRole('heading', { name: '工作区' })).toBeNull()
    expect(screen.getAllByRole('group', { name: /^项目 / })[0]).toHaveAccessibleName('项目 tools')
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    expect(props.onReorderProject).not.toHaveBeenCalled()
    unmount()
    setup()
    fireEvent.keyDown(button('tools'), { key: 'F10', shiftKey: true })
    fireEvent.click(menuItem('取消置顶'))
    expect(screen.getAllByRole('group', { name: /^项目 / })[0]).toHaveAccessibleName('项目 alpha')
  })

  it('keeps the selected session in the compact preview and exposes all workspaces in Sessions', () => {
    const { props } = setup()
    expect(button('Four0')).toHaveAttribute('aria-current', 'true')
    expect(screen.getAllByTestId('provider')).toHaveLength(3)
    fireEvent.click(button(/展开另外 1 个会话/))
    expect(screen.getAllByTestId('provider')).toHaveLength(4)
    fireEvent.click(screen.getByRole('radio', { name: '会话' }))
    expect(screen.queryByRole('heading', { name: '工作区' })).toBeNull()
    expect(screen.queryByRole('button', { name: '添加项目' })).toBeNull()
    const list = screen.getByRole('region', { name: '会话' })
    expect(within(list).getAllByTestId('provider')).toHaveLength(8)
    fireEvent.click(within(list).getByRole('button', { name: /Two1.*main/ }))
    expect(props.sessions.items[5].open).toHaveBeenCalledOnce()
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('radio', { name: '项目' }))
    expect(button('Four0')).toHaveAttribute('aria-current', 'true')
  })

  it('right-clicks the dropdown to remove only after confirmation, and routes workspace creation to the clicked tab', async () => {
    const { props } = setup()
    fireEvent.contextMenu(button(longName))
    fireEvent.click(menuItem(/新建工作区/))
    const field = await screen.findByRole('textbox', { name: '分支名称' })
    expect(field).toHaveFocus()
    expect(field.closest('[data-anchored]')).toHaveAttribute('data-side', 'bottom')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(button(longName)).toHaveFocus()
    changeStyle('下拉框')
    fireEvent.contextMenu(button(/切换项目.*alpha/))
    fireEvent.click(menuItem(/从列表移除/))
    expect(props.onRemoveProject).not.toHaveBeenCalled()
    const dialog = screen.getByRole('dialog', { name: '移除项目 alpha' })
    fireEvent.click(within(dialog).getByRole('button', { name: '移除' }))
    expect(props.onRemoveProject).toHaveBeenCalledWith(workbenches[0])
  })

  it('separates disclosure from navigation and supports collapsing nested sessions in the tree', () => {
    const { props } = setup()
    changeStyle('树状')
    fireEvent.click(button('收起项目 tools'))
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    fireEvent.click(button('tools'))
    expect(props.onSelectWorkspace).toHaveBeenCalledWith(workbenches[2], 'main')
    const alpha = screen.getByRole('group', { name: '项目 alpha' })
    const workspace = within(alpha).getByRole('button', { name: /切换到默认工作区 main/ })
    fireEvent.keyDown(workspace, { key: 'ArrowLeft' })
    expect(screen.queryByRole('button', { name: 'Four0' })).toBeNull()
    fireEvent.contextMenu(workspace)
    fireEvent.click(menuItem('展开会话'))
    expect(button('Four0')).toBeInTheDocument()
  })

  it('remembers the history scroll position and reveals a reselected session inside a collapsed project', () => {
    const { props } = setup()
    changeStyle('树状')
    fireEvent.click(button('收起项目 alpha'))
    const view = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
    const history = () => screen.getByRole('region', { name: '会话' })
    view('会话')
    fireEvent.scroll(history(), { target: { scrollTop: 120 } })
    view('项目')
    expect(button('展开项目 alpha')).toHaveAttribute('aria-expanded', 'false')
    view('会话')
    expect(history().scrollTop).toBe(120)
    fireEvent.click(within(history()).getByRole('button', { name: /Four0/ }))
    expect(props.sessions.items[3].open).toHaveBeenCalledOnce()
    view('项目')
    expect(button('收起项目 alpha')).toHaveAttribute('aria-expanded', 'true')
    expect(button('Four0')).toHaveAttribute('aria-current', 'true')
  })

  it('handles repeated workspace shortcuts once each, even from Sessions, without replay on style change', () => {
    const { props, rerender } = setup()
    const intent = {
      id: 1,
      projectId: workbenches[0].project.id,
      type: 'createBranchWorkspace' as const
    }
    fireEvent.click(screen.getByRole('radio', { name: '会话' }))
    rerender(<ProjectSidebar {...props} intent={intent} />)
    expect(screen.getByRole('radio', { name: '项目' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('textbox', { name: '分支名称' })).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    changeStyle('树状')
    expect(screen.queryByRole('textbox', { name: '分支名称' })).toBeNull()
    fireEvent.click(button('收起项目 alpha'))
    rerender(<ProjectSidebar {...props} intent={{ ...intent, id: 2 }} />)
    expect(button('收起项目 alpha')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('textbox', { name: '分支名称' })).toHaveFocus()
  })

  it('preserves source order in the workspace preview while history puts visits first', () => {
    const { props, rerender } = setup()
    const names = () =>
      [...document.querySelectorAll('.workspace-sessions .sidebar-session')].map(
        (node) => node.textContent
      )
    expect(names()).toEqual(['One0', 'Two0', 'Four0'])
    expect(button('Four0')).toHaveAccessibleDescription('Codex')
    const items = props.sessions.items.map((item, index) => ({ ...item, current: index === 2 }))
    rerender(<ProjectSidebar {...props} sessions={{ ...props.sessions, items }} />)
    expect(names()).toEqual(['One0', 'Three0', 'Four0'])
    fireEvent.click(button(/展开另外/))
    expect(names()).toEqual(['One0', 'Two0', 'Three0', 'Four0'])
    fireEvent.click(screen.getByRole('radio', { name: '会话' }))
    const list = screen.getByRole('region', { name: '会话' })
    expect(within(list).getAllByRole('button')[0]).toHaveTextContent('Three0')
    expect(within(list).getAllByRole('button')[1]).toHaveTextContent('Four0')
  })

  it('keeps a selected project outside four pins, drops stale pins and clears history on last removal', () => {
    const storage = 'cleancode.project-sidebar'
    const pins = workbenches.slice(1, 5).map((item) => item.project.id)
    localStorage.setItem(
      storage,
      JSON.stringify({ version: 1, style: 'unknown', pinned: ['old', ...pins, pins[0]] })
    )
    const { props, rerender, unmount } = setup()
    const tabs = screen.getByRole('group', { name: '常用项目' })
    expect(within(tabs).getAllByRole('button')).toHaveLength(5)
    expect(button(/alpha.*切换项目/)).toHaveAttribute('aria-pressed', 'true')
    expect(JSON.parse(localStorage.getItem(storage)!).pinned).toEqual(pins)
    rerender(
      <ProjectSidebar {...props} workbenches={[]} currentWorkbench={null} sessions={undefined} />
    )
    expect(JSON.parse(localStorage.getItem(storage)!)).toMatchObject({
      pinned: [],
      tabs: [],
      recent: [],
      visits: []
    })
    changeStyle('下拉框')
    unmount()
    setup()
    expect(button(/切换项目.*alpha/)).toBeInTheDocument()
  })

  it('does not erase persisted preferences before the project registry arrives', () => {
    const storage = 'cleancode.project-sidebar'
    localStorage.setItem(storage, 'broken')
    const { props, unmount } = setup()
    expect(screen.getByRole('group', { name: '常用项目' })).toBeVisible()
    unmount()
    localStorage.setItem(
      storage,
      JSON.stringify({ version: 1, style: 'tree', pinned: [workbenches[2].project.id] })
    )
    const { rerender } = render(
      <ProjectSidebar {...props} workbenches={[]} currentWorkbench={null} />
    )
    rerender(<ProjectSidebar {...props} />)
    expect(screen.getAllByRole('group', { name: /^项目 / })[0]).toHaveAccessibleName('项目 tools')
  })
})
