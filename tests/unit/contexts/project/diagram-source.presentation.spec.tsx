import { locateWorkspaceSource } from '../../../../src/contexts/project/presentation/components/workspace-files/workspaceSourceLocation'
import { createRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  WorkspaceFilesControl,
  type WorkspaceFilesTarget
} from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'
import { createDeferred } from '../../../fixtures/deferred'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'
import type { WorkspaceFilesApi } from '../../../../src/contexts/project/application/dto/WorkspaceFiles'

it('matches complete identifiers, reports ambiguous occurrences and rejects obsolete references', () => {
  const path = 'main.ts',
    symbol = 'save'
  expect(locateWorkspaceSource('saveAs()', { path, symbol, line: 1 })).toBeNull()
  expect(locateWorkspaceSource('save()\nsave()', { path, symbol })).toBeNull()
  expect(locateWorkspaceSource('saveAs()\nfunction save() {}', { path, symbol })).toMatchObject({
    range: { line: 2, endLine: 2 }
  })
})
it('checks the symbol in its enclosing scope and reveals only the verified implementation', () => {
  const text = Array.from({ length: 61 }, (_, i) =>
    i === 10 ? 'function start() {' : 'line ' + (i + 1)
  ).join('\n')
  const source = {
    path: 'start.ts',
    symbol: 'start',
    line: 11,
    endLine: 61,
    focus: { line: 52, endLine: 61 }
  }
  expect(locateWorkspaceSource(text, source)?.range).toEqual({ line: 52, endLine: 61 })
  expect(locateWorkspaceSource(text, { ...source, focus: { line: 52 } })?.range).toEqual({
    line: 52,
    endLine: 52
  })
  expect(locateWorkspaceSource(text, { ...source, symbol: 'gone' })).toBeNull()
  expect(locateWorkspaceSource(text, { ...source, focus: { line: 1 } })).toBeNull()
  expect(locateWorkspaceSource(text.slice(0, text.lastIndexOf('\n')), source)).toBeNull()
})
function setup() {
  const target = createRef<WorkspaceFilesTarget>()
  const project = createWorkbenchSnapshot('/work/demo', 'demo').project
  const read = vi.fn<WorkspaceFilesApi['read']>(async () => ({
    kind: 'text',
    text: 'start\r\nfunction render() {\r\n}\r\n',
    revision: 'one'
  }))
  const api: WorkspaceFilesApi = {
    list: async () => [],
    search: vi.fn(),
    read,
    watch: async () => () => {},
    save: vi.fn()
  }
  render(
    <I18nProvider initialLocale="en">
      <div className="app-shell">
        <WorkspaceFilesControl
          ref={target}
          api={api}
          project={project}
          workspace={project.workspaces[0]!}
        />
      </div>
    </I18nProvider>
  )
  return { target, read, api }
}
const path = 'lib/main.ts'
async function reopenWhileReading(symbol: string) {
  const { target, read } = setup()
  await act(async () => target.current!.open({ path }))
  await act(async () => target.current!.open({ path: 'second.ts' }))
  const refresh = createDeferred<Awaited<ReturnType<WorkspaceFilesApi['read']>>>()
  read.mockReturnValue(refresh.promise)
  await act(async () => target.current!.open({ path, symbol }))
  const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit lib/main.ts' })
  expect(marked()).toEqual([])
  return { refresh, editor }
}

it.each(['render', 'newSymbol'])(
  'resolves %s against the reactivated file instead of the cached tab',
  async (symbol) => {
    const { refresh, editor } = await reopenWhileReading(symbol)
    const text = '// inserted while inactive\n'.repeat(20) + 'function ' + symbol + '() {}'
    await act(async () => refresh.resolve({ kind: 'text', revision: 'two', text }))
    expect(editor.value).toBe(text)
    expect(marked()).toEqual(['21'])
    expect(editor.selectionStart).toBe(text.indexOf(symbol))
    expect(editor.selectionEnd).toBe(editor.selectionStart)
    expect(editor).toHaveFocus()
  }
)

it('does not move the caret or highlight a stale jump after editing during reactivation', async () => {
  const { refresh, editor } = await reopenWhileReading('render')
  const original = editor.value
  const draft = '// draft\nfunction render() {}'
  fireEvent.change(editor, { target: { value: draft } })
  editor.setSelectionRange(2, 2)
  await act(async () => refresh.resolve({ kind: 'text', revision: 'one', text: original }))
  expect(editor.value).toBe(draft)
  expect(editor.selectionStart).toBe(2)
  expect(marked()).toEqual([])
})

it('opens the normal editor with only the requested implementation highlighted', async () => {
  const { target, api } = setup()
  const source = { path, symbol: 'render', line: 2, endLine: 3, focus: { line: 3 } }
  await act(async () => target.current!.open(source))
  const editor = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Edit lib/main.ts'
  })
  expect(editor).toHaveFocus()
  expect(editor.selectionStart).toBe(editor.value.indexOf('}'))
  expect(editor.selectionStart).toBe(editor.selectionEnd)
  expect(marked()).toEqual(['3'])
  await act(async () => target.current!.open({ path }))
  expect(marked()).toEqual([])
  expect(editor.selectionStart).toBe(0)
  await act(async () => target.current!.open(source))
  expect(marked()).toEqual(['3'])
  expect(api.save).not.toHaveBeenCalled()
})
it('marks a deep range in the unwrapped editor without creating thousands of line elements', async () => {
  const { target, read } = setup()
  const text = Array(2100).fill('const a = 1').join('\n')
  read.mockResolvedValue({ kind: 'text', text, revision: 'large' })
  await act(async () => target.current!.open({ path, line: 2080, endLine: 2083 }))
  const editor = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Edit lib/main.ts'
  })
  expect(editor.selectionStart).toBe(editor.selectionEnd)
  expect(editor.value.slice(0, editor.selectionStart).split('\n')).toHaveLength(2080)
  expect(document.querySelector('.workspace-file-source-band')).toHaveStyle({ height: '4lh' })
  expect(document.querySelectorAll('.workspace-file-line')).toHaveLength(0)
})
const marked = () =>
  [...document.querySelectorAll('.workspace-file-line[data-source-line] [data-line]')].map((row) =>
    row.getAttribute('data-line')
  )
it('jumps to source with the real editor and reuses a local draft when revisiting a symbol', async () => {
  const { target, read } = setup()
  expect(target.current).not.toBeNull()
  await act(async () => target.current!.open({ path, symbol: 'render', line: 2, endLine: 3 }))
  const editor = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Edit lib/main.ts'
  })
  const selection = () => editor.value.slice(editor.selectionStart, editor.selectionEnd)
  expect(selection()).toBe('')
  expect(marked()).toEqual(['2', '3'])
  const initialReads = read.mock.calls.length
  fireEvent.change(editor, { target: { value: 'draft\nfunction newer() {}' } })
  expect(marked()).toEqual([])
  await act(async () => target.current!.open({ path, symbol: 'newer' }))
  expect(selection()).toBe('')
  expect(marked()).toEqual(['2'])
  expect(read).toHaveBeenCalledTimes(initialReads)
  await act(async () => target.current!.open({ path, line: 7 }))
  expect(screen.getByRole('alert')).toHaveTextContent(/location/i)
  expect(marked()).toEqual([])
  expect(editor.value).toContain('draft')
})
