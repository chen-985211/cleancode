import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useState, type ReactNode } from 'react'

import packageJson from '../../../package.json'
import { ApplicationSettingsRoot } from '../../../src/presentation/app-shell/app-features/settings/ApplicationSettingsRoot'
import { WorkspaceDefaultsPicker } from '../../../src/contexts/project/presentation/components/WorkspaceDefaultsPicker'
import {
  defaultApplicationShortcutBindings,
  type ApplicationShortcutBinding,
  type ApplicationShortcutBindings,
  type ApplicationShortcutCommand
} from '../../../src/presentation/app-shell/app-features/shortcuts/applicationShortcuts'

describe('application settings', () => {
  it('opens dedicated TODO settings and restores the drop action on the next visit', () => {
    const view = render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: 'TODO' }))
    const group = screen.getByRole('radiogroup', { name: '将待办拖到 Agent 后' })
    expect(within(group).getByRole('radio', { name: '填入输入框' })).toBeChecked()
    fireEvent.click(within(group).getByRole('radio', { name: '直接发送' }))
    view.unmount()
    render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: 'TODO' }))
    expect(screen.getByRole('radio', { name: '直接发送' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: '填入输入框' }))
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

  it('opens as a focused full-app surface while keeping the workbench mounted and inert', () => {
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
    expect(trigger).toHaveClass('toolbar-utility-button')
    fireEvent.pointerDown(trigger, { pointerType: 'mouse' })
    fireEvent.click(trigger)

    const dialog = screen.getByRole('dialog', { name: '设置' })
    expect(dialog).toHaveClass('application-settings-surface')
    expect(dialog).toHaveAttribute('data-surface-spring-preset', 'fullscreen-right')
    expect(screen.getByText('保留的终端状态')).toBeInTheDocument()
    expect(screen.getByLabelText('项目区域').inert).toBe(true)
    expect(screen.getByLabelText('工作区状态').inert).toBe(true)
    const settingsNavigation = screen.getByRole('navigation', { name: '设置导航' })
    expect(
      within(settingsNavigation)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual([
      '通用',
      '外观',
      '快捷键',
      '通知',
      '画布',
      '工作区',
      '终端',
      'TODO',
      'Agent',
      'CleanCode MCP',
      '数据与存储',
      '问题反馈',
      '关于'
    ])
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
    expect(screen.getByRole('heading', { name: '滚动历史', level: 3 })).toBeInTheDocument()
    expect(document.querySelector('.terminal-settings-pane input[type="radio"]')).toBeNull()
    expect(screen.queryByText('调整终端历史记录，不会重启正在运行的会话。')).not.toBeInTheDocument()
    expect(
      screen.queryByText('后台终端状态和可见终端视图使用相同的历史上限。')
    ).not.toBeInTheDocument()
    const scrollbackOptions = screen.getByRole('radiogroup', { name: '滚动历史' })
    expect(scrollbackOptions).toHaveAttribute('data-value', '1000')
    expect(within(scrollbackOptions).getAllByRole('radio')).toHaveLength(3)
    expect(within(scrollbackOptions).getByRole('radio', { name: '5,000 行' })).not.toBeChecked()
    fireEvent.click(within(scrollbackOptions).getByRole('radio', { name: '5,000 行' }))
    expect(within(scrollbackOptions).getByRole('radio', { name: '5,000 行' })).toBeChecked()
  })

  it('moves settings panes along the navigation order and keeps outgoing content inert', () => {
    render(<SettingsHarness initiallyOpen />)

    const selectionIndicator = document.querySelector('.application-settings-navigation__selection')
    expect(selectionIndicator).toHaveAttribute('data-selection-motion-target', 'shortcuts')

    fireEvent.click(screen.getByRole('button', { name: '终端' }))

    const transition = document.querySelector('.application-settings-pane-transition')
    const currentPane = document.querySelector('[data-application-settings-pane-role="current"]')
    const outgoingPane = document.querySelector('[data-application-settings-pane-role="outgoing"]')
    expect(transition).toHaveAttribute('data-application-settings-pane-direction', 'forward')
    expect(currentPane).toHaveAttribute('data-application-settings-pane', 'terminal')
    expect(outgoingPane).toHaveAttribute('data-application-settings-pane', 'shortcuts')
    expect(outgoingPane).toHaveClass('application-settings-pane-transition__layer--overlay')
    expect(currentPane).not.toHaveClass('application-settings-pane-transition__layer--overlay')
    expect(outgoingPane).toHaveAttribute('aria-hidden', 'true')
    expect(outgoingPane).toHaveAttribute('inert')
    expect(selectionIndicator).toHaveAttribute('data-selection-motion-target', 'terminal')

    fireEvent.click(screen.getByRole('button', { name: '画布' }))

    expect(transition).toHaveAttribute('data-application-settings-pane-direction', 'backward')
    expect(
      document.querySelector('[data-application-settings-pane-role="current"]')
    ).toHaveAttribute('data-application-settings-pane', 'canvas')
  })

  it('switches terminal construction between progressive and simultaneous presentation', () => {
    render(<SettingsHarness initiallyOpen />)

    fireEvent.click(screen.getByRole('button', { name: '终端' }))

    const buildModeOptions = screen.getByRole('radiogroup', { name: '终端搭建动效' })
    expect(within(buildModeOptions).getByRole('radio', { name: /逐步搭建/ })).toBeChecked()
    fireEvent.click(within(buildModeOptions).getByRole('radio', { name: /整体搭建/ }))
    expect(within(buildModeOptions).getByRole('radio', { name: /整体搭建/ })).toBeChecked()
  })

  it.each(['画布', '终端'])('opens %s at the top without moving either exiting pane', (page) => {
    render(<SettingsHarness initiallyOpen />)
    const current = () =>
      screen
        .getByRole('main')
        .querySelector<HTMLElement>('[data-application-settings-pane-role="current"]')!
    const shortcuts = current()
    shortcuts.scrollTop = 140
    fireEvent.click(screen.getByRole('button', { name: page }))
    const next = current()
    expect(shortcuts).toHaveAttribute('inert')
    expect(shortcuts.scrollTop).toBe(140)
    expect(next.scrollTop).toBe(0)
    next.scrollTop = 85
    fireEvent.click(screen.getAllByRole('radio').at(-1)!)
    expect(current().scrollTop).toBe(85)
    fireEvent.click(screen.getByRole('button', { name: '快捷键' }))
    expect(next).toHaveAttribute('inert')
    expect(next.scrollTop).toBe(85)
    expect(shortcuts.scrollTop).toBe(140)
    expect(current().scrollTop).toBe(0)
  })

  it('groups positioning and camera switches separately from canvas detail', () => {
    render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    const view = within(screen.getByRole('region', { name: '视图与导航' }))
    const details = within(screen.getByRole('region', { name: '显示细节' }))
    expect(view.getByRole('switch', { name: '快捷执行后跟随目标' })).toBeChecked()
    expect(view.getByRole('switch', { name: '点击空白处缩小画布' })).toBeChecked()
    expect(details.getByRole('switch', { name: '减少视觉噪声' })).toBeChecked()
    const modes = view.getByRole('radiogroup', { name: '节点定位方式' })
    for (const mode of ['移入视野', '居中显示']) {
      const option = within(modes).getByRole('radio', { name: mode })
      fireEvent.click(option)
      expect(option).toBeChecked()
      expect(view.getByRole('img', { name: mode })).toBeInTheDocument()
    }
  })

  it('keeps the current pane and focus in the compact settings picker', () => {
    stubSettingsBreakpoint(true)
    try {
      render(<SettingsHarness initiallyOpen />)
      const picker = screen.getByRole('button', { name: /设置导航/ })
      fireEvent.click(picker)
      expect(screen.getAllByRole('menuitemradio')).toHaveLength(13)
      fireEvent.click(screen.getByRole('menuitemradio', { name: '画布' }))
      expect(screen.getByRole('heading', { name: '画布' })).toBeInTheDocument()
      expect(picker).toHaveTextContent('画布')
      expect(picker).toHaveFocus()
      fireEvent.click(picker)
      expect(screen.getByRole('menuitemradio', { name: '画布' })).toBeChecked()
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
        fireEvent.click(screen.getByRole('button', { name: '画布' }))
        screen.getByRole('button', { name: '终端' }).focus()
        resize(true)
        const picker = screen.getByRole('button', { name: '设置导航' })
        expect(picker).toHaveFocus()
        expect(picker).toHaveTextContent('画布')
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
        expect(screen.getByRole('button', { name: '画布' })).toHaveFocus()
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

  it('separates defaults from tool categories without expanding MCP lists', () => {
    render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: 'CleanCode MCP' }))
    const defaults = within(screen.getByRole('group', { name: '默认设置' }))
    const tools = within(screen.getByRole('group', { name: '工具分类' }))
    expect(
      defaults.getByRole('switch', { name: '新 Agent 默认启用 CleanCode MCP' })
    ).toBeInTheDocument()
    expect(tools.getAllByRole('switch')).toHaveLength(3)
    expect(tools.getAllByRole('button', { expanded: false })).toHaveLength(3)
  })

  it('lets the user control canvas visual noise with an accessible switch', () => {
    render(<SettingsHarness initiallyOpen />)

    fireEvent.click(screen.getByRole('button', { name: '画布' }))

    expect(screen.getByRole('heading', { name: '画布' })).toBeInTheDocument()
    expect(
      screen.getByText('缩小画布时隐藏次要操作，悬停、聚焦或选中时重新显示。')
    ).toBeInTheDocument()
    const toggle = screen.getByRole('switch', { name: '减少视觉噪声' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(toggle).toHaveAttribute('data-selection-motion-state', 'open')
    expect(toggle.style.getPropertyValue('--cc-selection-motion-progress')).toBe('1')

    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(toggle).toHaveAttribute('data-selection-motion-state', 'closing')
  })

  it('lets the user disable quick execution target following from canvas settings', () => {
    render(<SettingsHarness initiallyOpen />)

    fireEvent.click(screen.getByRole('button', { name: '画布' }))

    expect(
      screen.getByText('使用快捷键执行后，将对应终端、流程或组合定位到画布视野中。')
    ).toBeInTheDocument()
    const toggle = screen.getByRole('switch', { name: '快捷执行后跟随目标' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-checked', 'false')
  })

  it('lets the user disable and re-enable zooming to 50% on a blank canvas click', () => {
    render(<SettingsHarness initiallyOpen />)
    fireEvent.click(screen.getByRole('button', { name: '画布' }))

    const toggle = screen.getByRole('switch', { name: '点击空白处缩小画布' })
    expect(toggle).toHaveAccessibleDescription('点击画布空白处时，将画布缩放至 50%。')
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

function SettingsHarness({
  initiallyOpen = false,
  platform = 'mac',
  workspaceDefaultsSettings
}: {
  readonly initiallyOpen?: boolean
  readonly platform?: 'mac' | 'other'
  readonly workspaceDefaultsSettings?: ReactNode
}) {
  const [isOpen, setIsOpen] = useState(initiallyOpen)
  const [bindings, setBindings] = useState<ApplicationShortcutBindings>(
    defaultApplicationShortcutBindings
  )
  const [terminalScrollbackRows, setTerminalScrollbackRows] = useState<1000 | 5000 | 10000>(1000)
  const [terminalWorkflowBuildMode, setTerminalWorkflowBuildMode] = useState<
    'progressive' | 'simultaneous'
  >('progressive')
  const [reduceVisualNoise, setReduceVisualNoise] = useState(true)
  const [followQuickExecutionTarget, setFollowQuickExecutionTarget] = useState(true)
  const [nodeFocusMode, setNodeFocusMode] = useState<'center' | 'preserve-view'>('center')
  const [zoomOnBlankClick, setZoomOnBlankClick] = useState(true)

  const changeBinding = (
    command: ApplicationShortcutCommand,
    binding: ApplicationShortcutBinding | null
  ): void => {
    setBindings((current) => ({ ...current, [command]: binding }))
  }

  return (
    <ApplicationSettingsRoot
      initialPane="shortcuts"
      nodeFocusMode={nodeFocusMode}
      onNodeFocusModeChange={setNodeFocusMode}
      workspaceDefaultsSettings={workspaceDefaultsSettings}
      bindings={bindings}
      isOpen={isOpen}
      platform={platform}
      onBindingChange={changeBinding}
      onClose={() => setIsOpen(false)}
      onOpen={() => setIsOpen(true)}
      onResetAll={() => setBindings(defaultApplicationShortcutBindings)}
      reduceVisualNoise={reduceVisualNoise}
      onReduceVisualNoiseChange={setReduceVisualNoise}
      followQuickExecutionTarget={followQuickExecutionTarget}
      onFollowQuickExecutionTargetChange={setFollowQuickExecutionTarget}
      zoomOnBlankClick={zoomOnBlankClick}
      onZoomOnBlankClickChange={setZoomOnBlankClick}
      terminalScrollbackRows={terminalScrollbackRows}
      onTerminalScrollbackChange={setTerminalScrollbackRows}
      terminalWorkflowBuildMode={terminalWorkflowBuildMode}
      onTerminalWorkflowBuildModeChange={setTerminalWorkflowBuildMode}
    />
  )
}

it('filters shortcuts by keystroke and changes without editing them', () => {
  render(<SettingsHarness initiallyOpen />)
  fireEvent.keyDown(screen.getByRole('textbox', { name: '按快捷键查找对应操作' }), {
    key: 't',
    metaKey: true
  })
  expect(screen.queryByRole('button', { name: '修改“新建 Agent”快捷键' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '清除查找' }))
  fireEvent.click(screen.getByRole('button', { name: '清除“新建终端”的快捷键' }))
  fireEvent.click(screen.getByRole('switch', { name: '只看改过的快捷键' }))
  expect(screen.getByRole('button', { name: '修改“新建终端”快捷键' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '修改“新建 Agent”快捷键' })).toBeNull()
})

it('preserves independent event channels and do not disturb across navigation', () => {
  render(<SettingsHarness initiallyOpen />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  click('通知')
  const toggle = () => screen.getByRole('switch', { name: 'Agent 等待输入 · 声音' })
  expect(toggle()).not.toBeChecked()
  fireEvent.click(toggle())
  fireEvent.click(screen.getByRole('switch', { name: '勿扰模式' }))
  click('通用')
  click('通知')
  expect(toggle()).toBeChecked()
  expect(screen.getByRole('switch', { name: '勿扰模式' })).toBeChecked()
})
