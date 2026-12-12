import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createDeferred } from '../../../fixtures/deferred'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'
import { WorkspaceFilesPanel } from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesPanel'
import type { WorkspaceFilesApi } from '../../../../src/contexts/project/application/dto/WorkspaceFiles'
import type {
  WorkspaceGitApi,
  WorkspaceGitHistory,
  WorkspaceGitOverview
} from '../../../../src/contexts/project/application/dto/WorkspaceGit'

const scope = { projectDirectory: '/work/project', workspaceId: 'selected', gitBranch: 'main' }
const head = 'a'.repeat(40)
const change = { path: 'src/nested/file.ts', status: 'M' as const }
const snapshot = { kind: 'repository' as const, head, branch: 'main', staged: [], working: [] }

function openPanel(overrides: Partial<WorkspaceGitApi> = {}, width = 800) {
  const save = vi
    .fn<WorkspaceFilesApi['save']>()
    .mockResolvedValue({ kind: 'saved', revision: '2' })
  const gitApi = {
    overview: vi.fn(async () => snapshot),
    history: vi.fn(async () => ({
      commits: [{ id: head, parents: [], subject: 'First change' }],
      more: false
    })),
    commitFiles: vi.fn(async () => [change]),
    diff: vi.fn(async () => ({ kind: 'patch' as const, text: '@@ -1 +1 @@\n-before\n+after\n' })),
    ...overrides
  }
  render(
    <I18nProvider initialLocale="en">
      <WorkspaceFilesPanel
        api={{
          watch: async () => () => undefined,
          list: async () => [{ path: 'notes.txt', kind: 'file' }],
          search: vi.fn(),
          read: async () => ({ kind: 'text', text: 'notes', revision: '1' }),
          save
        }}
        gitApi={gitApi}
        scope={scope}
        workspaceName="project"
        size={{
          panel: { width, minWidth: 280, maxWidth: 900, onResize: vi.fn(), onReset: vi.fn() },
          tree: { width: 250, onResize: vi.fn(), onReset: vi.fn() }
        }}
        onClose={vi.fn()}
      />
    </I18nProvider>
  )
  return { ...gitApi, save }
}

it.each([800, 320])('toggles either list with no file selected at %i px', async (width) => {
  openPanel({}, width)
  const files = screen.getByRole('button', { name: 'File list' })
  const git = screen.getByRole('button', { name: 'Source control' })
  expect(git.nextElementSibling).toBe(files)
  await screen.findByRole('button', { name: 'notes.txt' })
  fireEvent.click(files)
  expect(files).toHaveAttribute('aria-expanded', 'false')
  expect(files).toHaveFocus()
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(screen.getByText('Select a file to view or edit')).toBeVisible()
  fireEvent.click(files)
  expect(files).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('searchbox')).toBeVisible()
  fireEvent.click(git)
  expect(await screen.findByText('No changes')).toBeVisible()
  expect(files).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(git)
  expect(git).toHaveAttribute('aria-expanded', 'false')
  expect(git).toHaveFocus()
  expect(screen.queryByRole('region', { name: 'Commit history' })).toBeNull()
  expect(screen.getByText('Select a changed file to view its diff')).toBeVisible()
  fireEvent.click(git)
  expect(git).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('No changes')).toBeVisible()
  await act(async () => {
    fireEvent.click(files)
  })
  expect(screen.getByRole('searchbox')).toBeVisible()
})

it('keeps one live count per changed path across both lists, including when the sidebar is folded', async () => {
  let status: WorkspaceGitOverview = {
    ...snapshot,
    staged: [change, { path: 'new.txt', previousPath: 'old.txt', status: 'R' }],
    working: [change, { path: 'extra.txt', status: '?' }]
  }
  const overview = vi.fn(async () => status)
  const api = openPanel({ overview })
  const git = screen.getByRole('button', { name: 'Source control' })
  expect(await within(git).findByText('3')).toBeVisible()
  expect(git).toHaveAccessibleDescription('Changed files: 3')
  expect(api.history).not.toHaveBeenCalled()
  fireEvent.click(git)
  expect(await screen.findByRole('button', { name: /First change/ })).toBeVisible()
  expect(overview).toHaveBeenCalledTimes(1)
  fireEvent.click(git)
  status = { ...snapshot, working: [change] }
  fireEvent(window, new Event('focus'))
  expect(await within(git).findByText('1')).toBeVisible()
  status = snapshot
  fireEvent(window, new Event('focus'))
  await waitFor(() => expect(git).toHaveTextContent(/^$/))
  fireEvent.click(git)
  expect(screen.getByText('No changes')).toBeVisible()
  status = { kind: 'non-repository' }
  fireEvent(window, new Event('focus'))
  expect(await screen.findByText('This workspace is not a Git repository.')).toBeVisible()
  expect(git).toHaveTextContent(/^$/)
})

it.each([
  [999, '999'],
  [1000, '999+']
] as const)(
  'keeps the exact count of %i files available on a compact badge',
  async (count, label) => {
    const working = Array.from({ length: count }, (_, index) => ({
      ...change,
      path: index + '.ts'
    }))
    openPanel({ overview: async () => ({ ...snapshot, working }) })
    const git = screen.getByRole('button', { name: 'Source control' })
    expect(await within(git).findByText(label)).toBeVisible()
    expect(git).toHaveAccessibleDescription('Changed files: ' + count)
    expect(git.title).toContain('Changed files: ' + count)
  }
)

it('folds the history section and individual commits while keeping the selected diff', async () => {
  const api = openPanel()
  const git = screen.getByRole('button', { name: 'Source control' })
  fireEvent.click(git)
  const history = await screen.findByRole('button', { name: 'Commit history', expanded: true })
  const commit = await screen.findByRole('button', { name: /First change/, expanded: false })
  fireEvent.click(commit)
  fireEvent.click(await screen.findByTitle(change.path))
  expect(await screen.findByText('after')).toBeVisible()
  fireEvent.click(history)
  expect(history).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: /First change/ })).toBeNull()
  expect(screen.getByText('after')).toBeVisible()
  fireEvent.click(history)
  expect(commit).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByTitle(change.path)).toBeVisible()
  expect(api.commitFiles).toHaveBeenCalledTimes(1)
  fireEvent.click(commit)
  expect(commit).toHaveAttribute('aria-expanded', 'false')
  await waitFor(() => expect(screen.queryByTitle(change.path)).toBeNull())
  expect(screen.getByText('after')).toBeVisible()
})

it('reverses a partial history fold without hiding or reloading the graph mid-motion', async () => {
  const api = openPanel()
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  const commit = await screen.findByRole('button', { name: /First change/ })
  const toggle = screen.getByRole('button', { name: 'Commit history' })
  const region = screen.getByRole('region', { name: 'Commit history' })
  const graph = document.getElementById(toggle.getAttribute('aria-controls')!)!
  const progress = () => Number(region.style.getPropertyValue('--project-disclosure-progress'))
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  expect(graph).toBeVisible()
  fireEvent.click(toggle)
  expect(graph).not.toHaveAttribute('hidden')
  expect(graph).toHaveAttribute('inert')
  expect(graph).toHaveAttribute('aria-hidden', 'true')
  act(() => vi.advanceTimersByTime(80))
  const halfway = progress()
  expect(halfway).toBeGreaterThan(0)
  expect(halfway).toBeLessThan(1)
  fireEvent.click(toggle)
  expect(progress()).toBe(halfway)
  expect(graph).not.toHaveAttribute('inert')
  act(() => vi.runAllTimers())
  expect(progress()).toBe(1)
  expect(screen.getByRole('button', { name: /First change/ })).toBe(commit)
  expect(api.history).toHaveBeenCalledTimes(1)
  fireEvent.click(toggle)
  act(() => vi.runAllTimers())
  expect(progress()).toBe(0)
})

it('resizes history from its top edge and restores the chosen height after folding', async () => {
  const measuredHeight = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
  onTestFinished(() => measuredHeight.mockRestore())
  openPanel()
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  const toggle = await screen.findByRole('button', { name: 'Commit history', expanded: true })
  const separator = { name: 'Resize commit history' }
  const handle = screen.getByRole('separator', separator)
  const size = () => Number(handle.getAttribute('aria-valuenow'))
  expect(handle).toHaveAttribute('aria-orientation', 'horizontal')
  expect(document.getElementById(handle.getAttribute('aria-controls')!)).toContainElement(
    await screen.findByRole('button', { name: /First change/ })
  )
  expect(size()).toBe(300)
  fireEvent.keyDown(handle, { key: 'ArrowUp' })
  expect(size()).toBe(316)
  fireEvent.keyDown(handle, { key: 'ArrowDown' })
  expect(size()).toBe(300)
  handle.setPointerCapture = vi.fn()
  fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 350 })
  fireEvent.pointerMove(handle, { pointerId: 1, clientY: 950 })
  expect(size()).toBe(Number(handle.getAttribute('aria-valuemin')))
  fireEvent.pointerMove(handle, { pointerId: 1, clientY: 0 })
  expect(size()).toBe(Number(handle.getAttribute('aria-valuemax')))
  fireEvent.pointerMove(handle, { pointerId: 1, clientY: 270 })
  fireEvent.pointerUp(handle, { pointerId: 1 })
  expect(size()).toBe(380)
  fireEvent.click(toggle)
  expect(screen.queryByRole('separator', separator)).toBeNull()
  fireEvent.click(toggle)
  const reopened = screen.getByRole('separator', separator)
  expect(reopened).toHaveAttribute('aria-valuenow', '380')
  fireEvent.doubleClick(reopened)
  expect(reopened).toHaveAttribute('aria-valuenow', '300')
})

it('opens a commit and its file diff on a clean checkout, then returns to the open document', async () => {
  const git = openPanel()
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  expect(await screen.findByRole('textbox', { name: 'Edit notes.txt' })).toHaveValue('notes')
  const sourceControl = screen.getByRole('button', { name: 'Source control' })
  fireEvent.click(sourceControl)
  expect(await screen.findByText('No changes')).toBeVisible()
  fireEvent.click(await screen.findByRole('button', { name: /First change/ }))
  fireEvent.click(await screen.findByTitle(change.path))
  expect(git.diff).toHaveBeenCalledWith({ ...scope, comparison: { commit: head }, change })
  expect(await screen.findByText('after')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'File list' }))
  expect(screen.getByRole('tab', { selected: true })).toHaveAccessibleName(
    /file\.ts.*Commit aaaaaaaa/i
  )
  expect(screen.getByText('after')).toBeVisible()
  fireEvent.click(screen.getByRole('tab', { name: 'notes.txt' }))
  expect(await screen.findByRole('textbox', { name: 'Edit notes.txt' })).toHaveValue('notes')
})

it('shares one ordered, keyboard-accessible tab strip across files and Git comparisons', async () => {
  const file = { ...change, path: 'notes.txt' }
  const parent = 'b'.repeat(40)
  const api = openPanel({
    overview: async () => ({ ...snapshot, staged: [file], working: [file] }),
    history: async () => ({
      commits: [
        { id: head, parents: [parent], subject: 'Latest edit' },
        { id: parent, parents: [], subject: 'Earlier edit' }
      ],
      more: false
    }),
    commitFiles: async () => [file]
  })
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  const editor = await screen.findByRole('textbox', { name: 'Edit notes.txt' })
  fireEvent.change(editor, { target: { value: 'draft in the file tab' } })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  expect(screen.getByRole('tab', { name: 'notes.txt', selected: true })).toBeVisible()
  const strip = within(screen.getByRole('tablist'))
  const opened = async (section: string) => {
    const row = await within(await screen.findByRole('region', { name: section })).findByTitle(
      file.path
    )
    fireEvent.click(row)
    await screen.findByText('after')
  }
  await opened('Changes')
  const working = strip.getByRole('tab', {
    name: /notes\.txt.*Working tree changes/i,
    selected: true
  })
  await opened('Changes')
  await opened('Staged changes')
  const staged = strip.getByRole('tab', { name: /notes\.txt.*Staged changes/i, selected: true })
  for (const name of ['Latest edit', 'Earlier edit']) {
    const commit = await screen.findByRole('button', { name: new RegExp(name) })
    fireEvent.click(commit)
    fireEvent.click(await within(commit.parentElement!).findByTitle(file.path))
    await screen.findByText('after')
  }
  const latest = strip.getByRole('tab', { name: /notes\.txt.*Commit aaaaaaaa/i })
  const earlier = strip.getByRole('tab', { name: /notes\.txt.*Commit bbbbbbbb/i, selected: true })
  const regular = strip.getByRole('tab', { name: 'notes.txt' })
  expect(strip.getAllByRole('tab')).toEqual([regular, working, staged, latest, earlier])
  fireEvent.keyDown(earlier, { key: 'Home' })
  expect(regular).toHaveFocus()
  expect(await screen.findByRole('textbox')).toHaveValue('draft in the file tab')
  fireEvent.keyDown(regular, { key: 'ArrowRight' })
  expect(working).toHaveFocus()
  expect(screen.getByRole('tabpanel')).toHaveAccessibleName(working.getAttribute('aria-label')!)
  expect(api.diff).toHaveBeenLastCalledWith({ ...scope, comparison: 'working', change: file })
  fireEvent.keyDown(screen.getByRole('tabpanel'), { key: 's', ctrlKey: true })
  expect(api.save).not.toHaveBeenCalled()
  fireEvent.keyDown(working, { key: 'Delete' })
  expect(staged).toHaveFocus()
  expect(staged).toHaveAttribute('aria-selected', 'true')
  expect(strip.getAllByRole('tab')).toEqual([regular, staged, latest, earlier])
  expect(screen.getByRole('button', { name: 'Source control' })).toHaveAttribute(
    'aria-expanded',
    'true'
  )
  fireEvent.click(regular)
  expect(await screen.findByRole('textbox')).toHaveValue('draft in the file tab')
  fireEvent.keyDown(screen.getByRole('tabpanel'), { key: 's', ctrlKey: true })
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce())
  expect(api.save.mock.lastCall?.[0]).toMatchObject({
    ...scope,
    path: file.path,
    text: 'draft in the file tab'
  })
})

it('keeps a live diff tab in sync when its file is staged or changes status while browsing files', async () => {
  let current: WorkspaceGitOverview = { ...snapshot, working: [change] }
  const api = openPanel({ overview: async () => current })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  fireEvent.click(await screen.findByTitle(change.path))
  await screen.findByText('after')
  fireEvent.click(screen.getByRole('button', { name: 'File list' }))
  const tab = screen.getByRole('tab', { selected: true })
  current = { ...snapshot, staged: [change] }
  fireEvent(window, new Event('focus'))
  expect(await within(screen.getByRole('tabpanel')).findByText('No changes')).toBeVisible()
  const revived = { ...change, status: '?' as const }
  current = { ...snapshot, working: [revived] }
  fireEvent(window, new Event('focus'))
  await waitFor(() =>
    expect(api.diff).toHaveBeenLastCalledWith({ ...scope, comparison: 'working', change: revived })
  )
  expect(await screen.findByText('after')).toBeVisible()
  expect(screen.getAllByRole('tab')).toEqual([tab])
})

it('nests only the changed paths and opens the staged and working versions independently', async () => {
  const git = openPanel({
    overview: async () => ({ ...snapshot, staged: [change], working: [change] })
  })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  for (const [section, comparison] of [
    ['Staged changes', 'staged'],
    ['Changes', 'working']
  ]) {
    const tree = within(await screen.findByRole('region', { name: section }))
    const directory = tree.getByRole('button', { name: 'src / nested' })
    expect(directory).toHaveAttribute('title', 'src/nested')
    fireEvent.click(directory)
    expect(tree.queryByTitle(change.path)).toBeNull()
    fireEvent.click(directory)
    fireEvent.click(tree.getByTitle(change.path))
    expect(git.diff).toHaveBeenCalledWith({ ...scope, comparison, change })
    expect(await screen.findByText('after')).toBeVisible()
  }
})

it('keeps a folded changes directory closed when its sibling drops out of the tree', async () => {
  let working = [change, { ...change, path: 'src/index.ts' }]
  openPanel({ overview: async () => ({ ...snapshot, working }) })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  const tree = within(await screen.findByRole('region', { name: 'Changes' }))
  fireEvent.click(tree.getByRole('button', { name: 'nested', expanded: true }))
  working = [change]
  fireEvent(window, new Event('focus'))
  const folder = await tree.findByRole('button', { name: 'src / nested', expanded: false })
  expect(tree.queryByTitle(change.path)).toBeNull()
  fireEvent.click(folder)
  expect(tree.getByTitle(change.path)).toBeVisible()
})

it('opens commit files as a flat list and current changes as a tree with independent layout controls', async () => {
  const other = { ...change, path: 'tests/file.ts' }
  const api = openPanel({
    overview: async () => ({ ...snapshot, working: [change, other], staged: [other] }),
    commitFiles: vi.fn(async () => [change, other])
  })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  const working = within(await screen.findByRole('region', { name: 'Changes' }))
  const history = within(screen.getByRole('region', { name: 'Commit history' }))
  fireEvent.click(await history.findByRole('button', { name: /First change/ }))
  await history.findByTitle(other.path)
  expect(history.queryByRole('button', { name: 'src' })).toBeNull()
  expect(history.getByTitle(change.path)).toHaveTextContent('src/nested')
  expect(working.getByRole('button', { name: 'src / nested' })).toBeVisible()
  fireEvent.click(history.getByTitle(other.path))
  expect(await screen.findByText('after')).toBeVisible()
  fireEvent.click(history.getByRole('button', { name: 'Show as tree' }))
  expect(history.getByRole('button', { name: 'tests' })).toBeVisible()
  expect(history.getByTitle(other.path)).toHaveAttribute('aria-current', 'true')
  fireEvent.click(working.getByRole('button', { name: 'Show as list' }))
  expect(working.queryByRole('button', { name: 'src / nested' })).toBeNull()
  expect(working.getByTitle(change.path)).toHaveTextContent('src/nested')
  expect(history.getByRole('button', { name: 'src / nested' })).toBeVisible()
  fireEvent.click(working.getByTitle(change.path))
  expect(api.diff).toHaveBeenLastCalledWith({ ...scope, comparison: 'working', change })
  expect(await screen.findByText('after')).toBeVisible()
  expect(api.commitFiles).toHaveBeenCalledTimes(1)
})

it('shows each patch line once in Git order with its original or resulting line number', async () => {
  const text = [
    '@@ -10,4 +20,5 @@',
    ' start',
    '-removedA',
    '-removedB',
    '+addedA',
    '+addedB',
    '+addedC',
    ' end',
    '@@ -50 +70 @@',
    '-oldLast',
    '\\ No newline at end of file',
    '+newLast',
    ''
  ].join('\n')
  openPanel({
    overview: async () => ({ ...snapshot, working: [change] }),
    diff: async () => ({ kind: 'patch', text })
  })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  fireEvent.click(await screen.findByTitle(change.path))
  const diff = screen.getByRole('tabpanel', {
    name: /src\/nested\/file\.ts.*Working tree changes/i
  })
  await within(diff).findByText('newLast')
  expect(within(diff).queryByText(/^@@/)).toBeNull()
  expect(within(diff).queryByText('Working tree changes')).toBeNull()
  const lines = Array.from(diff.querySelectorAll('code'), (code) => [
    code.parentElement!.querySelector('.workspace-git-diff__number')?.textContent,
    code.textContent
  ])
  expect(lines).toEqual([
    ['20', 'start'],
    ['11', 'removedA'],
    ['12', 'removedB'],
    ['21', 'addedA'],
    ['22', 'addedB'],
    ['23', 'addedC'],
    ['24', 'end'],
    ['50', 'oldLast'],
    ['70', 'newLast']
  ])
  expect(within(diff).getByText('No newline at end of file').parentElement).toHaveTextContent(
    'oldLast'
  )
})

it('preserves both parent markers and colors changed lines in a combined conflict patch', async () => {
  const conflict = { ...change, status: 'U' as const }
  const text = [
    'diff --cc src/nested/file.ts',
    '--- a/src/nested/file.ts',
    '+++ b/src/nested/file.ts',
    '@@@ -1,1 -1,1 +1,1 @@@',
    '- const left = 1',
    ' -const right = 2',
    '++const result = 3',
    ''
  ].join('\n')
  openPanel({
    overview: async () => ({ ...snapshot, working: [conflict] }),
    diff: async () => ({ kind: 'patch', text })
  })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  fireEvent.click(await screen.findByTitle(change.path))
  const diff = screen.getByRole('tabpanel', { name: /Working tree changes/i })
  await waitFor(() =>
    expect(diff.querySelector('[data-change="add"] code')).toHaveTextContent('const result = 3')
  )
  expect(diff.querySelector('[data-change="add"] [aria-hidden="true"]')).toHaveTextContent('++')
  expect(
    Array.from(
      diff.querySelectorAll('[data-change="delete"] [aria-hidden="true"]'),
      (marker) => marker.textContent
    )
  ).toEqual(['- ', ' -'])
  expect(diff.textContent).not.toMatch(/diff --cc|--- a\/|\+\+\+ b\/|@@@/)
})

it('explains a missing parent on the expanded commit and retries after history is available', async () => {
  const commitFiles = vi
    .fn<WorkspaceGitApi['commitFiles']>()
    .mockRejectedValueOnce({
      code: 'WORKSPACE_GIT_HISTORY_INCOMPLETE',
      message: 'Missing parent',
      isExpected: true
    })
    .mockResolvedValue([change])
  openPanel({ commitFiles })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  fireEvent.click(await screen.findByRole('button', { name: /First change/ }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(
    'The parent commit is missing locally. Fetch more history and retry.'
  )
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
  expect(await screen.findByTitle(change.path)).toBeVisible()
})

it('loads older nodes against the same tip and discards a late page after the tip changes', async () => {
  const earlier = 'b'.repeat(40)
  const later = 'c'.repeat(40)
  let tip = head
  const oldPage = createDeferred<{
    commits: { id: string; subject: string; parents: string[] }[]
    more: boolean
  }>()
  const history: WorkspaceGitApi['history'] = vi.fn(async (target) => {
    if (target.skip > 0) return oldPage.promise
    return {
      commits: [
        {
          id: target.head,
          parents: [earlier],
          subject: target.head === head ? 'Old tip' : 'New tip'
        }
      ],
      more: true
    }
  })
  openPanel({ overview: async () => ({ ...snapshot, head: tip }), history })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Load older commits' }))
  expect(history).toHaveBeenCalledWith({ ...scope, head, skip: 1 })
  tip = later
  fireEvent(window, new Event('focus'))
  expect(await screen.findByRole('button', { name: /New tip/ })).toBeVisible()
  await act(async () =>
    oldPage.resolve({ commits: [{ id: earlier, parents: [], subject: 'Stale node' }], more: false })
  )
  expect(screen.queryByRole('button', { name: /Stale node/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Load older commits' }))
  expect(await screen.findByRole('button', { name: /Stale node/ })).toBeVisible()
  expect(history).toHaveBeenLastCalledWith({ ...scope, head: later, skip: 1 })
})

it.each([
  ['main', 'origin/main', 0, 0, ['current', 'current', 'current', 'current']],
  ['topic', 'origin/topic', 0, 2, ['current', 'current', 'base', 'base']],
  ['topic', 'origin/topic', 0, 0, ['current', 'current', 'current', 'current']],
  ['topic', 'origin/review', 1, 2, ['current', 'upstream', 'base', 'base']],
  ['main', 'origin/main', 1, 1, ['current', 'upstream', 'upstream', 'upstream']]
] as const)(
  'colors %s tracking %s at offset %i by graph role',
  async (branch, name, tip, base, colors) => {
    const ids = [head, 'b'.repeat(40), 'c'.repeat(40), 'd'.repeat(40)]
    const originMain = ids[base]
    const commits = ids.map((id, index) => ({
      id,
      parents: ids.slice(index + 1, index + 2),
      subject: 'Item ' + index
    }))
    openPanel({
      overview: async () => ({ ...snapshot, branch, originMain, upstream: { name, id: ids[tip] } }),
      history: async ({ skip }) => ({
        commits: skip ? commits.slice(1) : commits.slice(0, 1),
        originMain: skip ? undefined : { id: originMain, shared: [originMain], shallow: false },
        more: !skip
      })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Load older commits' }))
    await screen.findByText('Item 3')
    const rows = screen.getAllByRole('button', { name: /Item / })
    expect(
      rows.map((row) => row.querySelector('.workspace-git__graph')?.getAttribute('data-lane'))
    ).toEqual(colors)
    expect(within(rows[tip]).getByTitle(name)).toHaveAttribute('data-lane', 'upstream')
    expect(rows[tip]).toHaveAccessibleName(expect.stringContaining(name))
    expect(rows[base]).toHaveAccessibleDescription('In origin/main')
    if (tip === 0) expect(within(rows[tip]).queryByText(name)).toBeNull()
    if (name === 'origin/main') {
      expect(screen.getAllByTitle('origin/main')).toHaveLength(1)
    } else if (base === 0) {
      expect(rows[0]).toHaveAccessibleName(expect.stringContaining('origin/main'))
      expect(within(rows[0]).getByTitle('origin/main')).toHaveAttribute('role', 'img')
    } else expect(within(rows[base]).getByText('origin/main')).toBeVisible()
  }
)

it.each(['main', 'topic'])(
  'keeps lanes distinct across files and pages when %s is visited first',
  async (first) => {
    const topic = 'b'.repeat(40)
    const main = 'c'.repeat(40)
    const base = 'd'.repeat(40)
    const upstream = { id: main, parents: [base], subject: 'Upstream work' }
    const local = { id: topic, parents: [base], subject: 'Topic work' }
    const history: WorkspaceGitApi['history'] = vi.fn(async ({ skip }) =>
      skip === 0
        ? {
            commits: [
              { id: head, parents: [topic, main], subject: 'Merge upstream' },
              first === 'main' ? upstream : local
            ],
            originMain: { id: main, shared: [main], shallow: false },
            more: true
          }
        : {
            commits: [
              first === 'main' ? local : upstream,
              { id: base, parents: [], subject: 'Shared ancestor' }
            ],
            more: false
          }
    )
    openPanel({
      overview: async () => ({ ...snapshot, originMain: main, branch: 'topic' }),
      history
    })
    fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
    const merge = await screen.findByRole('button', { name: /Merge upstream/ })
    expect(history).toHaveBeenCalledWith({ ...scope, head, skip: 0, originMain: main })
    expect(merge).toHaveAccessibleDescription('Not in origin/main')
    expect(within(merge).getByText('topic')).toBeVisible()
    async function expandedLanes(row: HTMLElement) {
      fireEvent.click(row)
      await within(row.parentElement!).findByTitle(change.path)
      const lanes = row.parentElement!.querySelectorAll('.workspace-git__continuation path')
      return Array.from(lanes, (line) => line.getAttribute('data-lane'))
    }
    expect(await expandedLanes(merge)).toEqual(['current', 'base'])
    if (first === 'topic') expect(screen.queryByText('origin/main')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Load older commits' }))
    const remote = await screen.findByRole('button', { name: /Upstream work/ })
    const older = await screen.findByRole('button', { name: /Topic work/ })
    expect(remote).toHaveAccessibleDescription('In origin/main')
    expect(within(remote).getByText('origin/main')).toBeVisible()
    expect(older).toHaveAccessibleDescription('Not in origin/main')
    const [beforeJoin, join] = first === 'main' ? [remote, older] : [older, remote]
    expect(await expandedLanes(beforeJoin)).toEqual(['current', 'base'])
    expect(await expandedLanes(join)).toEqual(['base'])
    expect(screen.getByRole('button', { name: /Shared ancestor/ })).toHaveAccessibleDescription(
      'In origin/main'
    )
    expect(screen.getAllByText('origin/main')).toHaveLength(1)
  }
)

it('refreshes the comparison without losing expanded files or applying stale main labels', async () => {
  const base = 'b'.repeat(40)
  const moved = 'c'.repeat(40)
  const pending = createDeferred<WorkspaceGitHistory>()
  const commits = [
    { id: head, parents: [base], subject: 'Current commit' },
    { id: base, parents: [], subject: 'Older commit' }
  ]
  let ref: string | undefined = moved
  const history: WorkspaceGitApi['history'] = vi.fn(async ({ originMain }) => {
    if (originMain === base) return pending.promise
    return {
      commits,
      more: false,
      originMain: originMain
        ? { id: originMain, shared: [originMain === moved ? base : head], shallow: false }
        : undefined
    }
  })
  openPanel({ overview: async () => ({ ...snapshot, originMain: ref }), history })
  fireEvent.click(screen.getByRole('button', { name: 'Source control' }))
  const current = await screen.findByRole('button', { name: /Current commit/ })
  expect(current).toHaveAccessibleDescription('Not in origin/main')
  expect(screen.getByRole('button', { name: /Older commit/ })).toHaveAccessibleDescription(
    'In origin/main'
  )
  expect(screen.queryByText('origin/main')).toBeNull()
  fireEvent.click(current)
  await screen.findByTitle(change.path)

  ref = base
  fireEvent(window, new Event('focus'))
  await waitFor(() =>
    expect(history).toHaveBeenLastCalledWith({ ...scope, head, skip: 0, originMain: base })
  )
  ref = head
  fireEvent(window, new Event('focus'))
  await within(current).findByText('origin/main')
  expect(within(current).getByText('main')).toBeVisible()
  expect(current).toHaveAccessibleDescription('In origin/main')
  await act(async () =>
    pending.resolve({
      commits,
      more: false,
      originMain: { id: base, shared: [base], shallow: false }
    })
  )
  expect(within(current).getByText('origin/main')).toBeVisible()
  expect(screen.getByTitle(change.path)).toBeVisible()

  ref = undefined
  fireEvent(window, new Event('focus'))
  await waitFor(() => expect(screen.queryByText('origin/main')).toBeNull())
  expect(current.querySelector('.workspace-git__graph')).toHaveAttribute('data-lane', 'unknown')
  expect(screen.getByTitle(change.path)).toBeVisible()
})
