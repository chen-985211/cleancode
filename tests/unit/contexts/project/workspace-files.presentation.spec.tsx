import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { WorkspaceFilesPanel } from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesPanel'
import { WorkspaceFilesControl } from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import HighlightedSource from '../../../../src/contexts/project/presentation/components/workspace-files/HighlightedSource'
import { createDeferred } from '../../../fixtures/deferred'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'
import type {
  WorkspaceFilesApi,
  WorkspaceFileChangeListener,
  WorkspaceFilePreview
} from '../../../../src/contexts/project/application/dto/WorkspaceFiles'

const scope = { projectDirectory: '/work/project', workspaceId: 'main' }
const idleWatch: WorkspaceFilesApi['watch'] = async () => () => undefined

it.each(['notes.txt', 'notes.text', 'events.log', 'LICENSE', 'constructor', 'file.__proto__'])(
  'preserves prose and separators as plain text in %s',
  (path) => {
    const text = '工作记录 · Notes\n---\n[ ]\n**ordinary text**'
    const { container } = render(<HighlightedSource path={path} text={text} />)
    expect(container.querySelector('code')?.textContent).toBe(text)
    expect(container.querySelector('[class^="hljs-"]')).toBeNull()
  }
)

it('keeps a Markdown list followed by a thematic break out of the heading highlight', () => {
  const text = '# Guide\n\n- Open notes\n---'
  const { container } = render(<HighlightedSource path="README.md" text={text} />)
  expect(container.querySelector('code')?.textContent).toBe(text)
  expect(
    Array.from(container.querySelectorAll('.hljs-section'), (node) => node.textContent)
  ).toEqual(['# Guide'])
})

it('cancels an in-flight search when the filter changes and when the panel closes', async () => {
  const awaiting = createDeferred<{ paths: string[]; truncated: boolean }>()
  const search = vi.fn<WorkspaceFilesApi['search']>(() => awaiting.promise)
  const cancelSearch = vi.fn(async () => undefined)
  const view = show({ list: async () => [], read: vi.fn(), search, cancelSearch })
  const filter = screen.getByRole('searchbox')
  fireEvent.change(filter, { target: { value: 'first' } })
  await waitFor(() => expect(search).toHaveBeenCalledTimes(1))
  fireEvent.change(filter, { target: { value: 'second' } })
  expect(cancelSearch).toHaveBeenCalledExactlyOnceWith(search.mock.calls[0]![0].requestId)
  await waitFor(() => expect(search).toHaveBeenCalledTimes(2))
  view.unmount()
  expect(cancelSearch.mock.lastCall).toEqual([search.mock.calls[1]![0].requestId])
  expect(search.mock.calls[1]![0].requestId).not.toBe(search.mock.calls[0]![0].requestId)
  awaiting.resolve({ paths: [], truncated: false })
})
function show(
  api: Omit<WorkspaceFilesApi, 'watch' | 'save'> &
    Partial<Pick<WorkspaceFilesApi, 'watch' | 'save'>>,
  onClose = vi.fn()
) {
  return render(
    <I18nProvider initialLocale="en">
      <WorkspaceFilesPanel
        api={{ watch: idleWatch, save: vi.fn(), ...api }}
        scope={scope}
        size={{ width: 700, minWidth: 280, maxWidth: 824, onResize: vi.fn(), onReset: vi.fn() }}
        workspaceName="demo"
        onClose={onClose}
      />
    </I18nProvider>
  )
}

it('renders Markdown, previews the current draft and follows relative workspace links', async () => {
  const source = '# 指南\n\n| Name | Value |\n| --- | --- |\n| Size | 40 |\n\n[Notes](./notes.txt)'
  const save = vi
    .fn<WorkspaceFilesApi['save']>()
    .mockResolvedValue({ kind: 'saved', revision: 'next' })
  show({
    list: async () => [{ path: 'README.md', kind: 'file' }],
    search: vi.fn(),
    read: async ({ path }) => ({
      kind: 'text',
      text: path === 'README.md' ? source : 'Notes',
      revision: 'disk'
    }),
    save
  })
  fireEvent.click(await screen.findByRole('button', { name: 'README.md' }))
  expect(await screen.findByRole('heading', { name: '指南' })).toBeVisible()
  expect(screen.getByRole('table')).toHaveTextContent('Size40')
  fireEvent.click(screen.getByRole('button', { name: 'Source' }))
  const editor = screen.getByRole('textbox', { name: 'Edit README.md' })
  expect(editor).toHaveValue(source)
  fireEvent.change(editor, { target: { value: source.replace('指南', 'Draft') } })
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
  expect(await screen.findByRole('heading', { name: 'Draft' })).toBeVisible()
  fireEvent.keyDown(screen.getByRole('tabpanel'), { key: 's', ctrlKey: true })
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ text: source.replace('指南', 'Draft') })
    )
  )
  fireEvent.click(screen.getByRole('link', { name: 'Notes' }))
  expect(await screen.findByRole('textbox', { name: 'Edit notes.txt' })).toHaveValue('Notes')
})

it('replaces image previews on disk changes and releases the URL when leaving the file', async () => {
  let notify!: WorkspaceFileChangeListener
  let revision = 'first'
  const createObjectURL = vi.fn(() => 'blob:' + revision)
  const revokeObjectURL = vi.fn()
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createObjectURL
      static revokeObjectURL = revokeObjectURL
    }
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  show({
    list: async () => [
      { path: 'picture.png', kind: 'file' },
      { path: 'notes.txt', kind: 'file' }
    ],
    search: vi.fn(),
    read: async ({ path }) =>
      path === 'picture.png'
        ? { kind: 'media', mimeType: 'image/png', bytes: new ArrayBuffer(8), revision }
        : { kind: 'text', text: 'Notes', revision },
    watch: async (_, listener) => {
      notify = listener
      return () => undefined
    }
  })
  fireEvent.click(await screen.findByRole('button', { name: 'picture.png' }))
  expect(await screen.findByRole('img', { name: 'picture.png' })).toHaveAttribute(
    'src',
    'blob:first'
  )
  expect(screen.queryByRole('textbox')).toBeNull()
  revision = 'second'
  act(() => notify([{ kind: 'content', path: 'picture.png' }]))
  await waitFor(() => expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:second'))
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:first')
  fireEvent.click(screen.getByRole('button', { name: 'notes.txt' }))
  await screen.findByRole('textbox', { name: 'Edit notes.txt' })
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:second')
})

it.each([
  { name: 'entry.d.ts', path: 'src/entry.d.ts', token: 'typescript' },
  { name: 'bundle.CJS', path: 'src/bundle.CJS', token: 'javascript' },
  { name: '.prettierrc.json', path: 'src/.prettierrc.json', token: 'prettier' },
  { name: 'eslint.config.js', path: 'src/eslint.config.js', token: 'eslint' },
  { name: 'CLAUDE.md', path: 'src/CLAUDE.md', token: 'claude' },
  { name: 'README.md', path: 'src/README.md', token: 'markdown' },
  { name: 'notes.unknown', path: 'src/notes.unknown', token: 'default' }
])('shows the Pierre $token icon for $name in the tree, search and tabs', async (file) => {
  show({
    list: async ({ path }) =>
      path ? [{ path: file.path, kind: 'file' }] : [{ path: 'src', kind: 'directory' }],
    search: async () => ({ paths: [file.path], truncated: false }),
    read: async () => ({ kind: 'text', revision: 'fixture', text: 'sample' })
  })
  fireEvent.click(await screen.findByRole('button', { name: 'src' }))
  const entry = await screen.findByRole('button', { name: file.name })
  const symbolId = 'file-tree-builtin-' + file.token
  const iconTarget = (element: HTMLElement) =>
    element.querySelector('svg[aria-hidden="true"] use')?.getAttribute('href')
  expect(iconTarget(entry)).toBe('#' + symbolId)
  expect(document.getElementById(symbolId)?.querySelector('path')).toBeTruthy()

  fireEvent.click(entry)
  await screen.findByText('sample')
  const tab = screen.getByRole('tab', { name: file.path })
  expect(iconTarget(tab)).toBe(iconTarget(entry))

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: file.name } })
  const match = await screen.findByRole('button', { name: file.path })
  expect(iconTarget(match)).toBe(iconTarget(tab))
  expect(document.querySelectorAll('symbol[id="' + symbolId + '"]')).toHaveLength(1)
})

it('opens nested and filtered files into distinct, closable tabs with line numbers', async () => {
  const api: WorkspaceFilesApi = {
    watch: idleWatch,
    save: vi.fn(),
    list: async ({ path }) =>
      path === '' ? [{ path: 'src', kind: 'directory' }] : [{ path: 'src/main.ts', kind: 'file' }],
    search: vi.fn(async () => ({ paths: ['tests/main.ts'], truncated: false })),
    read: async ({ path }) => ({
      kind: 'text',
      revision: 'fixture',
      text: path === 'src/main.ts' ? 'const first = 1\n// source' : 'const second = 2'
    })
  }
  const onClose = vi.fn()
  const { container } = show(api, onClose)
  fireEvent.click(await screen.findByRole('button', { name: 'src' }))
  fireEvent.click(await screen.findByRole('button', { name: 'main.ts' }))
  const first = await screen.findByRole('tabpanel')
  await waitFor(() =>
    expect(first.querySelector('code')?.textContent).toBe('const first = 1\n// source')
  )
  expect(
    Array.from(first.querySelectorAll('[data-line]'), (node) => node.getAttribute('data-line'))
  ).toEqual(['1', '2'])
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'test' } })
  fireEvent.click(await screen.findByRole('button', { name: 'tests/main.ts' }))
  expect(api.search).toHaveBeenCalledWith({
    ...scope,
    query: 'test',
    requestId: expect.any(String)
  })
  expect(screen.getAllByRole('tab')).toHaveLength(2)
  await waitFor(() =>
    expect(screen.getByRole('tabpanel').querySelector('code')?.textContent).toBe('const second = 2')
  )
  fireEvent.click(screen.getByRole('button', { name: 'Close tests/main.ts' }))
  expect(screen.getByRole('tab', { selected: true }).getAttribute('title')).toBe('src/main.ts')
  await waitFor(() =>
    expect(screen.getByRole('tabpanel').querySelector('code')?.textContent).toBe(
      'const first = 1\n// source'
    )
  )
  fireEvent.keyDown(container.querySelector('aside')!, { key: 'Escape' })
  expect(onClose).toHaveBeenCalledOnce()
})

it('discards late previews and keeps file markup inert', async () => {
  let finish!: (value: WorkspaceFilePreview) => void
  const pending = new Promise<WorkspaceFilePreview>((resolve) => {
    finish = resolve
  })
  const api: WorkspaceFilesApi = {
    watch: idleWatch,
    save: vi.fn(),
    list: async () => [
      { path: 'slow.txt', kind: 'file' },
      { path: 'new.html', kind: 'file' }
    ],
    search: vi.fn(),
    read: async ({ path }) =>
      path === 'slow.txt'
        ? pending
        : { kind: 'text', revision: 'fixture', text: '<button>literal</button>' }
  }
  show(api)
  fireEvent.click(await screen.findByRole('button', { name: 'slow.txt' }))
  fireEvent.click(screen.getByRole('button', { name: 'new.html' }))
  await act(async () => finish({ kind: 'text', revision: 'fixture', text: 'stale' }))
  expect(screen.getByRole('tabpanel').querySelector('code')?.textContent).toBe(
    '<button>literal</button>'
  )
  expect(screen.queryByRole('button', { name: 'literal' })).toBeNull()
  expect(screen.queryByText('stale')).toBeNull()
})

it('retains logical line numbers and multi-line syntax when long lines wrap', async () => {
  const source = '/* a note\n * 第二行 */\n\nexport const message = "' + 'value '.repeat(50) + '"\n'
  show({
    list: async () => [{ path: 'wrapped.ts', kind: 'file' }],
    search: vi.fn(),
    read: async () => ({ kind: 'text', revision: 'fixture', text: source })
  })
  fireEvent.click(await screen.findByRole('button', { name: 'wrapped.ts' }))
  const panel = screen.getByRole('tabpanel')
  await waitFor(() => expect(panel.querySelectorAll('.hljs-comment')).toHaveLength(2))
  expect(panel.querySelector('code')?.textContent).toBe(source)
  expect(
    Array.from(panel.querySelectorAll('[data-line]'), (node) => node.getAttribute('data-line'))
  ).toEqual(['1', '2', '3', '4', '5'])
})

it('recovers from a failed read and refreshes an already open file', async () => {
  const read = vi
    .fn<WorkspaceFilesApi['read']>()
    .mockRejectedValueOnce({ code: 'WORKSPACE_FILE_UNAVAILABLE' })
    .mockResolvedValueOnce({ kind: 'binary' })
    .mockResolvedValueOnce({ kind: 'text', revision: 'fixture', text: 'new contents' })
  let notify!: WorkspaceFileChangeListener
  const stop = vi.fn()
  const view = show({
    list: async () => [{ path: 'notes', kind: 'file' }],
    search: vi.fn(),
    read,
    watch: async (_, listener) => {
      notify = listener
      return stop
    }
  })
  fireEvent.click(await screen.findByRole('button', { name: 'notes' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  await screen.findByText('Text preview is unavailable for this file format.')
  expect(screen.queryByRole('button', { name: 'Refresh files' })).toBeNull()
  act(() => notify([{ path: 'notes', kind: 'content' }]))
  await screen.findByText('new contents')
  expect(screen.getAllByRole('tab')).toHaveLength(1)
  view.unmount()
  expect(stop).toHaveBeenCalledOnce()
})

it('updates expanded directories and filtered matches without disturbing the active file or focus', async () => {
  let notify!: WorkspaceFileChangeListener
  let names = ['src/visible.txt']
  const read = vi
    .fn<WorkspaceFilesApi['read']>()
    .mockResolvedValue({ kind: 'text', revision: 'fixture', text: 'original' })
  const list = vi.fn<WorkspaceFilesApi['list']>(async ({ path }) =>
    path ? names.map((path) => ({ path, kind: 'file' })) : [{ path: 'src', kind: 'directory' }]
  )
  show({
    list,
    read,
    search: async () => ({ paths: names, truncated: false }),
    watch: async (_, listener) => {
      notify = listener
      return () => undefined
    }
  })
  fireEvent.click(await screen.findByRole('button', { name: 'src' }))
  fireEvent.click(await screen.findByRole('button', { name: 'visible.txt' }))
  await screen.findByText('original')
  const first = screen.getByRole('button', { name: 'visible.txt' })
  first.focus()
  const initialReads = read.mock.calls.length
  const initialLists = list.mock.calls.length
  act(() => notify([{ path: 'src/unrelated.txt', kind: 'content' }]))
  expect(read).toHaveBeenCalledTimes(initialReads)
  expect(list).toHaveBeenCalledTimes(initialLists)
  names.push('src/second.txt')
  act(() => notify([{ path: 'src/second.txt', kind: 'entries' }]))
  await screen.findByRole('button', { name: 'second.txt' })
  expect(screen.getByRole('button', { name: 'src' })).toHaveAttribute('aria-expanded', 'true')
  expect(document.activeElement).toBe(first)
  expect(read).toHaveBeenCalledTimes(initialReads)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '.txt' } })
  await screen.findByRole('button', { name: 'src/visible.txt' })
  names = ['src/visible.txt', 'nested/renamed.txt']
  act(() => notify([{ path: 'nested/renamed.txt', kind: 'entries' }]))
  await screen.findByRole('button', { name: 'nested/renamed.txt' })
  expect(screen.queryByRole('button', { name: 'src/second.txt' })).toBeNull()
  expect(screen.getByRole('tab', { selected: true })).toHaveAccessibleName('src/visible.txt')
})

it('reconciles a burst of saves that arrives during an active read', async () => {
  let notify!: WorkspaceFileChangeListener
  let finishRead!: (preview: WorkspaceFilePreview) => void
  const read = vi
    .fn<WorkspaceFilesApi['read']>()
    .mockResolvedValueOnce({ kind: 'text', revision: 'fixture', text: 'first' })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = resolve
        })
    )
    .mockResolvedValue({ kind: 'text', revision: 'fixture', text: 'last save' })
  show({
    list: async () => [{ path: 'notes.txt', kind: 'file' }],
    search: vi.fn(),
    read,
    watch: async (_, listener) => {
      notify = listener
      return () => undefined
    }
  })
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  await screen.findByText('first')
  const change = [{ path: 'notes.txt', kind: 'content' }] as const
  act(() => {
    notify(change)
    notify(change)
    notify(change)
  })
  expect(read).toHaveBeenCalledTimes(2)
  await act(async () => finishRead({ kind: 'text', revision: 'fixture', text: 'intermediate' }))
  await screen.findByText('last save')
  expect(read).toHaveBeenCalledTimes(3)
  expect(screen.getAllByRole('tab')).toHaveLength(1)
})

it('continues updating when native observation is unavailable and stops when the panel closes', async () => {
  vi.useFakeTimers()
  try {
    let name = 'first.txt'
    const list = vi.fn<WorkspaceFilesApi['list']>(async () => [{ path: name, kind: 'file' }])
    const view = show({
      list,
      read: vi.fn(),
      search: vi.fn(),
      watch: async () => {
        throw new Error('Unavailable')
      }
    })
    await act(async () => {})
    expect(screen.getByRole('button', { name })).toBeVisible()
    name = 'next.txt'
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(screen.getByRole('button', { name })).toBeVisible()
    view.unmount()
    const reads = list.mock.calls.length
    await vi.advanceTimersByTimeAsync(10000)
    expect(list).toHaveBeenCalledTimes(reads)
  } finally {
    vi.useRealTimers()
  }
})

it('opens at 40%, remembers the adjusted proportion across window sizes and resets to the default', async () => {
  const { project } = createWorkbenchSnapshot('/work/demo', 'demo')
  const api: WorkspaceFilesApi = {
    watch: idleWatch,
    save: vi.fn(),
    list: async () => [{ path: 'notes.txt', kind: 'file' }],
    search: vi.fn(),
    read: async () => ({ kind: 'text', revision: 'fixture', text: 'notes' })
  }
  render(
    <I18nProvider initialLocale="en">
      <main className="app-shell">
        <div className="project-sidebar-column" />
        <WorkspaceFilesControl api={api} project={project} workspace={project.workspaces[0]} />
      </main>
    </I18nProvider>
  )
  const shell = screen.getByRole('main')
  let shellWidth = 1440
  Object.defineProperty(shell, 'clientWidth', { get: () => shellWidth })
  vi.spyOn(
    shell.querySelector('.project-sidebar-column')!,
    'getBoundingClientRect'
  ).mockImplementation(() => new DOMRect(0, 0, (shellWidth * 280) / 1200, 800))
  const trigger = screen.getByRole('button', { name: 'Files' })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  await screen.findByText('notes')
  const separator = () => screen.getByRole('separator', { name: 'Resize file sidebar' })
  const width = () => Number(separator().getAttribute('aria-valuenow'))
  const initial = width()
  expect(initial).toBe(576)
  expect(separator()).toHaveAttribute('aria-orientation', 'vertical')
  expect(separator()).toHaveAttribute('aria-controls', screen.getByRole('complementary').id)
  fireEvent.keyDown(separator(), { key: 'ArrowLeft' })
  expect(width()).toBe(initial + 16)
  fireEvent.keyDown(separator(), { key: 'ArrowRight' })
  fireEvent.keyDown(separator(), { key: 'ArrowRight' })
  expect(width()).toBe(initial - 16)
  expect(screen.getByRole('tab', { selected: true })).toHaveAccessibleName('notes.txt')
  fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
  shellWidth = 1800
  fireEvent.click(trigger)
  await screen.findByRole('button', { name: 'notes.txt' })
  expect(width()).toBe(700)
  fireEvent.doubleClick(separator())
  expect(width()).toBe(720)
  fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
  shellWidth = 3000
  fireEvent.click(trigger)
  await screen.findByRole('button', { name: 'notes.txt' })
  expect(width()).toBe(1200)
})

it('clears the previous selection on workspace changes even if its preview is still being read', async () => {
  const first = createWorkbenchSnapshot('/work/demo', 'demo', { workspaceId: 'first' }).project
  const second = createWorkbenchSnapshot('/work/demo', 'demo', { workspaceId: 'second' }).project
  let finish!: (value: WorkspaceFilePreview) => void
  const pending = new Promise<WorkspaceFilePreview>((resolve) => {
    finish = resolve
  })
  const api: WorkspaceFilesApi = {
    watch: idleWatch,
    save: vi.fn(),
    list: async () => [{ path: 'notes.txt', kind: 'file' }],
    search: vi.fn(),
    read: async ({ workspaceId }) =>
      workspaceId === 'first' ? pending : { kind: 'text', revision: 'fixture', text: 'second copy' }
  }
  const workbench = (project: typeof first) => (
    <I18nProvider initialLocale="en">
      <main className="app-shell">
        <WorkspaceFilesControl api={api} project={project} workspace={project.workspaces[0]} />
      </main>
    </I18nProvider>
  )
  const view = render(workbench(first))
  const trigger = screen.getByRole('button', { name: 'Files' })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  view.rerender(workbench(second))
  expect(screen.queryByRole('tab')).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  await screen.findByText('second copy')
  await act(async () => finish({ kind: 'text', revision: 'fixture', text: 'first copy' }))
  expect(screen.queryByText('first copy')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})
