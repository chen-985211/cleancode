import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { TerminalSettingsPane } from '../../../src/presentation/app-shell/app-features/settings/TerminalSettingsPane'
import type { TerminalScrollbackRows } from '../../../src/contexts/run/application/dto/TerminalRuntimeSettings'
import {
  display,
  updateDisplay
} from '../../../src/contexts/run/presentation/terminal-surface/terminalDisplay'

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

it('only shows the font requirement when ligatures are enabled', () => {
  render(<Harness />)
  const ligatures = screen.getByRole('switch', { name: '字体连字' })
  expect(ligatures).not.toHaveAttribute('aria-describedby')
  fireEvent.click(ligatures)
  expect(ligatures).toHaveAccessibleDescription('需要字体支持连字。')
  fireEvent.click(ligatures)
  expect(ligatures).not.toHaveAttribute('aria-describedby')
})

describe('terminal segmented settings', () => {
  it('uses section headings and text-only radio controls', () => {
    render(<Harness />)
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '滚动历史', level: 3 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '终端搭建动效', level: 3 })).toBeInTheDocument()
    expect(document.querySelector('input[type="radio"]')).toBeNull()
  })

  it('supports arrow keys, Home and End with selection and focus in agreement', () => {
    render(<Harness />)
    const group = screen.getByRole('radiogroup', { name: '滚动历史' })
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
