import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { onTestFinished } from 'vitest'

import type { BlockGraphSnapshot } from '../../../../src/contexts/block-graph/application/dto/BlockGraphSnapshot'
import { QuickExecutionBar } from '../../../../src/contexts/block-graph/presentation/components/QuickExecutionBar'

describe('quick execution bar', () => {
  it.each([false, true])(
    'keeps hidden black-hole media unmounted after workspace restoration (external drop: %s)',
    (isExternalDropTarget) => {
      const props = {
        graph: createGraph(),
        isExternalDropTarget,
        onAdd: vi.fn(),
        onClear: vi.fn(),
        onFocus: vi.fn(),
        onExecute: vi.fn(),
        onReorder: vi.fn()
      }
      const { rerender } = render(<QuickExecutionBar {...props} />)

      expectBlackHoleMediaAbsent()

      rerender(<QuickExecutionBar {...props} open={false} />)
      rerender(<QuickExecutionBar {...props} open />)

      expectBlackHoleMediaAbsent()
    }
  )

  it('keeps the bottom surface inert through exit and reuses it when the handoff reverses', () => {
    const props = {
      graph: createGraph(),
      onAdd: vi.fn(),
      onClear: vi.fn(),
      onFocus: vi.fn(),
      onExecute: vi.fn(),
      onReorder: vi.fn()
    }
    const { rerender } = render(<QuickExecutionBar {...props} open />)
    const bar = document.querySelector<HTMLElement>('[data-quick-execution-bar]')!

    expect(bar).toHaveAttribute('data-surface-spring-preset', 'bottom-control')
    expect(bar).not.toHaveAttribute('aria-hidden')

    rerender(<QuickExecutionBar {...props} open={false} />)

    expect(document.querySelector('[data-quick-execution-bar]')).toBe(bar)
    expect(bar).toHaveAttribute('data-surface-motion-state', 'closing')
    expect(bar).toHaveAttribute('aria-hidden', 'true')
    expect(bar).toHaveAttribute('inert')

    rerender(<QuickExecutionBar {...props} open />)

    expect(document.querySelector('[data-quick-execution-bar]')).toBe(bar)
    expect(bar).toHaveAttribute('data-surface-motion-state', 'opening')
    expect(bar).not.toHaveAttribute('aria-hidden')
    expect(bar).not.toHaveAttribute('inert')
  })

  it('dismisses the add popover when arrangement controls take over', () => {
    const props = {
      graph: createGraph(),
      onAdd: vi.fn(),
      onClear: vi.fn(),
      onFocus: vi.fn(),
      onExecute: vi.fn(),
      onReorder: vi.fn()
    }
    const { rerender } = render(<QuickExecutionBar {...props} open />)

    fireEvent.click(screen.getByRole('button', { name: '添加画布对象' }))
    expect(screen.getByRole('dialog', { name: '选择要绑定的画布对象' })).toBeInTheDocument()

    rerender(<QuickExecutionBar {...props} open={false} />)
    rerender(<QuickExecutionBar {...props} open />)

    expect(screen.queryByRole('dialog', { name: '选择要绑定的画布对象' })).not.toBeInTheDocument()
  })

  it('adds a canvas object without asking the user to choose a slot', () => {
    const onAdd = vi.fn()
    render(
      <QuickExecutionBar
        graph={createGraph()}
        onAdd={onAdd}
        onClear={vi.fn()}
        onExecute={vi.fn()}
        onFocus={vi.fn()}
        onReorder={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '添加画布对象' }))
    expect(screen.getByRole('dialog', { name: '选择要绑定的画布对象' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /API → Web/ }))

    expect(onAdd).toHaveBeenCalledWith({
      type: 'workflow',
      terminalBlockIds: ['api', 'web']
    })
  })

  it('focuses a filled slot on click and keeps an invalid binding visible', () => {
    const onFocus = vi.fn()
    render(
      <QuickExecutionBar
        graph={createGraph()}
        onAdd={vi.fn()}
        onClear={vi.fn()}
        onExecute={vi.fn()}
        onFocus={onFocus}
        onReorder={vi.fn()}
      />
    )

    fireEvent.click(
      screen.getByRole('button', {
        name: '快捷位 2：Worker，单击定位，双击或快捷键运行'
      })
    )
    expect(onFocus).toHaveBeenCalledWith({
      type: 'terminal',
      terminalBlockId: 'worker'
    })

    expect(screen.getByText('removed-terminal')).toBeInTheDocument()
    expect(screen.getByText('不可用')).toBeInTheDocument()
  })

  it('uses shared tooltips to explain bound and empty slots including single-click location and double-click execution', async () => {
    render(
      <QuickExecutionBar
        graph={createGraph()}
        onAdd={vi.fn()}
        onClear={vi.fn()}
        onExecute={vi.fn()}
        onFocus={vi.fn()}
        onReorder={vi.fn()}
        shortcutPlatform="other"
        shortcutTooltips={{ quickExecution2: '执行快捷位 2 (Ctrl+2)' }}
      />
    )

    const boundSlot = document.querySelector<HTMLElement>('[data-quick-execution-slot="2"]')!
    expect(boundSlot.querySelector('[title]')).toBeNull()
    fireEvent.pointerMove(boundSlot, { pointerType: 'mouse' })
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      '已绑定终端「Worker」。执行快捷位 2 (Ctrl+2)；单击定位视图，双击直接运行。'
    )

    fireEvent.pointerLeave(boundSlot)
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '添加画布对象' }))
    fireEvent.click(screen.getByRole('button', { name: '整理快捷位' }))
    const emptySlot = document.querySelector<HTMLElement>('[data-quick-execution-slot="1"]')!
    fireEvent.pointerMove(emptySlot, { pointerType: 'mouse' })
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      '快捷位 1 为空，可绑定当前画布中的对象。'
    )
  })

  it('falls back to a platform-appropriate shortcut when no configured label is provided', async () => {
    render(
      <QuickExecutionBar
        graph={createGraph()}
        onAdd={vi.fn()}
        onClear={vi.fn()}
        onExecute={vi.fn()}
        onFocus={vi.fn()}
        onReorder={vi.fn()}
        shortcutPlatform="other"
      />
    )

    const boundSlot = document.querySelector<HTMLElement>('[data-quick-execution-slot="2"]')!
    fireEvent.pointerMove(boundSlot, { pointerType: 'mouse' })

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      '已绑定终端「Worker」。按 Ctrl+2 执行此快捷位；单击定位视图，双击直接运行。'
    )
  })

  it('dismisses the slot tooltip when a drag begins', async () => {
    render(
      <QuickExecutionBar
        graph={createGraph()}
        onAdd={vi.fn()}
        onClear={vi.fn()}
        onExecute={vi.fn()}
        onFocus={vi.fn()}
        onReorder={vi.fn()}
      />
    )

    const source = document.querySelector<HTMLElement>('[data-quick-execution-slot="2"]')!
    fireEvent.pointerMove(source, { pointerType: 'mouse' })
    expect(await screen.findByRole('tooltip')).toBeInTheDocument()

    await startReorder(source)

    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())

    fireEvent.pointerCancel(window, { pointerId: 1 })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it.each(
    [
      { type: 'terminal' as const, terminalBlockId: 'worker' },
      { type: 'workflow' as const, terminalBlockIds: ['api', 'web'] },
      { type: 'combination' as const, terminalGroupId: 'development' }
    ].flatMap((target) =>
      (['outside', 'expanded', 'collapsed'] as const).map((group) => ({ target, group }))
    )
  )(
    'reorders a $target.type shortcut without moving or focusing its $group target',
    async ({ target, group }) => {
      const onReorder = vi.fn()
      const onFocus = vi.fn()
      const baseGraph = createGraph()
      const graph = {
        ...baseGraph,
        terminalGroups: baseGraph.terminalGroups!.map((entry) => ({
          ...entry,
          isCollapsed: group === 'collapsed',
          memberBlockIds: group === 'outside' ? [] : entry.memberBlockIds
        }))
      }
      const originalGraph = structuredClone(graph)
      render(
        <QuickExecutionBar
          graph={{
            ...graph,
            quickExecutionSlots: graph.quickExecutionSlots!.map((slot) =>
              slot.number === 2 ? { ...slot, target } : slot
            )
          }}
          onAdd={vi.fn()}
          onClear={vi.fn()}
          onExecute={vi.fn()}
          onFocus={onFocus}
          onReorder={onReorder}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: '添加画布对象' }))
      fireEvent.click(screen.getByRole('button', { name: '整理快捷位' }))
      const source = screen
        .getByRole('dialog', { name: '整理快捷位' })
        .querySelector<HTMLElement>('[data-quick-execution-slot="2"]')!
      await startReorder(source)
      const destination = document.querySelector<HTMLElement>('[data-quick-execution-slot="1"]')!
      vi.spyOn(destination, 'getBoundingClientRect').mockReturnValue(
        createDomRect({ left: 100, top: 100, width: 38, height: 24 })
      )
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 110, clientY: 110 })
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 110, clientY: 110 })

      expect(onReorder).toHaveBeenCalledWith(2, 1)
      expect(onFocus).not.toHaveBeenCalled()
      expect(graph).toEqual(originalGraph)
      expectBlackHoleMediaAbsent()
    }
  )

  it('keeps the popover DOM inert while closing and reuses it when opening reverses', () => {
    render(
      <QuickExecutionBar
        graph={createGraph()}
        onAdd={vi.fn()}
        onClear={vi.fn()}
        onExecute={vi.fn()}
        onFocus={vi.fn()}
        onReorder={vi.fn()}
      />
    )

    const trigger = screen.getByRole('button', { name: '添加画布对象' })
    fireEvent.click(trigger)
    const popover = screen.getByRole('dialog', { name: '选择要绑定的画布对象' })

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(screen.queryByRole('dialog', { name: '选择要绑定的画布对象' })).not.toBeInTheDocument()
    expect(popover).toHaveAttribute('data-surface-motion-state', 'closing')
    expect(popover).toHaveAttribute('inert')

    fireEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: '选择要绑定的画布对象' })).toBe(popover)
  })

  it('clears a filled slot while its intact proxy springs into the black hole', async () => {
    const finishAnimation = mockAnimationFrames()
    const onClear = vi.fn()
    render(
      <QuickExecutionBar
        graph={createGraph()}
        onAdd={vi.fn()}
        onClear={onClear}
        onExecute={vi.fn()}
        onFocus={vi.fn()}
        onReorder={vi.fn()}
      />
    )

    expect(screen.queryByRole('region', { name: '拖到此处清空快捷位 2' })).not.toBeInTheDocument()

    const source = document.querySelector<HTMLElement>('[data-quick-execution-slot="2"]')!
    const bar = document.querySelector<HTMLElement>('[data-quick-execution-bar]')!
    const hiddenBlackHole = document.querySelector<HTMLElement>('[data-quick-execution-trash]')!
    vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ height: 36, left: 100, top: 180, width: 440 })
    )
    vi.spyOn(source, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ height: 36, left: 190, top: 180, width: 85 })
    )
    vi.spyOn(hiddenBlackHole, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ height: 58, left: 568, top: 80, width: 112 })
    )
    await startReorder(source, { clientX: 230, clientY: 198 })
    const blackHole = screen.getByRole('region', { name: '拖到此处清空快捷位 2' })
    const dragProxy = document.querySelector<HTMLElement>('[data-quick-execution-drag-proxy]')!
    expect(source).toHaveClass('quick-execution__slot--dragging')
    expect(dragProxy).toBeInTheDocument()
    expect(dragProxy).toHaveStyle({
      height: '24px',
      transform: 'translate3d(90px, 0px, 0)',
      width: '38px'
    })
    expect(dragProxy).toHaveTextContent('Worker')
    expect(dragProxy.querySelector('kbd')).toBeNull()
    expect(dragProxy).not.toHaveClass('quick-execution__drag-proxy--near-black-hole')
    expect(blackHole).toHaveAttribute('data-quick-execution-clear-target', 'black-hole')
    expect(blackHole.querySelector('[data-quick-execution-black-hole]')).toBeInTheDocument()
    const blackHoleMotion = blackHole.querySelector('[data-quick-execution-black-hole-motion]')
    expect(blackHoleMotion).toBeInstanceOf(HTMLVideoElement)
    expect(blackHoleMotion).toHaveProperty('autoplay', true)
    expect(blackHoleMotion).toHaveProperty('loop', true)
    expect(blackHoleMotion).toHaveProperty('muted', true)
    expect(blackHole.querySelector('[data-icon-role="delete"]')).not.toBeInTheDocument()

    fireEvent.pointerMove(window, { pointerId: 1, clientX: 532, clientY: 109 })
    expect(dragProxy).toHaveStyle({ transform: 'translate3d(392px, -89px, 0)' })
    expect(dragProxy).toHaveClass('quick-execution__drag-proxy--near-black-hole')

    fireEvent.pointerMove(window, { pointerId: 1, clientX: 340, clientY: 198 })
    expect(dragProxy).not.toHaveClass('quick-execution__drag-proxy--near-black-hole')

    fireEvent.pointerMove(window, { pointerId: 1, clientX: 576, clientY: 109 })
    expect(blackHole).toHaveClass('quick-execution__black-hole--target')
    expect(dragProxy).toHaveClass('quick-execution__drag-proxy--near-black-hole')
    expect(screen.getByText('松开以清空 2 号快捷位')).toBeInTheDocument()

    fireEvent.pointerMove(window, { pointerId: 1, clientX: 340, clientY: 198 })
    expect(blackHole).not.toHaveClass('quick-execution__black-hole--target')
    expect(screen.queryByText('松开以清空 2 号快捷位')).not.toBeInTheDocument()

    fireEvent.pointerMove(window, { pointerId: 1, clientX: 340, clientY: 198 })
    expect(dragProxy).not.toHaveClass('quick-execution__drag-proxy--near-black-hole')

    fireEvent.pointerUp(window, { pointerId: 1, clientX: 576, clientY: 109 })

    expect(onClear).toHaveBeenCalledWith(2)
    expect(screen.queryByRole('region', { name: '拖到此处清空快捷位 2' })).not.toBeInTheDocument()
    expect(document.querySelector('[data-quick-execution-drag-proxy]')).not.toBeInTheDocument()
    const clearAnimation = document.querySelector<HTMLElement>(
      '[data-quick-execution-clear-animation]'
    )!
    expect(clearAnimation).toBeInTheDocument()
    expect(clearAnimation).toHaveClass(
      'workbench-object-motion--delete',
      'workbench-object-motion--spatial'
    )
    expect(clearAnimation).toHaveStyle({
      height: '24px',
      top: '-83px',
      width: '38px'
    })
    const holeBounds = hiddenBlackHole.getBoundingClientRect()
    const proxyCenter =
      bar.getBoundingClientRect().right -
      Number.parseFloat(clearAnimation.style.right) -
      Number.parseFloat(clearAnimation.style.width) / 2
    expect(proxyCenter).toBe(holeBounds.left + holeBounds.width / 2)
    expect(bar.style.width).toBe('')
    expect(clearAnimation.style.getPropertyValue('--workbench-object-motion-x')).toBe('-69px')
    expect(clearAnimation.style.getPropertyValue('--workbench-object-motion-y')).toBe('-6px')
    expect(clearAnimation.style.getPropertyValue('--workbench-object-motion-scale')).toBe('1')
    expect(clearAnimation).toHaveTextContent('Worker')
    expect(clearAnimation.querySelector('kbd')).toBeNull()
    expect(blackHole).toHaveClass(
      'quick-execution__black-hole--visible',
      'quick-execution__black-hole--target',
      'quick-execution__black-hole--clearing'
    )
    fireEvent.pointerCancel(window, { pointerId: 1 })
    expect(blackHole.querySelector('[data-quick-execution-black-hole-motion]')).toBe(
      blackHoleMotion
    )

    finishAnimation()
    expect(clearAnimation).not.toBeInTheDocument()
    expectBlackHoleMediaAbsent()
  })

  it('starts returning the source slot when a black-hole drag is cancelled', async () => {
    render(
      <QuickExecutionBar
        graph={createGraph()}
        onAdd={vi.fn()}
        onClear={vi.fn()}
        onExecute={vi.fn()}
        onFocus={vi.fn()}
        onReorder={vi.fn()}
      />
    )

    const source = document.querySelector<HTMLElement>('[data-quick-execution-slot="2"]')!
    await startReorder(source)
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 80, clientY: -40 })
    expect(source).toHaveClass('quick-execution__slot--dragging')
    expect(screen.getByRole('region', { name: '拖到此处清空快捷位 2' })).toBeInTheDocument()

    fireEvent.pointerCancel(window, { pointerId: 1 })

    expect(screen.queryByRole('region', { name: '拖到此处清空快捷位 2' })).not.toBeInTheDocument()
    expect(source).toHaveClass('quick-execution__slot--dragging')
    expect(document.querySelector('[data-quick-execution-return-animation]')).toBeInTheDocument()
    expectBlackHoleMediaAbsent()

    await startReorder(source)
    expect(document.querySelector('[data-quick-execution-black-hole]')).toBeInTheDocument()
    expect(document.querySelector('[data-quick-execution-black-hole-motion]')).toBeInTheDocument()
  })

  it('returns a cancelled drag proxy to its source without changing the binding', async () => {
    const onClear = vi.fn()
    const onReorder = vi.fn()
    render(
      <QuickExecutionBar
        graph={createGraph()}
        onAdd={vi.fn()}
        onClear={onClear}
        onExecute={vi.fn()}
        onFocus={vi.fn()}
        onReorder={onReorder}
      />
    )

    const source = document.querySelector<HTMLElement>('[data-quick-execution-slot="2"]')!
    const bar = document.querySelector<HTMLElement>('[data-quick-execution-bar]')!
    vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ height: 36, left: 100, top: 180, width: 440 })
    )
    vi.spyOn(source, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ height: 36, left: 190, top: 180, width: 85 })
    )
    await startReorder(source, { clientX: 230, clientY: 198 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 430, clientY: 198 })
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 430, clientY: 198 })

    expect(onClear).not.toHaveBeenCalled()
    expect(onReorder).not.toHaveBeenCalled()
    expectBlackHoleMediaAbsent()
    expect(document.querySelector('[data-quick-execution-drag-proxy]')).not.toBeInTheDocument()
    expect(source).toHaveClass('quick-execution__slot--dragging')
    expect(document.querySelector('[data-quick-execution-trash]')).toHaveAttribute(
      'aria-hidden',
      'true'
    )
    const returnAnimation = document.querySelector<HTMLElement>(
      '[data-quick-execution-return-animation]'
    )!
    expect(returnAnimation).toBeInTheDocument()
    expect(returnAnimation).toHaveClass('workbench-object-motion--move')
    expect(returnAnimation).toHaveStyle({
      height: '24px',
      left: '113.5px',
      top: '6px',
      width: '38px'
    })
    expect(
      Number.parseFloat(returnAnimation.style.getPropertyValue('--workbench-object-motion-x'))
    ).toBeGreaterThan(0)
    expect(returnAnimation.style.getPropertyValue('--workbench-object-motion-y')).toBe('-6px')
  })

  it('animates a cancelled drag back to its slot with system reduced motion', async () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockReturnValue(createMediaQueryList(true))
    const finishAnimation = mockAnimationFrames()
    try {
      render(
        <QuickExecutionBar
          graph={createGraph()}
          onAdd={vi.fn()}
          onClear={vi.fn()}
          onExecute={vi.fn()}
          onFocus={vi.fn()}
          onReorder={vi.fn()}
        />
      )

      const source = document.querySelector<HTMLElement>('[data-quick-execution-slot="2"]')!
      await startReorder(source)
      fireEvent.pointerCancel(window, { pointerId: 1 })

      expect(source).toHaveClass('quick-execution__slot--dragging')
      expect(document.querySelector('[data-quick-execution-return-animation]')).toBeInTheDocument()
      finishAnimation()
      expect(source).not.toHaveClass('quick-execution__slot--dragging')
      expect(
        document.querySelector('[data-quick-execution-return-animation]')
      ).not.toBeInTheDocument()
    } finally {
      matchMedia.mockRestore()
    }
  })
})

function mockAnimationFrames(): () => void {
  // Keep performance.now() and RAF timestamps on the same origin, as in the renderer.
  vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  return () => {
    act(() => {
      vi.runAllTimers()
    })
  }
}

async function startReorder(
  source: HTMLElement,
  properties: { clientX?: number; clientY?: number } = {}
): Promise<void> {
  const bounds = source.getBoundingClientRect()
  const point = {
    pointerId: 1,
    button: 0,
    clientX: properties.clientX ?? bounds.left + bounds.width / 2,
    clientY: properties.clientY ?? bounds.top + bounds.height / 2
  }
  fireEvent.pointerDown(source, point)
  fireEvent.pointerMove(window, { ...point, clientX: point.clientX + 5 })
  fireEvent.pointerMove(window, point)
  await waitFor(() =>
    expect(document.querySelector('[data-quick-execution-drag-proxy]')).toBeInTheDocument()
  )
}

function expectBlackHoleMediaAbsent(): void {
  const blackHole = document.querySelector<HTMLElement>('[data-quick-execution-trash]')!
  expect(blackHole).toHaveAttribute('aria-hidden', 'true')
  expect(blackHole.querySelector('img, video')).not.toBeInTheDocument()
}

function createGraph(): BlockGraphSnapshot {
  return {
    blocks: [createBlock('api', 'API'), createBlock('web', 'Web'), createBlock('worker', 'Worker')],
    connections: [{ id: 'api-before-web', sourceBlockId: 'api', targetBlockId: 'web' }],
    id: 'graph-1',
    projectId: 'project-1',
    quickExecutionSlots: [
      { number: 1, target: null },
      { number: 2, target: { type: 'terminal', terminalBlockId: 'worker' } },
      { number: 3, target: { type: 'terminal', terminalBlockId: 'removed-terminal' } },
      { number: 4, target: null },
      { number: 5, target: null }
    ],
    terminalGroups: [
      {
        id: 'development',
        isCollapsed: false,
        memberBlockIds: ['api', 'web', 'worker'],
        name: 'Development',
        position: { x: 0, y: 0 },
        size: { width: 1_200, height: 600 },
        type: 'terminal-group'
      }
    ],
    viewport: { x: 0, y: 0, zoom: 1 },
    workspaceId: 'main'
  }
}

function createBlock(id: string, name: string) {
  return {
    description: '',
    executionConfig: { mode: 'task' as const, successExitCodes: [0], timeoutMs: null },
    id,
    launchCommand: `pnpm ${id}`,
    name,
    position: { x: 0, y: 0 },
    size: { width: 720, height: 460 },
    type: 'terminal' as const
  }
}

function createDomRect({
  height,
  left,
  top,
  width
}: {
  readonly height: number
  readonly left: number
  readonly top: number
  readonly width: number
}): DOMRect {
  return {
    bottom: top + height,
    height,
    left,
    right: left + width,
    toJSON: () => ({}),
    top,
    width,
    x: left,
    y: top
  }
}

function createMediaQueryList(matches: boolean): MediaQueryList {
  return {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => true
  }
}
