import { act, fireEvent, render, screen, within } from '@testing-library/react'
import packageJson from '../../../package.json'
import { WorkspaceDefaultsPicker } from '../../../src/contexts/project/presentation/components/WorkspaceDefaultsPicker'
import { SettingsHarness } from '../../fixtures/presentation/SettingsHarness'

const settingsCategories = [
  '通用',
  '用户界面',
  '快捷键',
  '通知',
  '工作区',
  '终端',
  'Agent',
  'CleanCode MCP',
  '问题反馈',
  '关于'
]

describe('application settings', () => {
  it('keeps the icon-only back action named and explains it on hover', async () => {
    render(<SettingsHarness initiallyOpen />)
    const back = screen.getByRole('button', { name: '返回工作区' })
    expect(back).toHaveTextContent(/^$/)
    expect(back.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.pointerMove(back, { pointerType: 'mouse' })
    expect(await screen.findByRole('tooltip')).toHaveTextContent('返回工作区')
  })

  it('opens TODO settings under User interface and restores the drop action on the next visit', () => {
    const view = render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
    const group = screen.getByRole('radiogroup', { name: '拖放到 Agent 时' })
    expect(within(group).getByRole('radio', { name: '填入输入框' })).toBeChecked()
    expect(group).not.toHaveAttribute('aria-describedby')
    fireEvent.click(within(group).getByRole('radio', { name: '直接发送' }))
    expect(group).toHaveAccessibleDescription('松手后，待办内容和输入框中已有的文字会一起发送。')
    view.unmount()
    render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
    expect(screen.getByRole('radio', { name: '直接发送' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: '填入输入框' }))
  })

  it('includes the final file list field when wrapping keyboard focus', () => {
    render(
      <SettingsHarness
        initiallyOpen
        workspaceDefaultsSettings={
          <>
            <input aria-label="前缀" />
            <textarea aria-label="文件列表" />
          </>
        }
      />
    )
    fireEvent.click(screen.getByRole('button', { name: '工作区' }))
    const back = screen.getByRole('button', { name: '返回工作区' })
    const files = screen.getByRole('textbox', { name: '文件列表' })
    back.focus()
    fireEvent.keyDown(back, { key: 'Tab', shiftKey: true })
    expect(files).toHaveFocus()
    fireEvent.keyDown(files, { key: 'Tab' })
    expect(back).toHaveFocus()
  })

  it('wraps focus at the active segment, skipping controls outside the Tab order', () => {
    render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
    const back = screen.getByRole('button', { name: '返回工作区' })
    back.focus()
    fireEvent.keyDown(back, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toHaveAttribute('aria-checked', 'true')
    expect(document.activeElement).toHaveAttribute('tabindex', '0')
  })

  it.each(['container', 'option', 'empty'] as const)(
    'keeps focus inside settings when Tab closes the last picker from its %s',
    (focus) => {
      render(
        <SettingsHarness
          initiallyOpen
          workspaceDefaultsSettings={
            <WorkspaceDefaultsPicker
              label="添加模板"
              groups={[
                {
                  name: '模板',
                  empty: '尚无模板',
                  choices: focus === 'empty' ? [] : [{ id: 'test', name: 'Test', selected: false }]
                }
              ]}
              onAdd={vi.fn()}
            />
          }
        />
      )
      fireEvent.click(screen.getByRole('button', { name: '工作区' }))
      const trigger = screen.getByRole('button', { name: '添加模板' })
      fireEvent.click(trigger)
      if (focus === 'option') fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' })
      const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
      fireEvent(document.activeElement!, tab)
      expect(tab.defaultPrevented).toBe(true)
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: '返回工作区' })).toHaveFocus()
      expect(screen.getByRole('dialog', { name: '设置' })).toContainElement(
        document.activeElement as HTMLElement
      )
    }
  )

  it('restores the platform-specific Alt arrow default for a single navigation action', () => {
    render(<SettingsHarness initiallyOpen platform="other" />)
    fireEvent.click(screen.getByRole('button', { name: '恢复“选择左侧节点”的默认快捷键' }))
    expect(screen.getByRole('button', { name: '修改“选择左侧节点”快捷键' })).toHaveTextContent(
      'Alt←'
    )
  })
  it('projects the default navigation selection when the delayed settings surface first mounts', () => {
    const offsetWidth = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute('data-selection-motion-option') ? 180 : 0
      })
    const offsetHeight = vi
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute('data-selection-motion-option') ? 40 : 0
      })

    try {
      render(<SettingsHarness />)
      fireEvent.click(screen.getByRole('button', { name: '设置' }))

      const navigation = screen.getByRole('navigation', { name: '设置导航' })
      const indicator = navigation.querySelector('.application-settings-navigation__selection')

      expect(navigation).toHaveAttribute('data-selection-motion-ready', 'true')
      expect(indicator).toHaveAttribute('data-selection-motion-state', 'settled')
      expect(
        (indicator as HTMLElement).style.getPropertyValue('--cc-selection-motion-height')
      ).toBe('40px')
      expect((indicator as HTMLElement).style.getPropertyValue('--cc-selection-motion-width')).toBe(
        '180px'
      )
      expect(screen.getByRole('button', { name: '快捷键' })).toHaveAttribute('aria-current', 'page')
    } finally {
      offsetWidth.mockRestore()
      offsetHeight.mockRestore()
    }
  })

  it('opens a focused settings overlay while keeping the workbench mounted and inert', () => {
    render(
      <>
        <aside className="project-sidebar" aria-label="项目区域" />
        <section className="app-shell__workspace" aria-label="工作区状态">
          保留的终端状态
        </section>
        <SettingsHarness />
      </>
    )

    const trigger = screen.getByRole('button', { name: '设置' })
    expect(trigger).toHaveAttribute('aria-label', '设置')
    fireEvent.pointerDown(trigger, { pointerType: 'mouse' })
    fireEvent.click(trigger)

    const dialog = screen.getByRole('dialog', { name: '设置' })
    expect(dialog).toHaveClass('application-settings-surface')
    expect(dialog).toHaveClass('overlay-surface-motion--fullscreen')
    expect(dialog).not.toHaveAttribute('data-surface-spring-preset')
    expect(dialog).toHaveAttribute('data-surface-motion-state', 'opening')
    expect(screen.getByText('保留的终端状态')).toBeInTheDocument()
    expect(screen.getByLabelText('项目区域').inert).toBe(true)
    expect(screen.getByLabelText('工作区状态').inert).toBe(true)
    const settingsNavigation = screen.getByRole('navigation', { name: '设置导航' })
    expect(
      within(settingsNavigation)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(settingsCategories)
    expect(
      within(settingsNavigation).getByRole('button', { name: 'Agent' }).querySelector('svg')
    ).toHaveAttribute('data-icon-glyph', 'agent-spark')
    expect(screen.getByRole('button', { name: '快捷键' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: '快捷键' })).toBeInTheDocument()
    expect(
      screen.queryByText('自定义 cleancode 中常用操作的按键组合。更改会立即生效。')
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '修改“切换侧边栏”快捷键' })).toHaveTextContent('⌘B')
    const projectShortcuts = screen.getByRole('group', { name: '项目与工作区' })
    expect(
      within(projectShortcuts).getByRole('button', { name: '修改“添加项目”快捷键' })
    ).toHaveTextContent('⌘O')
    expect(
      within(projectShortcuts).getByRole('button', { name: '修改“下一个工作区”快捷键' })
    ).toHaveTextContent('⌘⇧↓')
    const canvasShortcuts = screen.getByRole('group', { name: '画布' })
    expect(
      within(canvasShortcuts).getByRole('button', { name: '修改“选择左侧节点”快捷键' })
    ).toHaveTextContent('⌘←')
    expect(screen.getByRole('button', { name: '返回工作区' })).toHaveFocus()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(screen.queryByRole('dialog', { name: '设置' })).not.toBeInTheDocument()
    expect(dialog).toHaveAttribute('data-surface-motion-state', 'closing')
    expect(dialog).toHaveAttribute('inert')
    expect(screen.getByText('保留的终端状态')).toBeInTheDocument()
    expect(screen.getByLabelText('项目区域').inert).toBe(false)
    expect(screen.getByLabelText('工作区状态').inert).toBe(false)

    fireEvent.transitionEnd(dialog, { propertyName: 'opacity' })

    expect(dialog).not.toBeInTheDocument()
    expect(screen.getByLabelText('项目区域').inert).toBe(false)
    expect(screen.getByLabelText('工作区状态').inert).toBe(false)
    expect(trigger).toHaveFocus()
  })

  it('records a safe binding and rejects conflicts without replacing the previous value', () => {
    render(<SettingsHarness initiallyOpen />)

    const terminalRecorder = screen.getByRole('button', {
      name: '修改“新建终端”快捷键'
    })
    expect(within(terminalRecorder).getAllByText(/⌘|T/)).toHaveLength(2)
    expect(terminalRecorder).not.toHaveTextContent('⇧')
    expect(terminalRecorder).toHaveAttribute('data-selection-motion-state', 'closed')
    expect(terminalRecorder.style.getPropertyValue('--cc-selection-motion-progress')).toBe('0')

    fireEvent.click(terminalRecorder)
    expect(terminalRecorder).toHaveAttribute('aria-pressed', 'true')
    expect(terminalRecorder).toHaveAttribute('data-selection-motion-state', 'opening')
    expect(terminalRecorder).toHaveTextContent('请按下新的快捷键')

    fireEvent.keyDown(terminalRecorder, { key: 'a', metaKey: true, shiftKey: true })

    expect(screen.getByRole('alert')).toHaveTextContent('该快捷键已分配给“新建 Agent”')
    expect(terminalRecorder).toHaveTextContent('请按下新的快捷键')

    fireEvent.keyDown(terminalRecorder, { altKey: true, key: 't', metaKey: true })

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(terminalRecorder).toHaveAttribute('aria-pressed', 'false')
    expect(terminalRecorder).toHaveTextContent('⌘')
    expect(terminalRecorder).toHaveTextContent('⌥')
    expect(terminalRecorder).toHaveTextContent('T')
  })

  it('supports clearing, per-command reset, and resetting the whole catalog', () => {
    render(<SettingsHarness initiallyOpen />)

    const agentRecorder = screen.getByRole('button', { name: '修改“新建 Agent”快捷键' })
    fireEvent.click(agentRecorder)
    fireEvent.keyDown(agentRecorder, { key: 'Delete' })
    expect(agentRecorder).toHaveTextContent('未分配')

    fireEvent.click(screen.getByRole('button', { name: '恢复“新建 Agent”的默认快捷键' }))
    expect(agentRecorder).toHaveTextContent('⌘')
    expect(agentRecorder).toHaveTextContent('⇧')
    expect(agentRecorder).toHaveTextContent('A')

    const terminalRecorder = screen.getByRole('button', { name: '修改“新建终端”快捷键' })
    fireEvent.click(terminalRecorder)
    fireEvent.click(screen.getByRole('button', { name: '清除“新建终端”的快捷键' }))
    expect(terminalRecorder).toHaveAttribute('aria-pressed', 'false')
    expect(terminalRecorder).toHaveTextContent('未分配')

    fireEvent.click(screen.getByRole('button', { name: '全部恢复默认' }))
    expect(screen.getByRole('button', { name: '修改“新建终端”快捷键' })).toHaveTextContent('⌘T')
  })

  it('updates the settings trigger tooltip when its shortcut binding changes', async () => {
    render(<SettingsHarness initiallyOpen />)

    const recorder = screen.getByRole('button', { name: '修改“打开设置”快捷键' })
    fireEvent.click(recorder)
    fireEvent.keyDown(recorder, { altKey: true, key: 'o', metaKey: true })
    fireEvent.click(screen.getByRole('button', { name: '返回工作区' }))

    const trigger = screen.getByRole('button', { name: '设置' })
    fireEvent.pointerMove(trigger, { pointerType: 'mouse' })

    expect(await screen.findByRole('tooltip')).toHaveTextContent('打开设置 (⌘⌥O)')
  })

  it('does not steal focus back when a new external intent takes over an active exit', () => {
    render(
      <>
        <button type="button">外部目标</button>
        <SettingsHarness initiallyOpen />
      </>
    )

    const dialog = screen.getByRole('dialog', { name: '设置' })
    const trigger = screen.getByRole('button', { name: '设置' })
    const externalTarget = screen.getByRole('button', { name: '外部目标' })
    fireEvent.click(screen.getByRole('button', { name: '返回工作区' }))
    fireEvent.pointerDown(externalTarget)
    externalTarget.focus()
    fireEvent.transitionEnd(dialog, { propertyName: 'opacity' })

    expect(externalTarget).toHaveFocus()
    expect(trigger).not.toHaveFocus()
  })

  it('changes the shared terminal scrollback budget from the terminal settings pane', () => {
    render(<SettingsHarness initiallyOpen />)

    fireEvent.click(screen.getByRole('button', { name: '终端' }))

    expect(screen.getByRole('heading', { name: '终端', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '滚动缓冲区行数', level: 3 })).toBeInTheDocument()
    expect(document.querySelector('.terminal-settings-pane input[type="radio"]')).toBeNull()
    expect(screen.queryByText('调整终端历史记录，不会重启正在运行的会话。')).not.toBeInTheDocument()
    expect(
      screen.queryByText('后台终端状态和可见终端视图使用相同的历史上限。')
    ).not.toBeInTheDocument()
    const scrollbackOptions = screen.getByRole('radiogroup', { name: '滚动缓冲区行数' })
    expect(scrollbackOptions).toHaveAttribute('data-value', '1000')
    expect(within(scrollbackOptions).getAllByRole('radio')).toHaveLength(3)
    expect(within(scrollbackOptions).getByRole('radio', { name: '5,000 行' })).not.toBeChecked()
    fireEvent.click(within(scrollbackOptions).getByRole('radio', { name: '5,000 行' }))
    expect(within(scrollbackOptions).getByRole('radio', { name: '5,000 行' })).toBeChecked()
  })

  it('keeps just the selected settings page when switching twice before an animation ends', () => {
    render(<SettingsHarness initiallyOpen />)
    const indicator = document.querySelector('.application-settings-navigation__selection')
    const content = screen.getByRole('main')
    expect(indicator).toHaveAttribute('data-selection-motion-target', 'shortcuts')

    for (const [name, pane] of [
      ['终端', 'terminal'],
      ['用户界面', 'appearance']
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name }))
      expect(screen.getByRole('heading', { name, level: 2 })).toBeInTheDocument()
      expect(indicator).toHaveAttribute('data-selection-motion-target', pane)
      const pages = content.querySelectorAll('[data-application-settings-pane]')
      expect(pages).toHaveLength(1)
      expect(pages[0]).toHaveAttribute('data-application-settings-pane', pane)
    }
  })

  it('reverses an interrupted dismissal on the same surface without restoring focus early', () => {
    render(<SettingsHarness />)
    const trigger = screen.getByRole('button', { name: '设置' })
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: '设置' })
    const back = screen.getByRole('button', { name: '返回工作区' })
    fireEvent.click(back)
    expect(dialog).toHaveAttribute('data-surface-motion-state', 'closing')
    expect(dialog).toHaveAttribute('inert')
    fireEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: '设置' })).toBe(dialog)
    expect(dialog).toHaveAttribute('data-surface-motion-state', 'opening')
    expect(dialog).not.toHaveAttribute('inert')
    fireEvent.transitionEnd(back, { propertyName: 'background-color' })
    expect(dialog).toHaveAttribute('data-surface-motion-state', 'opening')
    const remaining = [{ playState: 'running', transitionProperty: 'transform' }]
    Object.defineProperty(dialog, 'getAnimations', { value: () => remaining })
    fireEvent.transitionEnd(dialog, { propertyName: 'opacity' })
    expect(dialog).toHaveAttribute('data-surface-motion-state', 'opening')
    remaining.pop()
    fireEvent.transitionEnd(dialog, { propertyName: 'transform' })
    expect(dialog).toHaveAttribute('data-surface-motion-state', 'open')
    expect(back).toHaveFocus()
  })

  it('keeps the current page during dismissal and opens the initial page next time', () => {
    render(<SettingsHarness initiallyOpen />)
    const dialog = screen.getByRole('dialog', { name: '设置' })
    fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
    const page = dialog.querySelector('[data-application-settings-pane="appearance"]')
    expect(page).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(dialog).toHaveAttribute('data-surface-motion-state', 'closing')
    expect(page).toBeInTheDocument()
    fireEvent.transitionEnd(dialog, { propertyName: 'opacity' })
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect(screen.getByRole('heading', { name: '快捷键', level: 2 })).toBeInTheDocument()
    expect(document.querySelector('[data-pane-enter]')).toBeNull()
  })

  it('switches terminal construction between progressive and simultaneous presentation', () => {
    render(<SettingsHarness initiallyOpen />)

    fireEvent.click(screen.getByRole('button', { name: '终端' }))

    const buildModeOptions = screen.getByRole('radiogroup', { name: '终端创建动画' })
    expect(within(buildModeOptions).getByRole('radio', { name: /逐个显示/ })).toBeChecked()
    fireEvent.click(within(buildModeOptions).getByRole('radio', { name: /同时显示/ }))
    expect(within(buildModeOptions).getByRole('radio', { name: /同时显示/ })).toBeChecked()
  })

  it.each(['用户界面', '终端'])(
    'opens %s at the top and retains scroll only within the same page',
    (page) => {
      render(<SettingsHarness initiallyOpen />)
      const current = () =>
        screen
          .getByRole('main')
          .querySelector<HTMLElement>('[data-application-settings-pane-role="current"]')!
      const shortcuts = current()
      shortcuts.scrollTop = 140
      fireEvent.click(screen.getByRole('button', { name: page }))
      const next = current()
      expect(shortcuts).not.toBeInTheDocument()
      expect(next.scrollTop).toBe(0)
      next.scrollTop = 85
      fireEvent.click(screen.getAllByRole('radio').at(-1)!)
      expect(current().scrollTop).toBe(85)
      fireEvent.click(screen.getByRole('button', { name: '快捷键' }))
      expect(next).not.toBeInTheDocument()
      expect(current().scrollTop).toBe(0)
    }
  )

  it('keeps the canvas controls together and updates the positioning preview', () => {
    render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
    const view = within(screen.getByRole('region', { name: '画布' }))
    expect(view.getByRole('switch', { name: '用快捷键运行时自动定位' })).toBeChecked()
    expect(view.getByRole('switch', { name: '点击空白处缩放至 50%' })).toBeChecked()
    expect(view.getByRole('switch', { name: '缩小时简化显示' })).toBeChecked()
    const modes = view.getByRole('radiogroup', { name: '节点定位方式' })
    for (const mode of ['移入视野', '居中显示']) {
      const option = within(modes).getByRole('radio', { name: mode })
      fireEvent.click(option)
      expect(option).toBeChecked()
      expect(view.getByRole('img', { name: '画布预览' })).toHaveAccessibleDescription(mode)
    }
  })

  it('keeps the current pane and focus in the compact settings picker', () => {
    stubSettingsBreakpoint(true)
    try {
      render(<SettingsHarness initiallyOpen />)
      const picker = screen.getByRole('button', { name: /设置导航/ })
      fireEvent.click(picker)
      expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(
        settingsCategories
      )
      fireEvent.click(screen.getByRole('menuitemradio', { name: '用户界面' }))
      expect(screen.getByRole('heading', { name: '画布' })).toBeInTheDocument()
      expect(picker).toHaveTextContent('用户界面')
      expect(picker).toHaveFocus()
      fireEvent.click(picker)
      expect(screen.getByRole('menuitemradio', { name: '用户界面' })).toBeChecked()
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      expect(picker).toHaveFocus()
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each(['trigger', 'menu', 'option'])(
    'transfers focus to the picker and back from its %s without changing the page',
    (focus) => {
      const resize = stubSettingsBreakpoint()
      try {
        render(<SettingsHarness initiallyOpen />)
        fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
        screen.getByRole('button', { name: '终端' }).focus()
        resize(true)
        const picker = screen.getByRole('button', { name: '设置导航' })
        expect(picker).toHaveFocus()
        expect(picker).toHaveTextContent('用户界面')
        if (focus !== 'trigger') {
          fireEvent.click(picker)
          const menu = screen.getByRole('menu')
          expect(menu).toHaveFocus()
          if (focus === 'option') {
            fireEvent.keyDown(menu, { key: 'End' })
            expect(screen.getByRole('menuitemradio', { name: '关于' })).toHaveFocus()
          }
        }
        resize(false)
        expect(screen.queryByRole('menu')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: '用户界面' })).toHaveFocus()
        expect(screen.getByRole('heading', { name: '画布' })).toBeInTheDocument()
      } finally {
        vi.unstubAllGlobals()
      }
    }
  )

  it('leaves focus outside the navigation alone when resizing', () => {
    const resize = stubSettingsBreakpoint()
    try {
      render(<SettingsHarness initiallyOpen />)
      const back = screen.getByRole('button', { name: '返回工作区' })
      back.focus()
      resize(true)
      expect(back).toHaveFocus()
      const recorder = screen.getByRole('button', { name: '修改“选择左侧节点”快捷键' })
      recorder.focus()
      resize(false)
      expect(recorder).toHaveFocus()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps MCP defaults separate and expands all tool categories on each visit', () => {
    render(<SettingsHarness initiallyOpen />)
    const mcp = screen.getByRole('button', { name: 'CleanCode MCP' })
    fireEvent.click(mcp)
    const defaults = within(screen.getByRole('group', { name: '默认设置' }))
    const tools = within(screen.getByRole('group', { name: '工具分类' }))
    expect(
      defaults.getByRole('switch', { name: '新 Agent 默认启用 CleanCode MCP' })
    ).toBeInTheDocument()
    expect(tools.getAllByRole('switch')).toHaveLength(3)
    expect(tools.getAllByRole('button', { expanded: true })).toHaveLength(3)
    fireEvent.click(tools.getByRole('button', { name: /画布工具/ }))
    expect(tools.getAllByRole('list')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: '快捷键' }))
    fireEvent.click(mcp)
    const reopened = within(screen.getByRole('group', { name: '工具分类' }))
    expect(reopened.getAllByRole('list')).toHaveLength(3)
  })

  it('lets the user control canvas visual noise with an accessible switch', () => {
    render(<SettingsHarness initiallyOpen />)

    fireEvent.click(screen.getByRole('button', { name: '用户界面' }))

    expect(screen.getByRole('heading', { name: '画布' })).toBeInTheDocument()
    expect(screen.getByText('悬停、聚焦或选中节点时，重新显示操作按钮和地址。')).toBeInTheDocument()
    const toggle = screen.getByRole('switch', { name: '缩小时简化显示' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(toggle).toHaveAttribute('data-selection-motion-state', 'open')
    expect(toggle.style.getPropertyValue('--cc-selection-motion-progress')).toBe('1')

    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(toggle).toHaveAttribute('data-selection-motion-state', 'closing')
  })

  it('lets the user disable quick execution target following from canvas settings', () => {
    render(<SettingsHarness initiallyOpen />)

    fireEvent.click(screen.getByRole('button', { name: '用户界面' }))

    const toggle = screen.getByRole('switch', { name: '用快捷键运行时自动定位' })
    expect(toggle).not.toHaveAttribute('aria-describedby')
    expect(toggle).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-checked', 'false')
  })

  it('lets the user disable and re-enable zooming to 50% on a blank canvas click', () => {
    render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: '用户界面' }))

    const toggle = screen.getByRole('switch', { name: '点击空白处缩放至 50%' })
    expect(toggle).not.toHaveAttribute('aria-describedby')
    expect(toggle).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
  })

  it('opens the lightweight problem feedback actions immediately before about', () => {
    render(<SettingsHarness initiallyOpen />)

    fireEvent.click(screen.getByRole('button', { name: '问题反馈' }))

    expect(screen.getByRole('heading', { name: '问题反馈' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '复制诊断摘要' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '导出诊断文件' })).toBeInTheDocument()
    expect(screen.getByText('不包含源码、终端内容或 Agent 对话。')).toBeInTheDocument()
  })

  it('places about last and shows the application name and package version', () => {
    render(<SettingsHarness initiallyOpen />)

    const navigation = screen.getByRole('navigation', { name: '设置导航' })
    const navigationItems = within(navigation).getAllByRole('button')
    expect(navigationItems.at(-1)).toHaveTextContent('关于')

    fireEvent.click(screen.getByRole('button', { name: '关于' }))

    const about = screen.getByRole('region', { name: '关于' })
    expect(within(about).getByRole('heading')).toHaveAccessibleName(packageJson.productName)
    expect(screen.getByText('版本')).toBeInTheDocument()
    expect(screen.getByText(packageJson.version)).toBeInTheDocument()
  })
})

function stubSettingsBreakpoint(initiallyCompact = false) {
  const breakpoint = Object.assign(new EventTarget(), { matches: initiallyCompact })
  vi.stubGlobal('matchMedia', (media: string) =>
    media === '(max-width: 680px)'
      ? breakpoint
      : Object.assign(new EventTarget(), { matches: false })
  )
  return (compact: boolean) => {
    act(() => {
      breakpoint.matches = compact
      breakpoint.dispatchEvent(new Event('change'))
    })
  }
}
