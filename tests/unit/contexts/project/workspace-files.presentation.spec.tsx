import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { posix } from 'node:path'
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

it('switches the workspace file tree to a flat path list and keeps the selected document', async () => {
  show({
    list: async ({ path }) =>
      path
        ? [{ path: posix.join(path, 'readme.txt'), kind: 'file' }]
        : [
            { path: 'src', kind: 'directory' },
            { path: 'tests', kind: 'directory' }
          ],
    search: async () => ({ paths: ['tests/readme.txt', 'src/docs/guide.txt'], truncated: false }),
    read: async ({ path }) => ({ kind: 'text', revision: path, text: path })
  })
  expect(await screen.findByRole('button', { name: 'src' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Show as list' }))
  fireEvent.click(await screen.findByTitle('tests/readme.txt'))
  expect(screen.getByRole('tab', { selected: true })).toHaveAccessibleName('tests/readme.txt')
  expect(screen.getByTitle('src/readme.txt')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'src' })).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'readme' } })
  await waitFor(() => expect(screen.queryByTitle('src/readme.txt')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'Show as tree' }))
  expect(await screen.findByRole('button', { name: 'tests', expanded: true })).toBeVisible()
  expect(screen.getByRole('button', { name: 'src / docs', expanded: true })).toHaveAttribute(
    'title',
    'src/docs'
  )
  expect(screen.getByRole('button', { name: 'tests/readme.txt' })).toHaveAttribute(
    'aria-current',
    'true'
  )
})

it('opens a chain in one row, keeps its keyboard target and splits it when a sibling appears', async () => {
  let notify!: WorkspaceFileChangeListener
  let split = false
  const file = 'src/ui/panel/view.ts'
  const list = vi.fn<WorkspaceFilesApi['list']>(async ({ path }) => {
    if (!path)
      return [
        { path: 'src', kind: 'directory' },
        { path: 'untouched', kind: 'directory' }
      ]
    if (path === 'src') return [{ path: 'src/ui', kind: 'directory' }]
    if (path === 'src/ui')
      return split
        ? [
            { path: 'src/ui/panel', kind: 'directory' },
            { path: 'src/ui/readme.md', kind: 'file' }
          ]
        : [{ path: 'src/ui/panel', kind: 'directory' }]
    return [{ path: file, kind: 'file' }]
  })
  show({
    list,
    watch: async (_, listener) => {
      notify = listener
      return () => undefined
    },
    search: vi.fn(),
    read: async () => ({ kind: 'text', text: 'contents', revision: '1' })
  })
  const folder = await screen.findByRole('button', { name: 'src', expanded: false })
  folder.focus()
  fireEvent.keyDown(folder, { key: 'ArrowRight' })
  expect(await screen.findByRole('button', { name: 'src / ui / panel', expanded: true })).toBe(
    folder
  )
  const row = await screen.findByRole('button', { name: 'view.ts' })
  expect(row).toHaveAttribute('title', file)
  expect(folder).toHaveFocus()
  fireEvent.click(row)
  expect(screen.getByRole('tab', { selected: true })).toHaveAccessibleName(file)
  fireEvent.keyDown(folder, { key: 'ArrowLeft' })
  expect(folder).toHaveAttribute('aria-expanded', 'false')
  expect(folder).toHaveAccessibleName('src / ui / panel')
  expect(screen.queryByRole('button', { name: 'view.ts' })).toBeNull()
  fireEvent.click(folder)
  await screen.findByRole('button', { name: 'view.ts' })
  split = true
  act(() => notify([{ path: 'src/ui/readme.md', kind: 'entries' }]))
  expect(await screen.findByRole('button', { name: 'src / ui', expanded: true })).toBe(folder)
  expect(await screen.findByRole('button', { name: 'panel', expanded: true })).toBeVisible()
  expect(screen.getByRole('button', { name: 'readme.md' })).toBeVisible()
  expect(await screen.findByRole('button', { name: 'view.ts' })).toHaveAttribute(
    'aria-current',
    'true'
  )
  fireEvent.click(screen.getByRole('button', { name: 'panel', expanded: true }))
  split = false
  act(() => notify([{ path: 'src/ui/readme.md', kind: 'entries' }]))
  await screen.findByRole('button', { name: 'src / ui / panel', expanded: false })
  expect(screen.queryByRole('button', { name: 'view.ts' })).toBeNull()
  fireEvent.click(folder)
  expect(await screen.findByRole('button', { name: 'view.ts' })).toBeVisible()
  expect(list.mock.calls.some(([target]) => target.path === 'untouched')).toBe(false)
})

it('pages the flat file list and refreshes nested entries when the workspace changes', async () => {
  let notify!: WorkspaceFileChangeListener
  const files = Array.from({ length: 151 }, (_, index) => ({
    kind: 'file' as const,
    path: posix.join('src', index + '.txt')
  }))
  show({
    watch: async (_, listener) => {
      notify = listener
      return () => undefined
    },
    list: async ({ path }) => (path ? files : [{ path: 'src', kind: 'directory' }]),
    search: vi.fn(),
    read: vi.fn()
  })
  fireEvent.click(screen.getByRole('button', { name: 'Show as list' }))
  const more = await screen.findByRole('button', { name: 'Show more' })
  expect(screen.queryByTitle('src/150.txt')).toBeNull()
  fireEvent.click(more)
  expect(await screen.findByTitle('src/150.txt')).toBeVisible()
  files.splice(0, 1, { path: 'src/renamed.txt', kind: 'file' })
  act(() => notify([{ path: 'src/renamed.txt', kind: 'entries' }]))
  expect(await screen.findByTitle('src/renamed.txt')).toBeVisible()
  expect(screen.queryByTitle('src/0.txt')).toBeNull()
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
        size={{
          panel: { width: 700, minWidth: 280, maxWidth: 824, onResize: vi.fn(), onReset: vi.fn() },
          tree: { width: 250, onResize: vi.fn(), onReset: vi.fn() }
        }}
        workspaceName="demo"
        onClose={onClose}
      />
    </I18nProvider>
  )
}

it('renders Markdown, previews the current draft and follows relative workspace links', async () => {
  // Load the real lazy renderer outside the DOM assertion's retry window.
  await import('../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceMarkdown')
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

function workspaceFilesView(
  api: WorkspaceFilesApi,
  project: ReturnType<typeof createWorkbenchSnapshot>['project']
) {
  return (
    <I18nProvider initialLocale="en">
      <main className="app-shell">
        <WorkspaceFilesControl api={api} project={project} workspace={project.workspaces[0]} />
      </main>
    </I18nProvider>
  )
}

it.each(['guide.md', 'icon.svg'])(
  'remembers the source mode for %s after closing the last tab and revisiting the workspace',
  async (path) => {
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = () => 'blob:icon'
        static revokeObjectURL = () => undefined
      }
    )
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const api: WorkspaceFilesApi = {
      watch: idleWatch,
      save: vi.fn(),
      search: vi.fn(),
      list: async () => [{ path, kind: 'file' }],
      read: async () => ({
        kind: 'text',
        revision: 'one',
        text: path.endsWith('.md') ? '# Guide' : '<svg/>'
      })
    }
    const workbench = (workspaceId: string) =>
      workspaceFilesView(
        api,
        createWorkbenchSnapshot('/work/demo', 'demo', { workspaceId }).project
      )
    const view = render(workbench('first'))
    fireEvent.click(screen.getByRole('button', { name: 'Files' }))
    const open = async () => {
      const file = await screen.findByRole('button', { name: path })
      await act(async () => {
        fireEvent.click(file)
      })
    }
    await open()
    fireEvent.click(await screen.findByRole('button', { name: 'Source' }))
    await screen.findByRole('textbox', { name: 'Edit ' + path })
    fireEvent.click(screen.getByRole('button', { name: 'Close ' + path }))
    view.rerender(workbench('second'))
    await open()
    expect(await screen.findByRole('button', { name: 'Preview' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    view.rerender(workbench('first'))
    expect(screen.queryByRole('tab')).toBeNull()
    await open()
    expect(await screen.findByRole('button', { name: 'Source' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  }
)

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
  const workbench = (project: typeof first) => workspaceFilesView(api, project)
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

it.each([
  ['another worktree', '/work/demo', 'linked', 'feature'],
  ['another checkout in the same worktree', '/work/demo', 'default', 'feature'],
  ['another project', '/work/other', 'default', 'main']
])(
  'restores open tabs, their order and the selected file after visiting %s',
  async (_, dir, id, branch) => {
    let revision = 'before'
    const api: WorkspaceFilesApi = {
      watch: idleWatch,
      save: vi.fn(),
      list: async () =>
        ['first.txt', 'shared.txt', 'closed.txt'].map((path) => ({ path, kind: 'file' })),
      search: vi.fn(),
      read: async ({ projectDirectory, workspaceId, gitBranch, path }) => ({
        kind: 'text',
        revision,
        text: [projectDirectory, workspaceId, gitBranch, path, revision].join(' ')
      })
    }
    function workbench(directory: string, workspaceId: string, gitBranch: string) {
      const { project } = createWorkbenchSnapshot(directory, directory, { workspaceId, gitBranch })
      return workspaceFilesView(api, project)
    }
    const first = () => workbench('/work/demo', 'default', 'main')
    const second = () => workbench(dir, id, branch)
    const tabNames = () => screen.queryAllByRole('tab').map((tab) => tab.title)
    const view = render(first())
    fireEvent.click(screen.getByRole('button', { name: 'Files' }))
    for (const name of ['first.txt', 'shared.txt', 'closed.txt']) {
      fireEvent.click(await screen.findByRole('button', { name }))
    }
    fireEvent.click(screen.getByRole('button', { name: 'Close closed.txt' }))
    fireEvent.click(screen.getByRole('tab', { name: 'first.txt' }))
    view.rerender(second())
    expect(tabNames()).toEqual([])
    fireEvent.click(await screen.findByRole('button', { name: 'shared.txt' }))
    expect(await screen.findByRole('textbox', { name: 'Edit shared.txt' })).toHaveValue(
      [dir, id, branch, 'shared.txt', 'before'].join(' ')
    )
    revision = 'after'
    view.rerender(first())
    expect(tabNames()).toEqual(['first.txt', 'shared.txt'])
    expect(screen.getByRole('tab', { selected: true })).toHaveAccessibleName('first.txt')
    expect(await screen.findByRole('textbox', { name: 'Edit first.txt' })).toHaveValue(
      '/work/demo default main first.txt after'
    )
    fireEvent.click(screen.getByRole('tab', { name: 'shared.txt' }))
    expect(await screen.findByRole('textbox', { name: 'Edit shared.txt' })).toHaveValue(
      '/work/demo default main shared.txt after'
    )
    view.rerender(second())
    expect(tabNames()).toEqual(['shared.txt'])
    expect(await screen.findByRole('textbox', { name: 'Edit shared.txt' })).toHaveValue(
      [dir, id, branch, 'shared.txt', 'after'].join(' ')
    )
  }
)
