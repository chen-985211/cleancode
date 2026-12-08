import {
  pendingWorkspaceFileDocuments,
  workspaceFileEditing
} from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFileDocument'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { WorkspaceFilesPanel } from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesPanel'
import { WorkspaceFilesControl } from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import { createDeferred } from '../../../fixtures/deferred'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'
import type {
  WorkspaceFilesApi,
  WorkspaceFileChangeListener,
  WorkspaceFileScope,
  WorkspaceFileSaveResult,
  WorkspaceFileText
} from '../../../../src/contexts/project/application/dto/WorkspaceFiles'

const scope = { projectDirectory: '/work/demo', workspaceId: 'main' }
const snapshot = (text: string, revision: string): WorkspaceFileText => ({
  kind: 'text',
  text,
  revision
})
async function setup(
  initial = snapshot('one\r\ntwo\r\n', 'first'),
  fileScope: WorkspaceFileScope = scope
) {
  let disk = initial
  let notify!: WorkspaceFileChangeListener
  const save = vi.fn<WorkspaceFilesApi['save']>(async ({ text, expectedRevision }) => {
    if (expectedRevision !== disk.revision) return { kind: 'conflict', current: disk }
    disk = snapshot(text, disk.revision + '+')
    return { kind: 'saved', revision: disk.revision }
  })
  const api: WorkspaceFilesApi = {
    list: async () => ['a.txt', 'b.txt'].map((path) => ({ path, kind: 'file' })),
    search: vi.fn(),
    read: async ({ path }) => (path === 'a.txt' ? disk : snapshot('', 'empty')),
    save,
    watch: async (_, listener) => {
      notify = listener
      return () => undefined
    }
  }
  const close = vi.fn()
  render(
    <I18nProvider initialLocale="en">
      <WorkspaceFilesPanel
        api={api}
        scope={fileScope}
        workspaceName="demo"
        size={{
          panel: { width: 700, minWidth: 280, maxWidth: 824, onResize: vi.fn(), onReset: vi.fn() },
          tree: { width: 250, onResize: vi.fn(), onReset: vi.fn() }
        }}
        onClose={close}
      />
    </I18nProvider>
  )
  await act(async () => {})
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'a.txt' }))
  })
  const editor = () => screen.getByRole('textbox', { name: 'Edit a.txt' })
  const edit = (value: string) => fireEvent.change(editor(), { target: { value } })
  const advance = async (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  const external = async (next: WorkspaceFileText) => {
    disk = next
    await act(async () => notify([{ path: 'a.txt', kind: 'content' }]))
  }
  return { save, close, editor, edit, advance, external }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('retains a detached draft even when another commit already contains its text', async () => {
  const original = { ...snapshot('original', 'first'), detachedHead: 'a'.repeat(40) }
  const { editor, edit, external, save, advance } = await setup(original, {
    ...scope,
    gitBranch: null
  })
  edit('my draft')
  await external({ ...snapshot('my draft', 'second'), detachedHead: 'b'.repeat(40) })
  expect(editor()).toHaveValue('my draft')
  expect(screen.getByRole('button', { name: 'Reload from disk' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Overwrite file' })).toBeNull()
  fireEvent.keyDown(editor(), { key: 's', ctrlKey: true })
  await advance(3000)
  expect(save).not.toHaveBeenCalled()
  await external(original)
  fireEvent.keyDown(editor(), { key: 's', ctrlKey: true })
  await act(async () => {})
  expect(save).toHaveBeenCalledExactlyOnceWith({
    ...scope,
    gitBranch: null,
    path: 'a.txt',
    text: 'my draft',
    expectedRevision: 'first',
    detachedHead: original.detachedHead
  })
})

it('holds clean and dirty editors read-only during quit and resumes the same draft on cancellation', async () => {
  const { editor, edit, save } = await setup()
  edit('before quit')
  try {
    act(() => workspaceFileEditing.setPaused(true))
    expect(editor()).toHaveAttribute('readonly')
    edit('while quitting')
    expect(editor()).toHaveValue('before quit')
  } finally {
    act(() => workspaceFileEditing.setPaused(false))
  }
  expect(editor()).not.toHaveAttribute('readonly')
  edit('after cancellation')
  fireEvent.keyDown(editor(), { key: 's', ctrlKey: true })
  await act(async () => {})
  expect(save.mock.lastCall?.[0].text).toBe('after cancellation')
})

it('debounces from the last edit, keeps CRLF, and saves an inactive tab to its original path', async () => {
  const { save, edit, advance } = await setup()
  edit('first\ntwo\n')
  await advance(2900)
  edit('latest\ntwo\n')
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'b.txt' }))
  })
  expect(screen.getByRole('textbox', { name: 'Edit b.txt' })).toHaveValue('')
  await advance(2999)
  expect(save).not.toHaveBeenCalled()
  await advance(1)
  expect(save).toHaveBeenCalledExactlyOnceWith({
    ...scope,
    path: 'a.txt',
    expectedRevision: 'first',
    text: 'latest\r\ntwo\r\n'
  })
})

it.each(['metaKey', 'ctrlKey'])(
  'flushes immediately with %s+S without duplicating an in-flight write',
  async (modifier) => {
    const { save, edit, editor, advance } = await setup()
    let finish!: (value: WorkspaceFileSaveResult) => void
    save.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    save.mockResolvedValueOnce({ kind: 'saved', revision: 'third' })
    edit('first')
    fireEvent.keyDown(editor(), { key: 's', [modifier]: true })
    expect(save).toHaveBeenCalledTimes(1)
    edit('latest')
    fireEvent.keyDown(editor(), { key: 's', [modifier]: true })
    expect(save).toHaveBeenCalledTimes(1)
    await act(async () => finish({ kind: 'saved', revision: 'second' }))
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.lastCall?.[0]).toMatchObject({ text: 'latest', expectedRevision: 'second' })
    await advance(3000)
    expect(save).toHaveBeenCalledTimes(2)
  }
)

it('pauses auto-save on external edits, keeps the draft on close, and writes only the version chosen for overwrite', async () => {
  const { save, close, editor, edit, advance, external } = await setup()
  edit('my draft')
  await external(snapshot('outside', 'second'))
  expect(editor()).toHaveValue('my draft')
  await advance(4000)
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
  })
  expect(close).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Overwrite file' }))
  })
  expect(save).toHaveBeenCalledExactlyOnceWith({
    ...scope,
    path: 'a.txt',
    expectedRevision: 'second',
    text: 'my draft'
  })
  edit('another draft')
  await external(snapshot('new on disk', 'third'))
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Reload from disk' }))
  })
  expect(editor()).toHaveValue('new on disk')
  await advance(3000)
  expect(save).toHaveBeenCalledOnce()
})

it('waits for IME composition to finish and keeps the editor open if a close-time save fails', async () => {
  const { save, close, editor, edit, advance } = await setup()
  fireEvent.compositionStart(editor())
  edit('中文')
  await advance(4000)
  expect(save).not.toHaveBeenCalled()
  fireEvent.compositionEnd(editor())
  save.mockRejectedValueOnce({ code: 'WORKSPACE_FILE_SAVE_FAILED' })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Close a.txt' }))
  })
  expect(save).toHaveBeenCalledOnce()
  expect(editor()).toHaveValue('中文')
  expect(screen.getByRole('alert')).toBeVisible()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
  })
  expect(save).toHaveBeenCalledTimes(2)
  expect(close).toHaveBeenCalledOnce()
})

async function openSwitchableWorkspace(files: Pick<WorkspaceFilesApi, 'read' | 'save'>) {
  const api: WorkspaceFilesApi = {
    list: async () => ['notes', 'other.txt'].map((path) => ({ path, kind: 'file' })),
    search: vi.fn(),
    watch: async () => () => undefined,
    ...files
  }
  function workbench(workspaceId: string) {
    const { project } = createWorkbenchSnapshot('/work/demo', 'demo', { workspaceId })
    return (
      <I18nProvider initialLocale="en">
        <main className="app-shell">
          <WorkspaceFilesControl api={api} project={project} workspace={project.workspaces[0]} />
        </main>
      </I18nProvider>
    )
  }
  const view = render(workbench('first'))
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Files' }))
  })
  const select = (name = 'notes') =>
    act(async () => {
      fireEvent.click(screen.getByRole('button', { name }))
    })
  await select()
  return {
    api,
    select,
    switchTo: (id: string) => act(async () => view.rerender(workbench(id))),
    editor: () => screen.getByRole('textbox', { name: 'Edit notes' })
  }
}

it('retains a pending draft only for its original workspace and checks disk again on return', async () => {
  let disk = snapshot('original', 'one')
  const save = vi.fn()
  const { editor, select, switchTo } = await openSwitchableWorkspace({
    read: async ({ workspaceId }) =>
      workspaceId === 'first' ? disk : snapshot('other workspace', 'other'),
    save
  })
  fireEvent.change(editor(), { target: { value: 'keep this draft' } })
  await switchTo('second')
  await select()
  expect(editor()).toHaveValue('other workspace')
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000)
  })
  expect(save).not.toHaveBeenCalled()
  disk = snapshot('updated while away', 'new')
  await switchTo('first')
  expect(editor()).toHaveValue('keep this draft')
  expect(screen.getByRole('button', { name: 'Reload from disk' })).toBeVisible()
})

it('resumes an inactive draft only after returning to the workspace that owns its tab', async () => {
  const save = vi
    .fn<WorkspaceFilesApi['save']>()
    .mockResolvedValue({ kind: 'saved', revision: 'two' })
  const { editor, select, switchTo } = await openSwitchableWorkspace({
    read: async () => snapshot('original', 'one'),
    save
  })
  fireEvent.change(editor(), { target: { value: 'pending in notes' } })
  await select('other.txt')
  await switchTo('second')
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3100)
  })
  expect(save).not.toHaveBeenCalled()
  await switchTo('first')
  expect(screen.getByRole('tab', { selected: true })).toHaveAccessibleName('other.txt')
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000)
  })
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      workspaceId: 'first',
      path: 'notes',
      expectedRevision: 'one',
      text: 'pending in notes'
    })
  )
})

it.each(['same revision', 'changed on disk'])(
  'rechecks a hidden draft on workspace return before flushing it on exit with %s',
  async (diskState) => {
    const original = snapshot('original', 'one')
    const recheck = createDeferred<WorkspaceFileText>()
    let disk: WorkspaceFileText | Promise<WorkspaceFileText> = original
    const read = vi.fn<WorkspaceFilesApi['read']>(async () => disk)
    const save = vi
      .fn<WorkspaceFilesApi['save']>()
      .mockResolvedValue({ kind: 'saved', revision: 'two' })
    const { api, editor, switchTo } = await openSwitchableWorkspace({ read, save })
    fireEvent.change(editor(), { target: { value: 'draft in first' } })
    await switchTo('second')
    fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
    expect(screen.queryByRole('complementary')).toBeNull()
    read.mockClear()
    disk = recheck.promise
    await switchTo('first')
    expect(read).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ workspaceId: 'first', path: 'notes' })
    )
    const [draft] = pendingWorkspaceFileDocuments(api)
    const flushed = draft.finish()
    expect(save).not.toHaveBeenCalled()
    recheck.resolve(diskState === 'same revision' ? original : snapshot('external', 'changed'))
    expect(await flushed).toBe(diskState === 'same revision')
    if (diskState === 'same revision') {
      expect(save).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          workspaceId: 'first',
          path: 'notes',
          expectedRevision: 'one',
          text: 'draft in first'
        })
      )
    } else {
      expect(save).not.toHaveBeenCalled()
      expect(draft.getSnapshot().draft).toBe('draft in first')
    }
  }
)

it('suspends autosave again when leaving a workspace with the file panel hidden', async () => {
  const save = vi
    .fn<WorkspaceFilesApi['save']>()
    .mockResolvedValue({ kind: 'saved', revision: 'two' })
  const { editor, switchTo } = await openSwitchableWorkspace({
    read: async () => snapshot('original', 'one'),
    save
  })
  fireEvent.change(editor(), { target: { value: 'pending' } })
  await switchTo('second')
  fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
  await switchTo('first')
  await switchTo('second')
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3100)
  })
  expect(save).not.toHaveBeenCalled()
  await switchTo('first')
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000)
  })
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ workspaceId: 'first', text: 'pending' })
  )
  expect(screen.queryByRole('complementary')).toBeNull()
})

it('preserves the restored draft if a read from before the switch finishes after returning', async () => {
  const stale = createDeferred<WorkspaceFileText>()
  let disk: WorkspaceFileText | Promise<WorkspaceFileText> = snapshot('original', 'one')
  const { editor, switchTo } = await openSwitchableWorkspace({
    read: async () => disk,
    save: vi.fn()
  })
  fireEvent.change(editor(), { target: { value: 'my draft' } })
  disk = stale.promise
  fireEvent(window, new Event('focus'))
  await switchTo('second')
  disk = snapshot('updated on disk', 'latest')
  await switchTo('first')
  await act(async () => stale.resolve(snapshot('my draft', 'outdated')))
  expect(editor()).toHaveValue('my draft')
  expect(screen.getByRole('button', { name: 'Reload from disk' })).toBeVisible()
})

it('keeps the new workspace sidebar open if a close-time save from the previous workspace finishes late', async () => {
  let settle!: (result: WorkspaceFileSaveResult) => void
  const { editor, switchTo } = await openSwitchableWorkspace({
    read: async () => snapshot('original', 'one'),
    save: () =>
      new Promise((resolve) => {
        settle = resolve
      })
  })
  fireEvent.change(editor(), { target: { value: 'save this' } })
  fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
  await switchTo('second')
  await act(async () => settle({ kind: 'saved', revision: 'two' }))
  expect(screen.getByRole('complementary')).toBeVisible()
})

it('auto-saves further typing three seconds after input even while resolving a conflict', async () => {
  const { save, edit, advance, external } = await setup()
  edit('first draft')
  await external(snapshot('external', 'conflict'))
  let finish!: (result: WorkspaceFileSaveResult) => void
  save
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    .mockResolvedValueOnce({ kind: 'saved', revision: 'latest' })
  fireEvent.click(screen.getByRole('button', { name: 'Overwrite file' }))
  edit('newer draft')
  await advance(2000)
  await act(async () => finish({ kind: 'saved', revision: 'overwritten' }))
  await advance(999)
  expect(save).toHaveBeenCalledTimes(1)
  await advance(1)
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.lastCall?.[0]).toMatchObject({
    text: 'newer draft',
    expectedRevision: 'overwritten'
  })
})
