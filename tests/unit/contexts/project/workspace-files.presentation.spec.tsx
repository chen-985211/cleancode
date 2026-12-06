import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { WorkspaceFilesPanel } from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesPanel'
import { WorkspaceFilesControl } from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'
import type {
  WorkspaceFilesApi,
  WorkspaceFilePreview
} from '../../../../src/contexts/project/application/dto/WorkspaceFiles'

const scope = { projectDirectory: '/work/project', workspaceId: 'main' }
function show(api: WorkspaceFilesApi, onClose = vi.fn()) {
  return render(
    <I18nProvider initialLocale="en">
      <WorkspaceFilesPanel api={api} scope={scope} workspaceName="demo" onClose={onClose} />
    </I18nProvider>
  )
}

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
    read: async () => ({ kind: 'text', text: 'sample' })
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
    list: async ({ path }) =>
      path === '' ? [{ path: 'src', kind: 'directory' }] : [{ path: 'src/main.ts', kind: 'file' }],
    search: vi.fn(async () => ({ paths: ['tests/main.ts'], truncated: false })),
    read: async ({ path }) => ({
      kind: 'text',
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
  expect(api.search).toHaveBeenCalledWith({ ...scope, query: 'test' })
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
    list: async () => [
      { path: 'slow.txt', kind: 'file' },
      { path: 'new.html', kind: 'file' }
    ],
    search: vi.fn(),
    read: async ({ path }) =>
      path === 'slow.txt' ? pending : { kind: 'text', text: '<button>literal</button>' }
  }
  show(api)
  fireEvent.click(await screen.findByRole('button', { name: 'slow.txt' }))
  fireEvent.click(screen.getByRole('button', { name: 'new.html' }))
  await act(async () => finish({ kind: 'text', text: 'stale' }))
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
    read: async () => ({ kind: 'text', text: source })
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
    .mockResolvedValueOnce({ kind: 'text', text: 'new contents' })
  show({ list: async () => [{ path: 'notes', kind: 'file' }], search: vi.fn(), read })
  fireEvent.click(await screen.findByRole('button', { name: 'notes' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  await screen.findByText('Text preview is unavailable for this file format.')
  fireEvent.click(screen.getByRole('button', { name: 'Refresh files' }))
  await screen.findByText('new contents')
  expect(screen.getAllByRole('tab')).toHaveLength(1)
})

it('clears the previous selection on workspace changes even if its preview is still being read', async () => {
  const first = createWorkbenchSnapshot('/work/demo', 'demo', { workspaceId: 'first' }).project
  const second = createWorkbenchSnapshot('/work/demo', 'demo', { workspaceId: 'second' }).project
  let finish!: (value: WorkspaceFilePreview) => void
  const pending = new Promise<WorkspaceFilePreview>((resolve) => {
    finish = resolve
  })
  const api: WorkspaceFilesApi = {
    list: async () => [{ path: 'notes.txt', kind: 'file' }],
    search: vi.fn(),
    read: async ({ workspaceId }) =>
      workspaceId === 'first' ? pending : { kind: 'text', text: 'second copy' }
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
  await act(async () => finish({ kind: 'text', text: 'first copy' }))
  expect(screen.queryByText('first copy')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})
