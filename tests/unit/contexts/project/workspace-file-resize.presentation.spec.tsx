import { act, fireEvent, render, screen } from '@testing-library/react'
import Markdown from 'react-markdown'
import { WorkspaceFilesControl } from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import type {
  WorkspaceFileChangeListener,
  WorkspaceFilesApi
} from '../../../../src/contexts/project/application/dto/WorkspaceFiles'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'

vi.mock('react-markdown', { spy: true })

function showResizableFiles(overrides: Partial<WorkspaceFilesApi> = {}) {
  const { project } = createWorkbenchSnapshot('/work/demo', 'demo')
  const api: WorkspaceFilesApi = {
    watch: async () => () => undefined,
    save: vi.fn(),
    list: async () => [{ path: 'notes.txt', kind: 'file' }],
    search: vi.fn(),
    read: async () => ({ kind: 'text', revision: 'fixture', text: 'notes' }),
    ...overrides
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
  const viewport = { width: 1440 }
  Object.defineProperty(shell, 'clientWidth', { get: () => viewport.width })
  vi.spyOn(
    shell.querySelector('.project-sidebar-column')!,
    'getBoundingClientRect'
  ).mockImplementation(() => new DOMRect(0, 0, (viewport.width * 280) / 1200, 800))
  return { trigger: screen.getByRole('button', { name: 'Files' }), viewport }
}

it('opens at 40%, remembers the adjusted proportion across window sizes and resets to the default', async () => {
  const { trigger, viewport } = showResizableFiles()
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
  viewport.width = 1800
  fireEvent.click(trigger)
  await screen.findByRole('button', { name: 'notes.txt' })
  expect(width()).toBe(700)
  fireEvent.doubleClick(separator())
  expect(width()).toBe(720)
  fireEvent.click(screen.getByRole('button', { name: 'Close file sidebar' }))
  viewport.width = 3000
  fireEvent.click(trigger)
  await screen.findByRole('button', { name: 'notes.txt' })
  expect(width()).toBe(1200)
})

it('resizes the file tree independently by dragging or using the arrow keys', async () => {
  const { trigger } = showResizableFiles()
  fireEvent.click(trigger)
  const handle = screen.getByRole('separator', { name: 'Resize file tree' })
  const panel = screen.getByRole('separator', { name: 'Resize file sidebar' })
  const tree = document.getElementById(handle.getAttribute('aria-controls')!)!
  const width = () => Number(handle.getAttribute('aria-valuenow'))
  const initial = width()
  expect(tree).toContainElement(screen.getByRole('searchbox'))
  expect(handle).toHaveAttribute('aria-orientation', 'vertical')
  expect(initial).toBe(250)

  handle.setPointerCapture = vi.fn()
  fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 500 })
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 440 })
  expect(width()).toBe(initial + 60)
  expect(tree).toHaveStyle({ width: initial + 60 + 'px' })
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 0 })
  expect(width()).toBe(Number(handle.getAttribute('aria-valuemax')))
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 1000 })
  expect(width()).toBe(Number(handle.getAttribute('aria-valuemin')))
  fireEvent.pointerUp(handle, { pointerId: 1 })
  fireEvent.doubleClick(handle)
  expect(width()).toBe(initial)

  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  const editor = await screen.findByRole('textbox', { name: 'Edit notes.txt' })
  fireEvent.keyDown(handle, { key: 'ArrowLeft' })
  expect(width()).toBe(initial + 16)
  fireEvent.keyDown(handle, { key: 'ArrowRight' })
  expect(width()).toBe(initial)
  expect(panel).toHaveAttribute('aria-valuenow', '576')
  expect(editor).toHaveValue('notes')
})

function dragBy(handle: HTMLElement, deltaX: number) {
  handle.setPointerCapture = vi.fn()
  fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 800 })
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 800 + deltaX })
  fireEvent.pointerUp(handle, { pointerId: 1 })
}

it('returns a compressed tree to its chosen width, then gives all further expansion to the editor', async () => {
  const { trigger } = showResizableFiles()
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  const editor = await screen.findByRole('textbox', { name: 'Edit notes.txt' })
  const panel = screen.getByRole('separator', { name: 'Resize file sidebar' })
  const tree = screen.getByRole('separator', { name: 'Resize file tree' })
  dragBy(tree, -74)
  expect(tree).toHaveAttribute('aria-valuenow', '324')
  // At 540 px, a 324 px tree first reaches its 60% limit.
  for (const [panelWidth, treeWidth] of [
    [544, 324],
    [540, 324],
    [500, 300],
    [480, 288],
    [520, 312],
    [540, 324],
    [640, 324],
    [752, 324],
    [576, 324]
  ]) {
    dragBy(panel, Number(panel.getAttribute('aria-valuenow')) - panelWidth)
    expect(panel).toHaveAttribute('aria-valuenow', String(panelWidth))
    expect(tree).toHaveAttribute('aria-valuenow', String(treeWidth))
  }
  expect(editor).toHaveValue('notes')
})

it('resets the tree to its default pixel width independently of the outer split', async () => {
  const { trigger } = showResizableFiles()
  fireEvent.click(trigger)
  await screen.findByRole('button', { name: 'notes.txt' })
  const panel = screen.getByRole('separator', { name: 'Resize file sidebar' })
  const tree = screen.getByRole('separator', { name: 'Resize file tree' })
  dragBy(panel, -128)
  expect(tree).toHaveAttribute('aria-valuenow', '250')
  fireEvent.keyDown(tree, { key: 'ArrowLeft' })
  fireEvent.doubleClick(panel)
  expect(tree).toHaveAttribute('aria-valuenow', '266')
  fireEvent.doubleClick(tree)
  expect(tree).toHaveAttribute('aria-valuenow', '250')
})

it('restores the chosen file tree width after hiding the list or reopening at another width', async () => {
  const { trigger, viewport } = showResizableFiles()
  const treeHandle = { name: 'Resize file tree' }
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  const handle = screen.getByRole('separator', treeHandle)
  fireEvent.keyDown(handle, { key: 'ArrowLeft' })
  const chosen = Number(handle.getAttribute('aria-valuenow'))
  const toggle = screen.getByRole('button', { name: 'File list' })
  fireEvent.click(toggle)
  expect(screen.queryByRole('separator', treeHandle)).toBeNull()
  fireEvent.click(toggle)
  expect(screen.getByRole('separator', treeHandle)).toHaveAttribute('aria-valuenow', String(chosen))

  fireEvent.click(trigger)
  viewport.width = 960
  fireEvent.click(trigger)
  await screen.findByRole('tab', { name: 'notes.txt', selected: true })
  expect(screen.queryByRole('separator', treeHandle)).toBeNull()
  const preview = screen.getByRole('tabpanel')
  expect(preview).toHaveFocus()
  fireEvent.keyDown(preview, { key: 'Escape' })
  expect(trigger).toHaveFocus()
  viewport.width = 1800
  fireEvent.click(trigger)
  await screen.findByRole('button', { name: 'notes.txt' })
  const restored = Number(screen.getByRole('separator', treeHandle).getAttribute('aria-valuenow'))
  expect(restored).toBe(chosen)
})

it('reuses the parsed Markdown through both resizers and reparses a changed document', async () => {
  let text = '# First version'
  let notify!: WorkspaceFileChangeListener
  const { trigger } = showResizableFiles({
    list: async () => [{ path: 'guide.md', kind: 'file' }],
    read: async () => ({ kind: 'text', revision: text, text }),
    watch: async (_, listener) => {
      notify = listener
      return () => undefined
    }
  })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: 'guide.md' }))
  await screen.findByRole('heading', { name: 'First version' })
  vi.mocked(Markdown).mockClear()
  const tree = screen.getByRole('separator', { name: 'Resize file tree' })
  const panel = screen.getByRole('separator', { name: 'Resize file sidebar' })
  dragBy(tree, -32)
  dragBy(tree, 16)
  dragBy(panel, 192)
  dragBy(panel, -192)
  expect(Markdown).not.toHaveBeenCalled()
  text = '# Second version'
  act(() => notify([{ path: 'guide.md', kind: 'content' }]))
  await screen.findByRole('heading', { name: 'Second version' })
  expect(Markdown).toHaveBeenCalled()
})

it('keeps focus on the file sidebar trigger across both layout breakpoints', async () => {
  const { trigger } = showResizableFiles()
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  await screen.findByRole('textbox', { name: 'Edit notes.txt' })
  const panel = screen.getByRole('separator', { name: 'Resize file sidebar' })
  trigger.focus()
  dragBy(panel, 192)
  expect(screen.queryByRole('separator', { name: 'Resize file tree' })).toBeNull()
  expect(trigger).toHaveFocus()
  dragBy(panel, -192)
  expect(screen.getByRole('separator', { name: 'Resize file tree' })).toBeVisible()
  expect(trigger).toHaveFocus()
})

it.each(['preview', 'open list', 'empty list', 'focused editor'] as const)(
  'preserves keyboard focus and Escape when switching to a single column with %s',
  async (view) => {
    const { trigger } = showResizableFiles()
    fireEvent.click(trigger)
    const file = await screen.findByRole('button', { name: 'notes.txt' })
    if (view !== 'empty list') {
      fireEvent.click(file)
      await screen.findByRole('textbox', { name: 'Edit notes.txt' })
    }
    if (view === 'open list') {
      const toggle = screen.getByRole('button', { name: 'File list' })
      fireEvent.click(toggle)
      fireEvent.click(toggle)
    }
    const focused =
      view === 'focused editor'
        ? screen.getByRole('textbox', { name: 'Edit notes.txt' })
        : screen.getByRole('separator', { name: 'Resize file tree' })
    focused.focus()
    dragBy(screen.getByRole('separator', { name: 'Resize file sidebar' }), 192)
    const target =
      view === 'preview'
        ? screen.getByRole('tabpanel')
        : view === 'focused editor'
          ? focused
          : screen.getByRole('searchbox')
    expect(target).toHaveFocus()
    fireEvent.keyDown(target, { key: 'Escape' })
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(trigger).toHaveFocus()
  }
)
