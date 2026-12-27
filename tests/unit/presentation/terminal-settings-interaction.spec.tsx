import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { TerminalSettingsPane } from '../../../src/presentation/app-shell/app-features/settings/TerminalSettingsPane'
import type { TerminalScrollbackRows } from '../../../src/contexts/run/application/dto/TerminalRuntimeSettings'
import {
  display,
  displayOptions,
  subscribeDisplay,
  updateDisplay
} from '../../../src/contexts/run/presentation/terminal-surface/terminalDisplay'
import {
  terminalFontMenu,
  restoreTerminalFont
} from '../../../src/contexts/run/presentation/terminal-surface/terminalFonts'

const initialDisplay = display()
beforeEach(() => updateDisplay(initialDisplay))

function Harness() {
  const [rows, setRows] = useState<TerminalScrollbackRows>(1000)
  return (
    <TerminalSettingsPane
      scrollbackRows={rows}
      onScrollbackChange={setRows}
      terminalWorkflowBuildMode="progressive"
      onTerminalWorkflowBuildModeChange={() => undefined}
    />
  )
}

it('names the first available default and only offers available local fonts', () => {
  const available = new Set(['Consolas', 'Menlo', 'Maple Mono'])
  const menu = terminalFontMenu((name) => available.has(name))
  expect(menu.defaultName).toBe('Consolas')
  expect(menu.choices).toContain('Maple Mono')
  expect(menu.choices).not.toContain('Monaco')
  expect(terminalFontMenu(() => false).defaultName).toBeUndefined()
})

it('keeps a late font load from changing a newer selection', async () => {
  const original = Object.getOwnPropertyDescriptor(document, 'fonts')
  const changed = vi.fn()
  const stop = subscribeDisplay(changed)
  const fonts = { check: vi.fn(() => false), load: vi.fn(async () => []) }
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
  try {
    const fallback = displayOptions().fontFamily
    updateDisplay({ font: 'JetBrains Mono' })
    expect(displayOptions().fontFamily).toBe(fallback)
    updateDisplay({ font: 'system' })
    fonts.check.mockReturnValue(true)
    await fonts.load.mock.results[0].value
    expect(changed).toHaveBeenCalledTimes(2)
    expect(displayOptions().fontFamily).toBe(fallback)
  } finally {
    stop()
    if (original) Object.defineProperty(document, 'fonts', original)
    else Reflect.deleteProperty(document, 'fonts')
  }
})

it('offers bundled terminal fonts and restores the original fallback stack', () => {
  const original = displayOptions().fontFamily
  const view = render(<Harness />)
  const picker = screen.getByRole('button', { name: '终端字体' })
  expect(picker).toHaveTextContent('默认')
  expect(picker).not.toHaveTextContent('系统等宽字体')
  fireEvent.click(picker)
  const menu = within(screen.getByRole('menu', { name: '终端字体' }))
  const choices = menu.getAllByRole('menuitemradio')
  expect(choices[0]).toBeChecked()
  expect(new Set(choices.map((option) => option.textContent)).size).toBe(choices.length)
  expect(menu.getByRole('menuitemradio', { name: 'IBM Plex Mono' })).toBeEnabled()
  fireEvent.click(menu.getByRole('menuitemradio', { name: 'Geist Mono' }))
  expect(displayOptions().fontFamily).toBe('"Geist Mono", ' + original)
  view.unmount()
  render(<Harness />)
  const reopened = screen.getByRole('button', { name: '终端字体' })
  expect(reopened).toHaveTextContent('Geist Mono')
  fireEvent.click(reopened)
  fireEvent.click(screen.getByRole('menuitemradio', { name: /^默认/ }))
  expect(display().font).toBe('system')
  expect(displayOptions().fontFamily).toBe(original)
})

it('only shows the font requirement when ligatures are enabled', () => {
  render(<Harness />)
  const ligatures = screen.getByRole('switch', { name: '字体连字' })
  expect(ligatures).not.toHaveAttribute('aria-describedby')
  fireEvent.click(ligatures)
  expect(ligatures).toHaveAccessibleDescription('需要字体支持连字。')
  fireEvent.click(ligatures)
  expect(ligatures).not.toHaveAttribute('aria-describedby')
})

it('labels the default shell separately from the multiline paste safeguard', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  vi.stubGlobal('cleancode', {
    preferences: { read: async () => ({ shell: 'auto' }) }
  })
  render(<Harness />)
  expect(await screen.findByRole('button', { name: '默认 Shell' })).toHaveTextContent('系统默认')
  expect(screen.getByRole('switch', { name: '多行粘贴前确认' })).toBeEnabled()
})

describe('terminal segmented settings', () => {
  it('uses section headings and text-only radio controls', () => {
    render(<Harness />)
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '滚动缓冲区行数', level: 3 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '终端创建动画', level: 3 })).toBeInTheDocument()
    expect(document.querySelector('input[type="radio"]')).toBeNull()
  })

  it('supports arrow keys, Home and End with selection and focus in agreement', () => {
    render(<Harness />)
    const group = screen.getByRole('radiogroup', { name: '滚动缓冲区行数' })
    const choices = within(group).getAllByRole('radio')
    choices[0].focus()
    fireEvent.keyDown(choices[0], { key: 'ArrowRight' })
    expect(choices[1]).toBeChecked()
    expect(choices[1]).toHaveFocus()
    fireEvent.keyDown(choices[1], { key: 'End' })
    expect(choices[2]).toBeChecked()
    fireEvent.keyDown(choices[2], { key: 'Home' })
    expect(choices[0]).toBeChecked()
    expect(choices.filter((choice) => choice.tabIndex === 0)).toEqual([choices[0]])
  })
})

it('lets Escape reach the settings surface when no drag is active', () => {
  const escape = vi.fn()
  render(
    <div onKeyDown={escape}>
      <Harness />
    </div>
  )
  fireEvent.keyDown(screen.getAllByRole('radio')[0], { key: 'Escape' })
  expect(escape).toHaveBeenCalledOnce()
})

it('restores only the changed terminal metric and returns focus to its control', () => {
  render(<Harness />)
  const size = screen.getByRole('spinbutton', { name: '终端字号' })
  const height = screen.getByRole('slider', { name: '行高' })
  const spacing = screen.getByRole('slider', { name: '字间距' })
  const resets = () => screen.queryAllByRole('button', { name: /恢复为默认值/ })
  expect(resets()).toHaveLength(0)

  fireEvent.change(size, { target: { value: '16' } })
  fireEvent.change(height, { target: { value: '1.5' } })
  fireEvent.change(spacing, { target: { value: '-0.5' } })
  fireEvent.click(screen.getByRole('button', { name: '将终端字号恢复为默认值 13 px' }))
  expect(size).toHaveFocus()
  expect(size).toHaveValue(13)
  expect(height).toHaveValue('1.5')
  expect(spacing).toHaveValue('-0.5')
  expect(resets()).toHaveLength(2)

  fireEvent.click(screen.getByRole('button', { name: '将行高恢复为默认值 1.32' }))
  expect(height).toHaveFocus()
  expect(height).toHaveValue('1.32')
  fireEvent.click(screen.getByRole('button', { name: '将字间距恢复为默认值 0 px' }))
  expect(spacing).toHaveFocus()
  expect(spacing).toHaveValue('0')
  expect(resets()).toHaveLength(0)
})

it('keeps the live preview visible while editing and reopening terminal settings', () => {
  const view = render(<Harness />)
  const preview = screen.getByRole('region', { name: '终端预览' })
  expect(preview).toBeVisible()
  expect(within(preview).queryByText('跟随系统')).not.toBeInTheDocument()
  expect(screen.queryByRole('switch', { name: '终端实时预览' })).not.toBeInTheDocument()
  const size = screen.getByRole('spinbutton', { name: '终端字号' })
  fireEvent.click(screen.getByRole('button', { name: '增大终端字号' }))
  expect(size).toHaveValue(14)
  fireEvent.click(screen.getByRole('radio', { name: '竖线' }))
  fireEvent.change(size, { target: { value: '18' } })
  fireEvent.click(screen.getByRole('switch', { name: '光标闪烁' }))
  expect(screen.getByRole('region', { name: '终端预览' })).toBe(preview)
  view.unmount()
  render(<Harness />)
  expect(screen.getByRole('spinbutton', { name: '终端字号' })).toHaveValue(18)
  expect(screen.getByRole('radio', { name: '竖线' })).toBeChecked()
  expect(screen.getByRole('switch', { name: '光标闪烁' })).not.toBeChecked()
  expect(screen.getByRole('region', { name: '终端预览' })).toBeVisible()
})

it('joins code operators without absorbing surrounding Unicode text', async () => {
  const { operatorRanges } =
    await import('../../../src/contexts/run/presentation/terminal-surface/terminalDisplay')
  expect(operatorRanges('甲 => a !== b -> c')).toEqual([
    [2, 4],
    [7, 10],
    [13, 15]
  ])
})

it('keeps bundled fonts searchable offline and never commits an empty result or Escape', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  vi.stubGlobal('queryLocalFonts', vi.fn().mockRejectedValue(new Error('NotAllowed')))
  render(<Harness />)
  const trigger = screen.getByRole('button', { name: '终端字体' })
  fireEvent.click(trigger)
  const search = screen.getByRole('searchbox', { name: '搜索字体' })
  expect(search).toHaveFocus()
  fireEvent.change(search, { target: { value: 'no-such-font' } })
  expect(await screen.findByText('未找到字体')).toBeVisible()
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(search).toHaveFocus()
  fireEvent.change(search, { target: { value: 'jetbrains' } })
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  const choice = screen.getByRole('menuitemradio', { name: 'JetBrains Mono' })
  expect(choice).toHaveFocus()
  fireEvent.keyDown(choice, { key: 'Escape' })
  expect(trigger).toHaveFocus()
  expect(display().font).toBe('system')
  fireEvent.click(trigger)
  expect(screen.getByRole('searchbox')).toHaveValue('')
  await waitFor(() => expect(screen.queryByText('正在读取字体…')).toBeNull())
  expect(screen.getByRole('menuitemradio', { name: 'JetBrains Mono' })).toBeEnabled()
})

it('caches the discovered monospace families for the session and omits variable-width families', async ({
  onTestFinished
}) => {
  let measured = 0
  const yieldToUI = vi.fn(async () => {})
  vi.stubGlobal('scheduler', { yield: yieldToUI })
  const mock = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    font: '',
    measureText(this: { font: string }, text: string) {
      measured++
      if (this.font.includes('Mono Local')) return { width: text.length * 20 }
      return { width: text === 'W' ? 28 : this.font.includes('sans-serif') ? 13 : 12 }
    }
  } as unknown as CanvasRenderingContext2D)
  const query = vi.fn(async () => [
    { family: 'Mono Local' },
    { family: 'Mono Local' },
    ...Array.from({ length: 48 }, (_, index) => ({ family: 'New Sans ' + index }))
  ])
  vi.stubGlobal('queryLocalFonts', query)
  onTestFinished(() => {
    mock.mockRestore()
    vi.unstubAllGlobals()
  })
  const first = render(<Harness />)
  fireEvent.click(screen.getByRole('button', { name: '终端字体' }))
  const item = await screen.findByRole('menuitemradio', { name: 'Mono Local' })
  expect(screen.queryByRole('menuitemradio', { name: /New Sans/ })).toBeNull()
  expect(yieldToUI).toHaveBeenCalled()
  const beforeSelection = measured
  expect(beforeSelection).toBeGreaterThan(0)
  fireEvent.click(item)
  expect(measured).toBe(beforeSelection)
  expect(displayOptions().fontFamily).toContain('"Mono Local",')
  first.unmount()
  updateDisplay(initialDisplay)
  yieldToUI.mockClear()
  render(<Harness />)
  const trigger = screen.getByRole('button', { name: '终端字体' })
  fireEvent.click(trigger)
  expect(await screen.findByRole('menuitemradio', { name: 'Mono Local' })).toBeEnabled()
  expect(yieldToUI).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
  query.mockResolvedValue([{ family: 'Installed Later' }])
  fireEvent.click(trigger)
  expect(screen.getByRole('menuitemradio', { name: 'Mono Local' })).toBeEnabled()
  expect(query).toHaveBeenCalledTimes(1)
})

it('restores custom monospace families without admitting a proportional font from storage', () => {
  const probe = {
    installed: (name: string) => name !== 'Missing Mono',
    monospace: (name: string) => name === 'Custom Mono'
  }
  expect(restoreTerminalFont('Custom Mono', probe)).toBe('Custom Mono')
  expect(restoreTerminalFont('Missing Mono', probe)).toBe('Missing Mono')
  expect(restoreTerminalFont('Proportional', probe)).toBe('system')
  expect(restoreTerminalFont('Fira Code', probe)).toBe('Fira Code')
  expect(restoreTerminalFont(1, probe)).toBe('system')
})

it('offers one entry per common shell, skips the system shell and preserves a missing selection', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const system = { name: 'zsh', path: '/bin/zsh' }
  const bash = { name: 'bash', path: '/usr/local/bin/bash' }
  const other = { name: 'bash', path: '/bin/bash' }
  const uncommon = ['sh', 'dash', 'ksh', 'csh', 'tcsh'].map((name) => ({
    name,
    path: `/bin/${name}`
  }))
  let selected = 'auto'
  const selectShell = vi.fn(async (path: string | null) => {
    if (path === null) return 'cancelled'
    selected = path
    return 'saved'
  })
  const listShells = vi.fn(async () => ({
    system,
    selected,
    unavailable: selected === bash.path,
    options: [
      system,
      { name: 'zsh', path: '/usr/local/bin/zsh' },
      ...uncommon,
      ...(selected === bash.path ? [] : [bash]),
      other
    ]
  }))
  vi.stubGlobal('cleancode', {
    preferences: { read: async () => ({ shell: 'auto' }), listShells, selectShell }
  })
  render(<Harness />)
  const trigger = await screen.findByRole('button', { name: '默认 Shell' })
  await waitFor(() => expect(trigger).toHaveTextContent('系统默认（zsh）'))
  const icon = (el: HTMLElement) => el.querySelector('img')
  expect(icon(trigger)).toHaveAttribute('src', expect.stringContaining('zsh.svg'))
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  const menu = screen.getByRole('menu', { name: '默认 Shell' })
  expect(menu).toHaveStyle({ width: 'max-content' })
  const automatic = within(menu).getByRole('menuitemradio', { name: '系统默认（zsh）' })
  expect(automatic).toHaveFocus()
  expect(icon(automatic)).toHaveAttribute('src', icon(trigger)!.getAttribute('src'))
  expect(
    within(menu)
      .getAllByRole('menuitemradio')
      .map((item) => item.textContent)
  ).toEqual(['系统默认（zsh）', 'bash'])
  expect(menu).not.toHaveTextContent(bash.path)
  fireEvent.click(screen.getByRole('menuitem', { name: '自定义 Shell…' }))
  await waitFor(() => expect(selectShell).toHaveBeenCalledWith(null))
  expect(trigger).toHaveTextContent('系统默认（zsh）')
  await waitFor(() => expect(trigger).toBeEnabled())
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'bash' }))
  await waitFor(() => expect(selectShell).toHaveBeenCalledWith(bash.path))
  const status = await screen.findByText(/暂时使用系统默认/)
  expect(status).toHaveAttribute('role', 'status')
  expect(status).toHaveTextContent('bash（2）')
  expect(status).not.toHaveTextContent(bash.path)
  expect(trigger).toHaveTextContent('bash（2）')
  fireEvent.click(trigger)
  expect(screen.getByRole('menuitemradio', { name: 'bash' })).toBeEnabled()
  const missing = screen.getByRole('menuitemradio', { name: 'bash（2）' })
  expect(missing).toBeDisabled()
  expect(missing).toHaveAttribute('aria-checked', 'true')
  expect(icon(missing)).toHaveAttribute('src', expect.stringContaining('bash.svg'))
  fireEvent.click(screen.getByRole('menuitemradio', { name: /系统默认/ }))
  await waitFor(() => expect(trigger).toHaveTextContent('系统默认（zsh）'))
  expect(screen.queryByText(/暂时使用系统默认/)).toBeNull()
})

it('pairs shell names with local icons and uses a terminal icon for custom executables', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const custom = { name: 'custom', path: '/opt/tools/custom' }
  const options = [
    custom,
    { name: 'bash', path: '/bin/bash' },
    { name: 'fish', path: '/opt/bin/fish' },
    { name: 'pwsh.exe', path: 'C:\\PowerShell\\pwsh.exe' },
    { name: 'PowerShell.exe', path: 'C:\\Windows\\PowerShell.exe' }
  ]
  vi.stubGlobal('cleancode', {
    preferences: {
      listShells: async () => ({ system: null, selected: custom.path, unavailable: false, options })
    }
  })
  render(<Harness />)
  const trigger = screen.getByRole('button', { name: '默认 Shell' })
  await waitFor(() => expect(trigger).toHaveTextContent('custom'))
  expect(trigger.querySelector('.choice-select-identity svg')).toHaveAttribute(
    'aria-hidden',
    'true'
  )
  fireEvent.click(trigger)
  const menu = screen.getByRole('menu', { name: '默认 Shell' })
  const item = (name: string) => within(menu).getByRole('menuitemradio', { name })
  for (const [name, icon] of [
    ['bash', 'bash.svg'],
    ['fish', 'fish.svg'],
    ['pwsh.exe', 'powershell.svg']
  ] as const) {
    const image = item(name).querySelector('img')
    expect(image).toHaveAttribute('src', expect.stringContaining(icon))
    expect(image).toHaveAttribute('alt', '')
  }
  expect(within(menu).queryByRole('menuitemradio', { name: 'PowerShell.exe' })).toBeNull()
  expect(item('custom')).toHaveAttribute('aria-checked', 'true')
  expect(item('系统默认').querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  for (const option of options) expect(menu).not.toHaveTextContent(option.path)
  fireEvent.keyDown(menu, { key: 'Escape' })
  expect(trigger).toHaveFocus()
})

it.for([
  { name: 'zsh', path: '/bin/zsh' },
  { name: 'bash', path: '/opt/homebrew/bin/bash' },
  { name: 'ksh', path: '/bin/ksh' },
  { name: 'PowerShell.exe', path: 'C:\\Windows\\PowerShell.exe' }
])(
  'keeps the saved shell $path selected even when it would be filtered out',
  async (saved, { onTestFinished }) => {
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const system = { name: 'zsh', path: '/bin/zsh' }
    const options = [
      system,
      { name: 'bash', path: '/bin/bash' },
      { name: 'pwsh.exe', path: 'C:\\PowerShell\\pwsh.exe' },
      ...(saved.path === system.path ? [] : [saved])
    ]
    vi.stubGlobal('cleancode', {
      preferences: {
        listShells: async () => ({ system, selected: saved.path, unavailable: false, options })
      }
    })
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: '默认 Shell' })
    await waitFor(() => expect(trigger).toHaveTextContent(saved.name))
    fireEvent.click(trigger)
    const menu = within(screen.getByRole('menu', { name: '默认 Shell' }))
    expect(menu.getByRole('menuitemradio', { name: saved.name })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(menu.getByRole('menuitemradio', { name: '系统默认（zsh）' })).toHaveAttribute(
      'aria-checked',
      'false'
    )
    expect(menu.getAllByRole('menuitemradio')).toHaveLength(
      ['zsh', 'ksh'].includes(saved.name) ? 4 : 3
    )
  }
)
