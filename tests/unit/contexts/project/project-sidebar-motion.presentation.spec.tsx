import { startWithProjectTree } from '../../../fixtures/presentation/projectSidebar'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import { ProjectSidebar } from '../../../../src/contexts/project/presentation/components/ProjectSidebar'
import { motionPreferenceStore } from '../../../../src/presentation/shared/motion/motionPreference'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'

describe('project sidebar hover and disclosure motion', () => {
  beforeEach(startWithProjectTree)

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each(['tree', 'tabs', 'dropdown'])(
    'does not measure drag targets on a normal %s project switch',
    (style) => {
      localStorage.setItem('cleancode.project-sidebar', JSON.stringify({ version: 1, style }))
      const props = createProps()
      const measure = vi.fn()
      const original = HTMLElement.prototype.getBoundingClientRect
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement
      ) {
        if (this.hasAttribute('data-project-card-id')) measure()
        return original.call(this)
      })
      const { rerender } = render(<ProjectSidebar {...props} />)
      rerender(<ProjectSidebar {...props} currentWorkbench={props.workbenches[1]} />)
      expect(measure).not.toHaveBeenCalled()
    }
  )

  it('starts tree workspaces folded even when the selected Agent arrives after the project', () => {
    const props = createProps()
    const { rerender } = render(<ProjectSidebar {...props} />)
    const items = props.workbenches.flatMap(({ project }, index) =>
      project.workspaces.map(({ workspaceId }) => ({
        key: project.id + workspaceId,
        name: project.name + '-' + workspaceId,
        projectId: project.id,
        workspaceId,
        providerName: 'Test',
        current: index === 0 && workspaceId === 'main',
        icon: null,
        order: 1,
        open: vi.fn()
      }))
    )
    const sessions = { items, loading: false, failed: false, retry: vi.fn() }
    rerender(<ProjectSidebar {...props} sessions={sessions} />)
    const folded = () => screen.getAllByRole('button', { name: /展开会话/, expanded: false })
    expect(folded()).toHaveLength(4)
    expect(screen.getAllByRole('button', { name: /收起项目/ })).toHaveLength(2)
    expect(document.querySelector('.workspace-row--active')).toBeInTheDocument()
    fireEvent.click(folded()[0]!)
    expect(folded()).toHaveLength(3)
    expect(screen.getByRole('button', { name: items[0]!.name })).toHaveAttribute(
      'aria-current',
      'true'
    )
    for (const name of ['标签', '树状']) {
      fireEvent.click(screen.getByRole('button', { name: '项目样式' }))
      fireEvent.click(screen.getByRole('menuitemradio', { name }))
      if (name === '标签')
        expect(screen.getAllByRole('button', { name: /收起会话/ })).toHaveLength(2)
    }
    expect(folded()).toHaveLength(4)
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    'only introduces a changed, visible project style (reduced motion: %s)',
    (reduced) => {
      vi.spyOn(motionPreferenceStore, 'getSnapshot').mockReturnValue(reduced)
      const props = createProps()
      const { rerender } = render(<ProjectSidebar {...props} />)
      const panel = document.getElementById('sidebar-projects')!
      Object.defineProperty(panel, 'animate', { value: vi.fn() })
      const choose = (name: string) => {
        fireEvent.click(screen.getByRole('button', { name: '项目样式' }))
        fireEvent.click(screen.getByRole('menuitemradio', { name }))
      }
      expect(panel).not.toHaveAttribute('data-style-enter')
      choose('树状')
      expect(panel).not.toHaveAttribute('data-style-enter')
      choose('下拉框')
      expect(panel).toHaveAttribute('data-style', 'dropdown')
      expect(panel.hasAttribute('data-style-enter')).toBe(!reduced)
      // A new project before the first frame cancels the old style change.
      rerender(<ProjectSidebar {...props} currentWorkbench={props.workbenches[1]} />)
      expect(panel).not.toHaveAttribute('data-style-enter')
      fireEvent.click(screen.getByRole('radio', { name: '会话' }))
      choose('标签')
      expect(panel).toHaveAttribute('data-style', 'tabs')
      expect(panel).not.toHaveAttribute('data-style-enter')
      expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    }
  )

  it('hands one hover surface between project and workspace rows without changing selection', () => {
    const props = createProps()
    render(<ProjectSidebar {...props} />)
    const list = document.querySelector<HTMLElement>('.project-list')!
    const rows = Array.from(
      list.querySelectorAll<HTMLElement>('.project-card__header, .workspace-row')
    )
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 250, 400))
    rows.forEach((row, index) => {
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(rect(10, index * 34, 220, 32))
    })

    fireEvent.pointerMove(rows[0])
    const highlight = list.querySelector<HTMLElement>('.project-list__hover')!
    expect(highlight).not.toBeNull()
    expect(highlight).toHaveAttribute('aria-hidden', 'true')
    expect(highlight.style.getPropertyValue('--cc-selection-motion-y')).toBe('0px')

    for (const row of rows.slice(1)) {
      fireEvent.pointerMove(row)
      act(() => vi.advanceTimersByTime(1000))
      expect(list.querySelector('.project-list__hover')).toBe(highlight)
      expect(highlight.style.getPropertyValue('--cc-selection-motion-y')).toBe(
        `${row.getBoundingClientRect().y}px`
      )
    }
    expect(list).toHaveAttribute('data-sidebar-hover-visible', 'true')
    fireEvent.pointerLeave(list)
    expect(list).not.toHaveAttribute('data-sidebar-hover-visible')
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
  })

  it.each([
    '.project-card__header',
    '.project-card__select',
    '.project-card__branch',
    '.project-card__actions'
  ])('highlights the complete project header when hovering %s', (selector) => {
    const props = createProps()
    render(<ProjectSidebar {...props} />)
    const list = document.querySelector<HTMLElement>('.project-list')!
    const header = list.querySelector<HTMLElement>('.project-card__header')!
    const title = header.querySelector<HTMLElement>('.project-card__fold')!
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 250, 400))
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(rect(4, 20, 242, 34))
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue(rect(4, 21, 186, 32))

    fireEvent.pointerMove(list.querySelector(selector)!)

    const highlight = list.querySelector<HTMLElement>('.project-list__hover')!
    expect(list).toHaveAttribute('data-sidebar-hover-visible', 'true')
    expect(highlight.style.getPropertyValue('--cc-selection-motion-x')).toBe('4px')
    expect(highlight.style.getPropertyValue('--cc-selection-motion-y')).toBe('20px')
    expect(highlight.style.getPropertyValue('--cc-selection-motion-width')).toBe('242px')
    expect(highlight.style.getPropertyValue('--cc-selection-motion-height')).toBe('34px')
    expect(title).toHaveAttribute('aria-expanded', 'true')
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    expect(props.onRemoveProject).not.toHaveBeenCalled()
  })

  it('keeps disclosure mounted and non-interactive while reversing from its live presentation', () => {
    const props = createProps()
    render(<ProjectSidebar {...props} />)
    const title = screen.getByRole('button', { name: '收起项目 motion-alpha' })
    const card = title.closest<HTMLElement>('.project-card')!
    const disclosure = card.querySelector<HTMLElement>('.project-card__disclosure')!
    const workspaceList = disclosure.querySelector('.workspace-list')!
    expect(card).toHaveAttribute('data-project-disclosure-state', 'open')
    expect(progress(card)).toBe(1)

    fireEvent.click(title)
    expect(title).toHaveAttribute('aria-expanded', 'false')
    expect(disclosure).toHaveAttribute('inert')
    expect(disclosure).toHaveAttribute('aria-hidden', 'true')
    act(() => vi.advanceTimersByTime(80))
    const intermediate = progress(card)
    expect(intermediate).toBeGreaterThan(0)
    expect(intermediate).toBeLessThan(1)

    fireEvent.click(title)
    expect(progress(card)).toBe(intermediate)
    expect(disclosure).not.toHaveAttribute('inert')
    expect(disclosure.querySelector('.workspace-list')).toBe(workspaceList)
    act(() => vi.advanceTimersByTime(1000))
    expect(progress(card)).toBe(1)
    expect(card).toHaveAttribute('data-project-disclosure-state', 'open')
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
  })

  it.each([248, 280, 360].flatMap((width) => [false, true].map((reverse) => ({ width, reverse }))))(
    'keeps the common right edge while the indentation changes ($width, reverse: $reverse)',
    ({ width, reverse }) => {
      render(<ProjectSidebar {...createProps()} />)
      const list = document.querySelector<HTMLElement>('.project-list')!
      const header = list.querySelector<HTMLElement>('.project-card__header')!
      const workspace = list.querySelector<HTMLElement>('.workspace-row')!
      const highlight = list.querySelector<HTMLElement>('.project-list__hover')!
      vi.spyOn(list, 'clientWidth', 'get').mockReturnValue(width)
      vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 0, width, 400))
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(rect(4, 0, width - 8, 34))
      vi.spyOn(workspace, 'getBoundingClientRect').mockReturnValue(rect(23, 36, width - 27, 32))
      const [from, to] = reverse ? [workspace, header] : [header, workspace]
      const left = () =>
        Number.parseFloat(highlight.style.getPropertyValue('--cc-selection-motion-x'))
      const rightInset = () =>
        Number.parseFloat(highlight.style.getPropertyValue('--cc-sidebar-hover-right'))

      fireEvent.pointerMove(from)
      const initialLeft = left()
      fireEvent.pointerMove(to)
      expect(left()).toBe(initialLeft)
      for (let frame = 0; frame < 8; frame += 1) {
        act(() => vi.advanceTimersByTime(16))
        expect(rightInset()).toBe(4)
        expect(left()).toBeGreaterThanOrEqual(4)
        expect(left()).toBeLessThanOrEqual(23)
      }
      const beforeReverse = left()
      expect(beforeReverse).not.toBe(initialLeft)
      fireEvent.pointerMove(from)
      expect(left()).toBeCloseTo(beforeReverse, 3)
      expect(rightInset()).toBe(4)
      act(() => vi.advanceTimersByTime(1000))
      expect(left()).toBe(initialLeft)
    }
  )

  it('glides across a row gap and accepts a reversal without jumping to an endpoint', () => {
    render(<ProjectSidebar {...createProps()} />)
    const list = document.querySelector<HTMLElement>('.project-list')!
    const title = list.querySelector<HTMLElement>('.project-card__select')!
    const header = list.querySelector<HTMLElement>('.project-card__header')!
    const workspace = list.querySelector<HTMLElement>('.workspace-row')!
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 250, 400))
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(rect(10, 0, 220, 34))
    vi.spyOn(workspace, 'getBoundingClientRect').mockReturnValue(rect(28, 36, 200, 32))
    fireEvent.pointerMove(title)
    fireEvent(list, new MouseEvent('pointermove', { bubbles: true, clientY: 35 }))
    expect(list).toHaveAttribute('data-sidebar-hover-visible', 'true')
    fireEvent.pointerMove(workspace)
    act(() => vi.advanceTimersByTime(48))
    const highlight = list.querySelector<HTMLElement>('.project-list__hover')!
    const y = () => Number.parseFloat(highlight.style.getPropertyValue('--cc-selection-motion-y'))
    const before = y()
    expect(before).toBeGreaterThan(0)
    expect(before).toBeLessThan(36)
    fireEvent.pointerMove(title)
    expect(y()).toBe(before)
    act(() => vi.advanceTimersByTime(1000))
    expect(y()).toBe(0)
  })

  it('releases active hover and disclosure frames when the sidebar unmounts', () => {
    const { unmount } = render(<ProjectSidebar {...createProps()} />)
    fireEvent.click(screen.getByRole('button', { name: '收起项目 motion-alpha' }))
    act(() => vi.advanceTimersByTime(48))
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('removes hidden hover geometry from layout after collapse and restores it on re-entry', () => {
    const styles = document.createElement('style')
    styles.textContent = [
      'src/presentation/shared/styles/selection-motion.css',
      'src/contexts/project/presentation/styles/project-sidebar.css'
    ]
      .map((path) => readFileSync(resolve(process.cwd(), path), 'utf8'))
      .join('\n')
    document.head.append(styles)
    try {
      render(<ProjectSidebar {...createProps()} />)
      const list = document.querySelector<HTMLElement>('.project-list')!
      const header = list.querySelector<HTMLElement>('.project-card__header')!
      const workspace = list.querySelector<HTMLElement>('.workspace-row')!
      const highlight = list.querySelector<HTMLElement>('.project-list__hover')!
      vi.spyOn(list, 'clientWidth', 'get').mockReturnValue(250)
      vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 250, 400))
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(rect(4, 0, 242, 34))
      vi.spyOn(workspace, 'getBoundingClientRect').mockReturnValue(rect(23, 600, 223, 32))

      expect(getComputedStyle(highlight).display).toBe('none')
      fireEvent.pointerMove(workspace)
      expect(getComputedStyle(highlight).display).toBe('block')
      fireEvent.pointerLeave(list)
      fireEvent.click(screen.getByRole('button', { name: '收起项目 motion-alpha' }))
      act(() => vi.advanceTimersByTime(1000))
      expect(getComputedStyle(highlight).display).toBe('none')

      fireEvent.pointerMove(header)
      expect(getComputedStyle(highlight).display).toBe('block')
      expect(highlight.style.getPropertyValue('--cc-selection-motion-y')).toBe('0px')
      expect(list).toHaveAttribute('data-sidebar-hover-visible', 'true')
    } finally {
      styles.remove()
    }
  })

  it('animates with the system preference enabled and cancels frames on unmount', () => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    vi.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches: true })
    const { unmount } = render(<ProjectSidebar {...createProps()} />)
    const title = screen.getByRole('button', { name: '收起项目 motion-alpha' })
    const card = title.closest<HTMLElement>('.project-card')!
    fireEvent.click(title)
    act(() => vi.advanceTimersByTime(64))
    expect(progress(card)).toBeGreaterThan(0)
    expect(progress(card)).toBeLessThan(1)
    act(() => vi.advanceTimersByTime(2000))
    expect(progress(card)).toBe(0)
    expect(card).toHaveAttribute('data-project-disclosure-state', 'closed')
    fireEvent.click(title)
    act(() => vi.advanceTimersByTime(64))
    expect(progress(card)).toBeGreaterThan(0)
    expect(progress(card)).toBeLessThan(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  describe('stationary pointer while scrolling', () => {
    let previousHitTest: PropertyDescriptor | undefined
    let hitTest = vi.fn<(x: number, y: number) => Element | null>()

    beforeEach(() => {
      previousHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
      hitTest = vi.fn<(x: number, y: number) => Element | null>().mockReturnValue(null)
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: hitTest
      })
    })

    afterEach(() => {
      if (previousHitTest) Object.defineProperty(document, 'elementFromPoint', previousHitTest)
      else Reflect.deleteProperty(document, 'elementFromPoint')
    })

    it('moves the highlight to the row now under the stationary pointer', () => {
      const props = createProps()
      render(<ProjectSidebar {...props} />)
      const list = document.querySelector<HTMLElement>('.project-list')!
      const [from, to] = list.querySelectorAll<HTMLElement>('.workspace-row')
      const highlight = list.querySelector<HTMLElement>('.project-list__hover')!
      vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 250, 200))
      const fromBounds = vi
        .spyOn(from, 'getBoundingClientRect')
        .mockReturnValue(rect(23, 34, 223, 32))
      vi.spyOn(to, 'getBoundingClientRect').mockReturnValue(rect(23, 34, 223, 32))
      fireEvent(from, new MouseEvent('pointermove', { bubbles: true, clientX: 80, clientY: 50 }))

      fromBounds.mockReturnValue(rect(23, 0, 223, 32))
      list.scrollTop = 34
      hitTest.mockReturnValue(to.querySelector('button'))
      fireEvent.scroll(list)

      expect(hitTest).toHaveBeenCalledWith(80, 50)
      expect(list).toHaveAttribute('data-sidebar-hover-visible', 'true')
      expect(highlight.style.getPropertyValue('--cc-selection-motion-y')).toBe('68px')
      expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    })

    it('hides over empty space and resumes when scrolling a row back under the pointer', () => {
      render(<ProjectSidebar {...createProps()} />)
      const list = document.querySelector<HTMLElement>('.project-list')!
      const row = list.querySelector<HTMLElement>('.workspace-row')!
      vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 250, 200))
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(rect(23, 34, 223, 32))
      fireEvent(row, new MouseEvent('pointermove', { bubbles: true, clientX: 80, clientY: 50 }))

      hitTest.mockReturnValue(list)
      fireEvent.scroll(list)
      expect(list).not.toHaveAttribute('data-sidebar-hover-visible')

      hitTest.mockReturnValue(row)
      fireEvent.scroll(list)
      expect(list).toHaveAttribute('data-sidebar-hover-visible', 'true')
    })

    it('does not reactivate a stale pointer after leaving the sidebar', () => {
      render(<ProjectSidebar {...createProps()} />)
      const list = document.querySelector<HTMLElement>('.project-list')!
      const row = list.querySelector<HTMLElement>('.workspace-row')!
      vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 250, 200))
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(rect(23, 34, 223, 32))
      fireEvent(row, new MouseEvent('pointermove', { bubbles: true, clientX: 80, clientY: 50 }))
      fireEvent.pointerLeave(list)
      hitTest.mockReturnValue(row)
      fireEvent.scroll(list)
      expect(list).not.toHaveAttribute('data-sidebar-hover-visible')
      expect(hitTest).not.toHaveBeenCalled()
    })
  })
})

function progress(card: HTMLElement): number {
  return Number.parseFloat(card.style.getPropertyValue('--project-disclosure-progress'))
}

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON() {} }
}

function createProps() {
  const workbenches = ['alpha', 'beta'].map((name) =>
    createWorkbenchSnapshot(`/tmp/motion-${name}`, `motion-${name}`, {
      gitBranch: 'main',
      workspaces: [
        {
          workspaceId: 'main',
          workspaceKind: 'default',
          displayName: 'main',
          directory: `/tmp/motion-${name}`,
          gitBranch: 'main',
          isCurrent: true
        },
        {
          workspaceId: 'feature',
          workspaceKind: 'linked-worktree',
          displayName: 'feature',
          directory: `/tmp/motion-${name}-feature`,
          gitBranch: 'feature',
          isCurrent: false
        }
      ]
    })
  )
  return {
    workbenches,
    currentWorkbench: workbenches[0],
    isDesktopRuntime: true,
    onAddProject: vi.fn(),
    onArchiveBranchWorkspace: vi.fn(),
    onCheckoutMainBranch: vi.fn(),
    onCreateBranchWorkspace: vi.fn(),
    onRemoveProject: vi.fn(),
    onReorderProject: vi.fn(),
    onSelectWorkspace: vi.fn()
  }
}
