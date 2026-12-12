import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createDeferred } from '../../../fixtures/deferred'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'
import { WorkspaceGitHistory } from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceGitHistory'
import type {
  WorkspaceGitApi,
  WorkspaceGitChange
} from '../../../../src/contexts/project/application/dto/WorkspaceGit'

const head = 'a'.repeat(40)
const parent = 'b'.repeat(40)
const file = { path: 'src/example.ts', status: 'M' as const }

function setup() {
  const request = createDeferred<readonly WorkspaceGitChange[]>()
  const api: WorkspaceGitApi = {
    history: async () => ({
      commits: [
        { id: head, parents: [parent], subject: 'Recent' },
        { id: parent, parents: [], subject: 'Earlier' }
      ],
      more: false
    }),
    commitFiles: vi.fn(() => request.promise),
    overview: vi.fn(),
    diff: vi.fn()
  }
  const view = render(
    <I18nProvider initialLocale="en">
      <WorkspaceGitHistory
        api={api}
        scope={{ projectDirectory: '/project', workspaceId: 'one', gitBranch: 'main' }}
        head={head}
        branch="main"
        layout="list"
        selected={null}
        onSelect={vi.fn()}
      />
    </I18nProvider>
  )
  return { unmount: view.unmount, api, request }
}

async function expand(name = /Recent/) {
  const row = await screen.findByRole('button', { name })
  fireEvent.click(row)
  const files = document.getElementById(row.getAttribute('aria-controls')!)!
  return { row, files, size: () => parseFloat(files.style.height) }
}

describe('commit file disclosure', () => {
  let height: number
  const observers = new Set<() => void>()
  function resize(nextHeight: number) {
    height = nextHeight
    observers.forEach((measure) => measure())
  }
  beforeEach(() => {
    height = 32
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: () => void) {}
        observe() {
          observers.add(this.callback)
        }
        disconnect() {
          observers.delete(this.callback)
        }
      }
    )
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    expect(observers.size).toBe(0)
  })

  function advance(ms: number) {
    act(() => vi.advanceTimersByTime(ms))
  }

  it('keeps the displayed height as the loading row turns into a longer list', async () => {
    const { request } = setup()
    const { files, size } = await expand()
    advance(64)
    expect(size()).toBeGreaterThan(0)
    expect(size()).toBeLessThan(32)
    const before = size()
    await act(async () => request.resolve([file, { ...file, path: 'other.ts' }]))
    resize(56)
    expect(size()).toBe(before)
    advance(48)
    expect(size()).toBeGreaterThan(before)
    expect(size()).toBeLessThan(56)
    act(() => vi.runAllTimers())
    expect(size()).toBe(56)
    expect(within(files).getByTitle(file.path)).toBeVisible()
  })

  it('disables closing files immediately, reverses in place and releases them at rest', async () => {
    const { request, api } = setup()
    const { row, files, size } = await expand()
    await act(async () => request.resolve([file]))
    act(() => vi.runAllTimers())
    const item = screen.getByTitle(file.path)
    row.focus()
    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(files).toHaveAttribute('inert')
    expect(files).toHaveAttribute('aria-hidden', 'true')
    expect(files).toContainElement(item)
    advance(64)
    const closing = size()
    expect(closing).toBeGreaterThan(0)
    expect(closing).toBeLessThan(height)
    fireEvent.click(row)
    expect(files).not.toHaveAttribute('inert')
    expect(size()).toBe(closing)
    advance(32)
    expect(size()).toBeGreaterThan(closing)
    expect(screen.getByTitle(file.path)).toBe(item)
    expect(api.commitFiles).toHaveBeenCalledTimes(1)
    fireEvent.click(row)
    act(() => vi.runAllTimers())
    expect(files).not.toBeInTheDocument()
    expect(row).toHaveFocus()
  })

  it('does not expand a closing row when its files arrive late', async () => {
    const { request, unmount } = setup()
    const { row, files, size } = await expand()
    act(() => vi.runAllTimers())
    fireEvent.click(row)
    advance(32)
    expect(files).toBeInTheDocument()
    const before = size()
    await act(async () => request.resolve([file]))
    resize(240)
    advance(48)
    expect(size()).toBeLessThan(before)
    act(() => vi.runAllTimers())
    expect(files).not.toBeInTheDocument()
    fireEvent.click(row)
    advance(16)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('allows adjacent commits to move in opposite directions independently', async () => {
    const { request } = setup()
    const first = await expand()
    advance(80)
    fireEvent.click(first.row)
    const second = await expand(/Earlier/)
    await act(async () => request.resolve([file]))
    const before = first.size()
    advance(32)
    expect(first.size()).toBeLessThan(before)
    expect(second.size()).toBeGreaterThan(0)
    act(() => vi.runAllTimers())
    expect(first.files).not.toBeInTheDocument()
    expect(within(second.files).getByTitle(file.path)).toBeVisible()
  })
})
