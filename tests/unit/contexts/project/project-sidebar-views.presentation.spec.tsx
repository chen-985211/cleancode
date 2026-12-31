import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { createDeferred } from '../../../fixtures/deferred'
import { ProjectSidebar } from '../../../../src/contexts/project/presentation/components/ProjectSidebar'
import { motionPreferenceStore } from '../../../../src/presentation/shared/motion/motionPreference'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'

const longName = 'this-is-a-very-long-project-name-that-should-wrap-without-ellipsis'
const workbenches = ['alpha', longName, 'tools', 'cli', 'another', 'last'].map((name) =>
  createWorkbenchSnapshot('/tmp/' + name, name, { gitBranch: 'main' })
)
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const menuItem = (name: string | RegExp) => screen.getByRole('menuitem', { name })
function openSessions() {
  fireEvent.click(screen.getByRole('radio', { name: '会话' }))
  return screen.getByRole('region', { name: '会话' })
}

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

  it('keeps a single add action, wraps all text-only tabs and searches the full set', () => {
    const { props } = setup()
    expect(button('添加项目')).toBeInTheDocument()
    const tabs = screen.getByRole('group', { name: '项目标签' })
    expect(within(tabs).getAllByRole('button')).toHaveLength(workbenches.length)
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

  it('does not remeasure the unchanged project/session switch during project selection', () => {
    const { props, rerender } = setup()
    const segment = screen.getByRole('radiogroup')
    const measure = vi.fn(() => 240)
    Object.defineProperty(segment, 'clientWidth', { configurable: true, get: measure })

    rerender(<ProjectSidebar {...props} currentWorkbench={workbenches[2]} />)
    expect(button(/tools.*切换项目/)).toHaveAttribute('aria-pressed', 'true')
    expect(measure).not.toHaveBeenCalled()
    expect(openSessions()).toBeVisible()
  })

  it('does not rebuild workspaces or visible Agent rows for pending project feedback', async () => {
    const { props, rerender } = setup()
    const current = workbenches[0]!
    const branches = vi.fn(() => current.gitBranches)
    const active = {
      ...current,
      get gitBranches() {
        return branches()
      }
    }
    rerender(
      <ProjectSidebar
        {...props}
        currentWorkbench={active}
        workbenches={[active, ...workbenches.slice(1)]}
      />
    )
    branches.mockClear()
    const selection = createDeferred<void>()
    props.onSelectWorkspace.mockReturnValueOnce(selection.promise)
    const provider = vi.fn(() => 'Codex')
    Object.defineProperty(props.sessions.items[0]!, 'providerName', {
      configurable: true,
      get: provider
    })
    const tools = button('tools')
    fireEvent.click(tools)
    expect(tools).toHaveAttribute('aria-busy', 'true')
    await act(async () => selection.resolve())
    expect(provider).not.toHaveBeenCalled()
    expect(branches).not.toHaveBeenCalled()
  })

  it('selects immediately and returns the same background and pressed state on failure', async () => {
    const { props, container, rerender } = setup()
    const background = () => container.querySelector<HTMLElement>('.project-switch__selection')!
    const start = background()
    const origin = start.style.positionAnchor
    expect(origin).toBeTruthy()
    props.onSelectWorkspace.mockRejectedValueOnce(new Error('switch failed'))
    const tools = button('tools')
    const target = tools.closest<HTMLElement>('.project-switch__tab')!.style.anchorName
    expect(target).not.toBe(origin)
    fireEvent.click(tools)
    expect(tools).toHaveAttribute('aria-busy', 'true')
    expect(tools).toHaveAttribute('aria-pressed', 'true')
    expect(button('alpha')).toHaveAttribute('aria-pressed', 'false')
    expect(background()).toBe(start)
    expect(start.style.positionAnchor).toBe(target)
    await act(async () => Promise.resolve())
    expect(tools).not.toHaveAttribute('aria-busy')
    expect(tools).toHaveAttribute('aria-pressed', 'false')
    expect(button(/alpha.*切换项目/)).toHaveAttribute('aria-pressed', 'true')
    expect(start.style.positionAnchor).toBe(origin)
    expect(background()).toBe(start)
    rerender(<ProjectSidebar {...props} currentWorkbench={workbenches[2]} />)
    expect(button(/tools.*切换项目/)).toHaveAttribute('aria-pressed', 'true')
    expect(start.style.positionAnchor).toBe(target)
    expect(background()).toBe(start)
    changeStyle('下拉框')
    expect(background()).toBeNull()
  })

  it('only scrolls the latest confirmed selection in the next frame without retaking focus', async () => {
    const { props, rerender, container } = setup()
    const picker = container.querySelector('.project-switch')!
    const measure = vi.fn(() => 260)
    Object.defineProperty(picker, 'scrollHeight', { get: measure })
    const tools = button('tools')
    const cli = button('cli')
    const scrollTools = vi.fn()
    const scrollCli = vi.fn()
    tools.scrollIntoView = scrollTools
    cli.scrollIntoView = scrollCli
    tools.focus()
    fireEvent.click(tools)
    rerender(<ProjectSidebar {...props} currentWorkbench={workbenches[2]} />)
    expect(tools).toHaveFocus()
    rerender(<ProjectSidebar {...props} currentWorkbench={workbenches[3]} />)
    expect(measure).not.toHaveBeenCalled()
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    expect(measure).toHaveBeenCalledTimes(1)
    expect(scrollTools).not.toHaveBeenCalled()
    expect(scrollCli).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })
    expect(tools).toHaveFocus()
  })

  it('anchors directly without layout reads or animation when motion is reduced', () => {
    const preference = vi.spyOn(motionPreferenceStore, 'getSnapshot').mockReturnValue(true)
    try {
      const { container, props, rerender } = setup()
      const marker = container.querySelector<HTMLElement>('.project-switch__selection')!
      const target = button('tools').closest<HTMLElement>('.project-switch__tab')!
      const animate = vi.fn()
      Object.defineProperty(marker, 'animate', { value: animate })
      const measure = vi.spyOn(marker, 'getBoundingClientRect')
      rerender(<ProjectSidebar {...props} currentWorkbench={workbenches[2]} />)
      expect(marker.style.positionAnchor).toBe(target.style.anchorName)
      expect(measure).not.toHaveBeenCalled()
      expect(animate).not.toHaveBeenCalled()
    } finally {
      preference.mockRestore()
    }
  })

  it('keeps all tabs in place when a search selection fails without committing history', async () => {
    const { props } = setup()
    const before = window.localStorage.getItem('cleancode.project-sidebar')
    const tabs = () =>
      Array.from(document.querySelectorAll('.project-switch__name'), (el) => el.textContent)
    const initial = tabs()
    expect(initial).toContain('last')
    props.onSelectWorkspace.mockRejectedValueOnce(new Error('failed'))
    fireEvent.click(button(/alpha.*切换项目/))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'last' }))
    expect(button(/last.*切换项目/)).toHaveAttribute('aria-pressed', 'true')
    expect(tabs()).toEqual(initial)
    expect(window.localStorage.getItem('cleancode.project-sidebar')).toBe(before)
    await act(async () => Promise.resolve())
    expect(tabs()).toEqual(initial)
    expect(button(/alpha.*切换项目/)).toHaveAttribute('aria-pressed', 'true')
    expect(window.localStorage.getItem('cleancode.project-sidebar')).toBe(before)
  })

  it('acknowledges pending switches immediately and lets a click back on the current tab win', async () => {
    const { props } = setup()
    const first = createDeferred<void>()
    const second = createDeferred<void>()
    props.onSelectWorkspace.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const alpha = button(/alpha.*切换项目/)
    const tools = button('tools')
    fireEvent.click(tools)
    expect(tools).toHaveAttribute('aria-busy', 'true')
    expect(tools).toHaveAttribute('aria-pressed', 'true')
    expect(alpha).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(alpha)
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(props.onSelectWorkspace).toHaveBeenLastCalledWith(workbenches[0], 'main')
    expect(alpha).toHaveAttribute('aria-busy', 'true')
    expect(alpha).toHaveAttribute('aria-pressed', 'true')
    await act(async () => first.resolve())
    expect(alpha).toHaveAttribute('aria-busy', 'true')
    expect(alpha).toHaveAttribute('aria-pressed', 'true')
    await act(async () => second.resolve())
    expect(alpha).not.toHaveAttribute('aria-busy')
    expect(tools).not.toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(alpha)
    expect(screen.getByRole('searchbox')).toHaveFocus()
  })

  it('lets the current dropdown choice supersede an unfinished navigation', async () => {
    const { props } = setup()
    changeStyle('下拉框')
    const picker = button(/切换项目.*alpha/)
    const choose = (name: string) => {
      fireEvent.click(picker)
      fireEvent.click(button(name))
    }
    choose('alpha')
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    const first = createDeferred<void>()
    const last = createDeferred<void>()
    props.onSelectWorkspace.mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise)
    choose('tools')
    expect(picker).toHaveAttribute('aria-busy', 'true')
    expect(picker).toHaveTextContent('tools')
    choose('alpha')
    expect(picker).toHaveTextContent('alpha')
    expect(props.onSelectWorkspace).toHaveBeenCalledTimes(2)
    expect(props.onSelectWorkspace).toHaveBeenLastCalledWith(workbenches[0], 'main')
    await act(async () => first.resolve())
    expect(picker).toHaveAttribute('aria-busy', 'true')
    await act(async () => last.resolve())
    expect(picker).not.toHaveAttribute('aria-busy')
    expect(picker).toHaveFocus()
  })

  it('keeps pins first without navigating or overwriting the registered order, across styles and remounts', () => {
    const { props, unmount } = setup()
    const shape = (icon: SVGSVGElement) =>
      Array.from(icon.querySelectorAll('path'), (path) => path.getAttribute('d'))
    fireEvent.contextMenu(button('tools'))
    const outline = menuItem('置顶').querySelector('svg')!
    expect(outline).toHaveAttribute('fill', 'none')
    fireEvent.click(menuItem('置顶'))
    const pinned = button('tools').querySelector<SVGSVGElement>('.sidebar-pin')!
    expect(pinned).toHaveAttribute('fill', 'currentColor')
    expect(shape(pinned)).toEqual(shape(outline))
    expect(
      within(screen.getByRole('group', { name: '项目标签' })).getAllByRole('button')[0]
    ).toHaveTextContent('tools')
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
    const unpin = menuItem('取消置顶').querySelector('svg')!
    expect(unpin).toHaveAttribute('fill', 'currentColor')
    expect(shape(unpin)).toEqual(shape(outline))
    fireEvent.click(menuItem('取消置顶'))
    expect(button('tools').querySelector('.sidebar-pin')).toBeNull()
    expect(screen.getAllByRole('group', { name: /^项目 / })[0]).toHaveAccessibleName('项目 alpha')
  })

  it('shows the active project’s Agents in tabs and exposes all workspaces in Sessions', () => {
    const { props } = setup()
    expect(button('Four0')).toHaveAttribute('aria-current', 'true')
    expect(screen.queryByRole('button', { name: /展开另外|^收起$/ })).toBeNull()
    expect(screen.getAllByTestId('provider')).toHaveLength(4)
    const list = openSessions()
    expect(screen.queryByRole('heading', { name: '工作区' })).toBeNull()
    fireEvent.click(button('添加项目'))
    expect(props.onAddProject).toHaveBeenCalledOnce()
    expect(button(/切换项目.*alpha/)).toBeVisible()
    expect(within(list).getAllByTestId('provider')).toHaveLength(8)
    const row = within(list).getByRole('button', { name: /Two1.*main/ })
    expect(row.textContent).toBe('Two1')
    expect(row).toHaveAccessibleName(new RegExp(longName + ' / main'))
    expect(row).toHaveAccessibleDescription('Codex')
    expect(within(list).queryByText(/main/)).toBeNull()
    fireEvent.click(row)
    expect(props.sessions.items[5].open).toHaveBeenCalledOnce()
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('radio', { name: '项目' }))
    expect(button('Four0')).toHaveAttribute('aria-current', 'true')
  })

  it('reuses a long session list on hover, keyboard focus and navigation status changes', () => {
    const { props, rerender } = setup()
    const readProvider = vi.fn(() => 'Codex')
    const items = Array.from({ length: 120 }, (_, index) => ({
      ...props.sessions.items[5]!,
      key: 'remote-' + index,
      name: 'Transcript ' + index,
      get providerName() {
        return index === 119 ? readProvider() : 'Codex'
      }
    }))
    const sessions = { ...props.sessions, items }
    rerender(<ProjectSidebar {...props} sessions={{ ...sessions, loading: true }} />)
    const list = openSessions()
    const last = list.querySelectorAll('button')[119]!
    expect(last).toHaveTextContent('Transcript 119')
    readProvider.mockClear()
    fireEvent.pointerMove(list.querySelector('button')!, { pointerType: 'mouse', buttons: 0 })
    expect(readProvider).not.toHaveBeenCalled()
    act(() => last.focus())
    readProvider.mockClear()
    rerender(<ProjectSidebar {...props} sessions={sessions} />)
    expect(list).toHaveAttribute('aria-busy', 'false')
    expect(last).toHaveFocus()
    expect(readProvider).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('radio', { name: '项目' }))
    fireEvent.transitionEnd(list)
    expect(screen.queryByRole('region', { name: '会话' })).toBeNull()
    const reopened = openSessions()
    expect(reopened.querySelectorAll('button')[119]).toBe(last)
    expect(readProvider).not.toHaveBeenCalled()
    fireEvent.click(last)
    expect(items[119]!.open).toHaveBeenCalledOnce()
  })

  it('right-clicks the dropdown to remove only after confirmation, and routes workspace creation to the clicked tab', async () => {
    const { props } = setup()
    fireEvent.contextMenu(button(longName))
    fireEvent.click(menuItem('新建Worktree…'))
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
    fireEvent.click(button('tools'))
    expect(button('tools')).toHaveAttribute('aria-expanded', 'true')
    expect(button('收起项目 tools')).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(button('tools'))
    expect(button('展开项目 tools')).toHaveAttribute('aria-expanded', 'false')
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    const alpha = screen.getByRole('group', { name: '项目 alpha' })
    const workspace = within(alpha).getByRole('button', { name: /切换到默认工作区 main/ })
    fireEvent.keyDown(workspace, { key: 'ArrowLeft' })
    expect(screen.queryByRole('button', { name: 'Four0' })).toBeNull()
    fireEvent.contextMenu(workspace)
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.keyDown(workspace, { key: 'ArrowRight' })
    expect(button('Four0')).toBeInTheDocument()
  })

  it.each(['标签', '下拉框', '树状'])(
    'separates Agent disclosure, workspace navigation and Agent location in %s',
    (style) => {
      const { props } = setup()
      changeStyle(style)
      const project = within(screen.getByRole('group', { name: '项目 alpha' }))
      const select = project.getByRole('button', { name: /切换到默认工作区 main/ })
      if (style === '树状') fireEvent.click(project.getByRole('button', { name: /展开会话/ }))
      const fold = project.getByRole('button', { name: /收起会话.*main/ })
      expect(fold).toHaveAttribute('aria-expanded', 'true')
      expect(project.getAllByTestId('provider')).toHaveLength(4)
      fireEvent.click(fold)
      expect(fold).toHaveAttribute('aria-expanded', 'false')
      expect(project.queryByRole('button', { name: 'Four0' })).toBeNull()
      const group = project.getAllByTestId('provider')[0]!.closest('[inert]')
      expect(group).toHaveAttribute('aria-hidden', 'true')
      expect(props.onSelectWorkspace).not.toHaveBeenCalled()
      expect(props.sessions.items[3].open).not.toHaveBeenCalled()
      if (style === '树状') expect(screen.queryByRole('button', { name: 'Four1' })).toBeNull()
      fireEvent.keyDown(select, { key: 'ArrowRight' })
      expect(fold).toHaveAttribute('aria-expanded', 'true')
      fireEvent.click(button('Two0'))
      expect(props.sessions.items[1].open).toHaveBeenCalledOnce()
      expect(props.onSelectWorkspace).not.toHaveBeenCalled()
      fireEvent.click(select)
      expect(props.onSelectWorkspace).toHaveBeenCalledExactlyOnceWith(workbenches[0], 'main')
    }
  )

  it('reverses the session disclosure from its live height without replacing Agent links', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    try {
      setup()
      const fold = button(/收起会话.*main/)
      const agent = button('Four0')
      fireEvent.click(fold)
      const group = agent.closest<HTMLElement>('[inert]')
      expect(group).toBeInTheDocument()
      const progress = () =>
        parseFloat(group!.style.getPropertyValue('--project-disclosure-progress'))
      act(() => vi.advanceTimersByTime(80))
      const mid = progress()
      expect(mid).toBeGreaterThan(0)
      expect(mid).toBeLessThan(1)
      fireEvent.click(fold)
      expect(button('Four0')).toBe(agent)
      expect(progress()).toBe(mid)
      act(() => vi.advanceTimersByTime(1000))
      expect(progress()).toBe(1)
      fireEvent.click(fold)
      act(() => vi.advanceTimersByTime(1000))
      expect(progress()).toBe(0)
      expect(group).toHaveAttribute('aria-hidden', 'true')
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps an explicit Agent collapse when opening the workspace itself', () => {
    const { props, rerender } = setup()
    const fold = button(/收起会话.*main/)
    fireEvent.click(fold)
    fireEvent.click(button(/切换到默认工作区 main/))
    expect(props.onSelectWorkspace).toHaveBeenCalledExactlyOnceWith(workbenches[0], 'main')
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    const sessions = {
      ...props.sessions,
      items: props.sessions.items.map((item) => ({ ...item, current: false }))
    }
    rerender(<ProjectSidebar {...props} sessions={sessions} />)
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Four0' })).toBeNull()
    rerender(<ProjectSidebar {...props} />)
    expect(fold).toHaveAttribute('aria-expanded', 'true')
    expect(button('Four0')).toHaveAttribute('aria-current', 'true')
  })

  it('folds the whole project on its name without leaving the current workspace', () => {
    const { props } = setup()
    changeStyle('树状')
    screen.getAllByRole('button', { name: /展开会话/ }).forEach((row) => fireEvent.click(row))
    fireEvent.click(button('alpha'))
    expect(screen.queryByRole('button', { name: 'Four0' })).toBeNull()
    expect(button('Four1')).toBeInTheDocument()
    expect(button('alpha')).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button('alpha'))
    expect(button('Four0')).toHaveAttribute('aria-current', 'true')
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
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

  it('keeps browsing in place and promotes only completed Agents in Sessions', () => {
    const { props, rerender, unmount } = setup()
    const workspace = () => document.querySelector('.workspace-sessions')
    expect(workspace()).toHaveTextContent('One0Two0Three0Four0')
    expect(button('Four0')).toHaveAccessibleDescription('Codex')
    const list = openSessions()
    const rows = () => Array.from(list.querySelectorAll('button'), (row) => row.textContent)
    const before = props.sessions.items.map((item) => item.name)
    expect(rows()).toEqual(before)
    const third = within(list).getByRole('button', { name: /Three0/ })
    fireEvent.click(third)
    const items = props.sessions.items.map((item, index) => ({ ...item, current: index === 2 }))
    rerender(<ProjectSidebar {...props} sessions={{ ...props.sessions, items }} />)
    expect(rows()).toEqual(before)
    const sessions = { ...props.sessions, items, completedKeys: [items[5]!.key] }
    rerender(<ProjectSidebar {...props} sessions={sessions} />)
    expect(rows()).toEqual(['Two1', ...before.filter((name) => name !== 'Two1')])
    expect(third).toHaveAttribute('aria-current', 'true')
    fireEvent.click(screen.getByRole('radio', { name: '项目' }))
    expect(workspace()).toHaveTextContent('One0Two0Three0Four0')
    unmount()
    setup()
    expect(openSessions().textContent).toMatch(/^Two1One0/)
  })

  it('uses every registered project across layouts even with old tab slots and a reordered list', () => {
    const key = 'cleancode.project-sidebar'
    const ids = workbenches.map((item) => item.project.id)
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        pinned: [ids[2]],
        tabs: [ids[0], ids[1], 'gone', ids[3]],
        recent: [ids[5]]
      })
    )
    const { props, rerender } = setup()
    const tabs = () =>
      within(screen.getByRole('group', { name: '项目标签' }))
        .getAllByRole('button')
        .map((tab) => tab.textContent)
    const names = ['tools', 'alpha', longName, 'cli', 'another', 'last']
    expect(tabs()).toEqual(names)
    changeStyle('树状')
    expect(
      screen.getAllByRole('group', { name: /^项目 / }).map((row) => row.getAttribute('aria-label'))
    ).toEqual(names.map((name) => '项目 ' + name))
    changeStyle('下拉框')
    fireEvent.click(button(/切换项目.*alpha/))
    const picker = within(screen.getByRole('dialog'))
    expect(picker.getAllByRole('button').map((choice) => choice.textContent)).toEqual([
      'tools',
      'alpha',
      'last',
      longName,
      'cli',
      'another'
    ])
    expect(picker.getByRole('button', { name: 'alpha', current: true })).toBeVisible()
    fireEvent.keyDown(picker.getByRole('searchbox'), { key: 'Escape' })
    changeStyle('标签')
    expect(tabs()).toEqual(names)
    expect(button(/alpha.*切换项目/)).toHaveAttribute('aria-pressed', 'true')
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    rerender(
      <ProjectSidebar
        {...props}
        workbenches={[...workbenches].reverse().filter((item) => item.project.name !== 'cli')}
      />
    )
    expect(tabs()).toEqual(['tools', 'last', 'another', longName, 'alpha'])
    expect(JSON.parse(localStorage.getItem(key)!)).not.toHaveProperty('tabs')
  })

  it('keeps a selected project outside four pins, drops stale pins and clears history on last removal', () => {
    const storage = 'cleancode.project-sidebar'
    const pins = workbenches.slice(1, 5).map((item) => item.project.id)
    localStorage.setItem(
      storage,
      JSON.stringify({ version: 1, style: 'unknown', pinned: ['old', ...pins, pins[0]] })
    )
    const { props, rerender, unmount } = setup()
    const tabs = screen.getByRole('group', { name: '项目标签' })
    expect(within(tabs).getAllByRole('button')).toHaveLength(workbenches.length)
    expect(button(/alpha.*切换项目/)).toHaveAttribute('aria-pressed', 'true')
    expect(JSON.parse(localStorage.getItem(storage)!).pinned).toEqual(pins)
    rerender(
      <ProjectSidebar {...props} workbenches={[]} currentWorkbench={null} sessions={undefined} />
    )
    expect(JSON.parse(localStorage.getItem(storage)!)).toMatchObject({
      pinned: [],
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
    expect(screen.getByRole('group', { name: '项目标签' })).toBeVisible()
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
