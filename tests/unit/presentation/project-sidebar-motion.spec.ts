import {
  createProjectSidebarMotionController,
  type ProjectSidebarMotionElements,
  type ProjectSidebarMotionFrameScheduler,
  type ProjectSidebarMotionSurface
} from '../../../src/presentation/app-shell/shell/project-sidebar/projectSidebarMotion'

describe('project sidebar motion', () => {
  it.each(
    [280, 360].flatMap((expandedWidth) =>
      [900, 1280].flatMap((viewportWidth) =>
        [false, true].map((reducedMotion) => ({ expandedWidth, viewportWidth, reducedMotion }))
      )
    )
  )(
    'keeps the complete statusbar and right-hand controls inside the window ($expandedWidth / $viewportWidth, reduce: $reducedMotion)',
    ({ expandedWidth, viewportWidth, reducedMotion }) => {
      const scheduler = createFrameScheduler()
      const minimap = createSurface()
      const elements = { ...createElements(), minimap }
      const controller = createProjectSidebarMotionController({ scheduler })
      const intent = (isCollapsed: boolean) =>
        controller.intentChanged(elements, { expandedWidth, isCollapsed, reducedMotion })
      const expectAnchored = () => {
        // At rest the narrowed layout ends at the window edge. In flight the
        // full-width parent and its right-hand control must cancel their offsets.
        expect(readTranslation(elements.spatial) + readTranslation(minimap)).toBeCloseTo(0, 4)
        const isExpanded =
          elements.statusbar.attributes.get('data-project-sidebar-motion-state') === 'expanded'
        const inset = Number.parseFloat(
          elements.statusbar.properties.get('margin-left') ??
            (isExpanded ? `${expandedWidth}` : '0')
        )
        const translation = readTranslation(elements.statusbar)
        const left = 6 + inset + translation
        const right = viewportWidth - 6 + translation
        expect(right).toBe(viewportWidth - 6)
        expect(left).toBeCloseTo(
          6 + expandedWidth + readSidebarPresentation(elements.sidebar, expandedWidth),
          4
        )
        expect(left).toBeLessThan(right)
      }
      intent(false)
      for (const collapsed of [true, false, true]) {
        intent(collapsed)
        expectAnchored()
        for (let frame = 0; frame < 12; frame++) {
          scheduler.advanceNextFrame()
          expectAnchored()
        }
      }
      scheduler.advanceUntilIdle()
      expectAnchored()
      intent(false)
      scheduler.advanceUntilIdle()
      expectAnchored()
      controller.dispose()
      expect(minimap.properties.size).toBe(0)
      expect(elements.statusbar.properties.size).toBe(0)
      expect(scheduler.pendingFrames()).toBe(0)
    }
  )

  it.each([
    [280, false, false],
    [280, true, false],
    [360, false, false],
    [360, true, false],
    [280, false, true],
    [280, true, true]
  ])(
    'keeps the task area beside the sidebar for width %s, collapsed %s, reduced motion %s',
    (expandedWidth, initialIsCollapsed, reducedMotion) => {
      const scheduler = createFrameScheduler()
      const taskArea = createSurface()
      const elements = { ...createElements(), taskArea }
      const controller = createProjectSidebarMotionController({ scheduler })
      const changeIntent = (isCollapsed: boolean) =>
        controller.intentChanged(elements, { expandedWidth, isCollapsed, reducedMotion })
      const expectContinuousBoundary = () => {
        const sidebarRight =
          expandedWidth + readSidebarPresentation(elements.sidebar, expandedWidth)
        expect(Number.parseFloat(taskArea.properties.get('left') ?? '')).toBeCloseTo(
          sidebarRight,
          4
        )
      }

      changeIntent(initialIsCollapsed)
      expectContinuousBoundary()
      changeIntent(!initialIsCollapsed)
      expectContinuousBoundary()
      scheduler.advanceNextFrame(100)
      expectContinuousBoundary()
      const boundaryBeforeReversal = taskArea.properties.get('left')
      changeIntent(initialIsCollapsed)
      if (!reducedMotion) expect(taskArea.properties.get('left')).toBe(boundaryBeforeReversal)
      expectContinuousBoundary()
      for (let frame = 0; frame < 240 && scheduler.pendingFrames() > 0; frame += 1) {
        scheduler.advanceNextFrame()
        expectContinuousBoundary()
      }
      expect(scheduler.pendingFrames()).toBe(0)
      expect(Number.parseFloat(taskArea.properties.get('left') ?? '')).toBe(
        initialIsCollapsed ? 0 : expandedWidth
      )
      controller.dispose()
      expect(taskArea.properties.size).toBe(0)
    }
  )

  it.each([
    {
      initialIsCollapsed: true,
      label: 'opening',
      nextIsCollapsed: false,
      progressesTowardTarget: (previous: number, current: number) => current >= previous
    },
    {
      initialIsCollapsed: false,
      label: 'closing',
      nextIsCollapsed: true,
      progressesTowardTarget: (previous: number, current: number) => current <= previous
    }
  ])(
    'keeps sidebar content within its endpoints without reverse motion while $label',
    ({ initialIsCollapsed, nextIsCollapsed, progressesTowardTarget }) => {
      const scheduler = createFrameScheduler()
      const elements = createElements()
      const controller = createProjectSidebarMotionController({ scheduler })

      controller.intentChanged(elements, {
        expandedWidth: 280,
        isCollapsed: initialIsCollapsed,
        reducedMotion: false
      })
      controller.intentChanged(elements, {
        expandedWidth: 280,
        isCollapsed: nextIsCollapsed,
        reducedMotion: false
      })

      const sidebarOffsets = advanceAndReadSidebarPresentation(scheduler, elements.sidebar, 280)

      expect(sidebarOffsets.every((offset) => offset >= -280 && offset <= 0)).toBe(true)
      expect(
        sidebarOffsets
          .slice(1)
          .every((offset, index) => progressesTowardTarget(sidebarOffsets[index] ?? offset, offset))
      ).toBe(true)
    }
  )

  it.each([true, false])(
    'follows the 320 ms Carbon curve in both directions (initially collapsed: %s)',
    (initialIsCollapsed) => {
      const scheduler = createFrameScheduler()
      const elements = createElements()
      const controller = createProjectSidebarMotionController({ scheduler })
      const intent = (isCollapsed: boolean) =>
        controller.intentChanged(elements, {
          expandedWidth: 280,
          isCollapsed,
          reducedMotion: false
        })
      const moving = initialIsCollapsed ? 'opening' : 'closing'
      const settled = initialIsCollapsed ? 'expanded' : 'collapsed'

      intent(initialIsCollapsed)
      intent(!initialIsCollapsed)
      expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe(moving)
      scheduler.advanceNextFrame(100)
      // Native CSS cubic-bezier(0.2, 0, 0.38, 0.9) travels 115.7 of 280 px at 100 ms.
      expect(readTranslation(elements.spatial)).toBeCloseTo(initialIsCollapsed ? 115.7 : 164.3, 1)
      expect(readTranslation(elements.center)).toBeCloseTo(readTranslation(elements.spatial) / 2, 4)
      expect(readTranslation(elements.titlebar)).toBeCloseTo(readTranslation(elements.sidebar), 4)

      scheduler.advanceNextFrame(219)
      expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe(moving)
      scheduler.advanceNextFrame(1)
      expect(elements.spatial.properties.has('transform')).toBe(false)
      expect(elements.center.properties.has('transform')).toBe(false)
      expect(elements.statusbar.properties.has('transform')).toBe(false)
      expect(elements.sidebar.properties.has('transform')).toBe(false)
      expect(elements.titlebar.properties.has('transform')).toBe(false)
      expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe(settled)
      expect(elements.titlebar.attributes.get('data-project-sidebar-motion-state')).toBe(settled)
      expect(elements.spatial.attributes.get('data-project-sidebar-motion-state')).toBe(settled)
      expect(scheduler.pendingFrames()).toBe(0)
    }
  )

  it('keeps canvas and sidebar surfaces on the compositor and limits reflow to the statusbar', () => {
    const scheduler = createFrameScheduler()
    const elements = createElements()
    const controller = createProjectSidebarMotionController({ scheduler })

    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: true,
      reducedMotion: false
    })
    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: false,
      reducedMotion: false
    })
    scheduler.advanceNextFrame()

    for (const surface of [
      elements.sidebar,
      elements.titlebar,
      elements.spatial,
      elements.center
    ]) {
      expect([...surface.properties.keys()]).toEqual(['transform'])
      expect(surface.properties.get('transform')).toContain('translate3d(')
    }
    expect([...elements.statusbar.properties.keys()]).toEqual(['margin-left'])
  })

  it('reverses from the current presentation without resetting its position', () => {
    const scheduler = createFrameScheduler()
    const elements = createElements()
    const controller = createProjectSidebarMotionController({ scheduler })

    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: true,
      reducedMotion: false
    })
    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: false,
      reducedMotion: false
    })
    scheduler.advanceNextFrame(100)
    const spatialOffsetBeforeReversal = readTranslation(elements.spatial)
    const sidebarOffsetBeforeReversal = readTranslation(elements.sidebar)
    const titlebarOffsetBeforeReversal = readTranslation(elements.titlebar)

    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: true,
      reducedMotion: false
    })

    expect(readTranslation(elements.spatial)).toBe(spatialOffsetBeforeReversal)
    expect(readTranslation(elements.sidebar)).toBe(sidebarOffsetBeforeReversal)
    expect(readTranslation(elements.titlebar)).toBe(titlebarOffsetBeforeReversal)
    expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe('closing')
    expect(elements.titlebar.attributes.get('data-project-sidebar-motion-state')).toBe('closing')
    expect(elements.spatial.attributes.get('data-project-sidebar-motion-state')).toBe('closing')
    scheduler.advanceNextFrame(16)
    expect(readTranslation(elements.spatial)).toBeLessThan(spatialOffsetBeforeReversal)
    // Reversing 115.7 px of a 280 px transition takes about 132.2 ms.
    scheduler.advanceNextFrame(116)
    expect(elements.spatial.attributes.get('data-project-sidebar-motion-state')).toBe('closing')
    scheduler.advanceNextFrame(1)
    expect(elements.spatial.properties.has('transform')).toBe(false)
    expect(elements.center.properties.has('transform')).toBe(false)
    expect(elements.statusbar.properties.has('transform')).toBe(false)
    expect(elements.statusbar.properties.has('margin-left')).toBe(false)
    expect(elements.sidebar.properties.has('transform')).toBe(false)
    expect(elements.titlebar.properties.has('transform')).toBe(false)
    expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe('collapsed')
    expect(elements.titlebar.attributes.get('data-project-sidebar-motion-state')).toBe('collapsed')
  })

  it('projects the requested endpoint immediately when reduced motion is active or changes', () => {
    const scheduler = createFrameScheduler()
    const elements = createElements()
    const controller = createProjectSidebarMotionController({ scheduler })

    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: false,
      reducedMotion: false
    })
    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: true,
      reducedMotion: false
    })
    scheduler.advanceNextFrame()
    expect(readTranslation(elements.spatial)).toBeGreaterThan(0)

    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: true,
      reducedMotion: true
    })

    expect(elements.spatial.properties.has('transform')).toBe(false)
    expect(elements.center.properties.has('transform')).toBe(false)
    expect(elements.statusbar.properties.has('transform')).toBe(false)
    expect(elements.sidebar.properties.has('transform')).toBe(false)
    expect(elements.titlebar.properties.has('transform')).toBe(false)
    expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe('collapsed')
    expect(elements.titlebar.attributes.get('data-project-sidebar-motion-state')).toBe('collapsed')
    expect(scheduler.pendingFrames()).toBe(0)
  })

  it('consumes all elapsed time when a rendering frame is delayed', () => {
    const regularScheduler = createFrameScheduler()
    const delayedScheduler = createFrameScheduler()
    const regularElements = createElements()
    const delayedElements = createElements()
    const regularController = createProjectSidebarMotionController({ scheduler: regularScheduler })
    const delayedController = createProjectSidebarMotionController({ scheduler: delayedScheduler })

    for (const [controller, elements] of [
      [regularController, regularElements],
      [delayedController, delayedElements]
    ] as const) {
      controller.intentChanged(elements, {
        expandedWidth: 280,
        isCollapsed: true,
        reducedMotion: false
      })
      controller.intentChanged(elements, {
        expandedWidth: 280,
        isCollapsed: false,
        reducedMotion: false
      })
    }

    for (let frame = 0; frame < 12; frame += 1) regularScheduler.advanceNextFrame()
    delayedScheduler.advanceNextFrame(100)

    expect(readTranslation(delayedElements.spatial)).toBeCloseTo(
      readTranslation(regularElements.spatial),
      4
    )
    expect(readTranslation(delayedElements.sidebar)).toBeCloseTo(
      readTranslation(regularElements.sidebar),
      4
    )
    expect(readTranslation(delayedElements.titlebar)).toBeCloseTo(
      readTranslation(regularElements.titlebar),
      4
    )
    delayedScheduler.advanceNextFrame(400)
    expect(delayedElements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe(
      'expanded'
    )
    expect(delayedScheduler.pendingFrames()).toBe(0)
  })

  it.each([30, 60, 120, 144, 240])(
    'finishes each direction on the first paint at or after 320 ms at %i Hz',
    (hz) => {
      const scheduler = createFrameScheduler()
      const elements = createElements()
      const controller = createProjectSidebarMotionController({ scheduler })
      const intent = (isCollapsed: boolean) =>
        controller.intentChanged(elements, {
          expandedWidth: 280,
          isCollapsed,
          reducedMotion: false
        })
      intent(true)
      const frameMs = 1000 / hz
      for (const isCollapsed of [false, true]) {
        intent(isCollapsed)
        const lastFrame = Math.ceil(320 / frameMs)
        for (let frame = 1; frame < lastFrame; frame++) scheduler.advanceNextFrame(frameMs)
        expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe(
          isCollapsed ? 'closing' : 'opening'
        )
        scheduler.advanceNextFrame(frameMs)
        expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe(
          isCollapsed ? 'collapsed' : 'expanded'
        )
        expect(scheduler.pendingFrames()).toBe(0)
      }
    }
  )

  it('publishes one interaction window for opening, reversal, and settlement', () => {
    const scheduler = createFrameScheduler()
    const elements = createElements()
    const activity: boolean[] = []
    const controller = createProjectSidebarMotionController({
      onMotionActiveChange: (isActive) => activity.push(isActive),
      scheduler
    })

    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: true,
      reducedMotion: false
    })
    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: false,
      reducedMotion: false
    })
    scheduler.advanceNextFrame()
    controller.intentChanged(elements, {
      expandedWidth: 280,
      isCollapsed: true,
      reducedMotion: false
    })
    scheduler.advanceUntilIdle()

    expect(activity).toEqual([true, false])
  })

  it('releases the interaction immediately when reversed before the first paint', () => {
    const scheduler = createFrameScheduler()
    const elements = createElements()
    const activity: boolean[] = []
    const controller = createProjectSidebarMotionController({
      onMotionActiveChange: (active) => activity.push(active),
      scheduler
    })
    for (const isCollapsed of [false, true, false]) {
      controller.intentChanged(elements, { expandedWidth: 280, isCollapsed, reducedMotion: false })
    }
    expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe('expanded')
    expect(scheduler.pendingFrames()).toBe(0)
    expect(activity).toEqual([true, false])
  })
})

function readTranslation(surface: ReturnType<typeof createSurface>): number {
  const transform = surface.properties.get('transform') ?? 'translate3d(0px, 0, 0)'
  return Number.parseFloat(transform.slice(transform.indexOf('(') + 1))
}

function advanceAndReadSidebarPresentation(
  scheduler: ReturnType<typeof createFrameScheduler>,
  surface: ReturnType<typeof createSurface>,
  expandedWidth: number
): number[] {
  const values = [readSidebarPresentation(surface, expandedWidth)]
  for (let frame = 0; frame < 240 && scheduler.pendingFrames() > 0; frame += 1) {
    scheduler.advanceNextFrame()
    values.push(readSidebarPresentation(surface, expandedWidth))
  }
  return values
}

function readSidebarPresentation(
  surface: ReturnType<typeof createSurface>,
  expandedWidth: number
): number {
  if (surface.properties.has('transform')) return readTranslation(surface)
  return surface.attributes.get('data-project-sidebar-motion-state') === 'collapsed'
    ? -expandedWidth
    : 0
}

function createElements(): ProjectSidebarMotionElements & {
  readonly sidebar: ReturnType<typeof createSurface>
  readonly titlebar: ReturnType<typeof createSurface>
  readonly spatial: ReturnType<typeof createSurface>
  readonly center: ReturnType<typeof createSurface>
  readonly statusbar: ReturnType<typeof createSurface>
} {
  return {
    sidebar: createSurface(),
    titlebar: createSurface(),
    spatial: createSurface(),
    center: createSurface(),
    statusbar: createSurface()
  }
}

function createSurface(): ProjectSidebarMotionSurface & {
  readonly attributes: Map<string, string>
  readonly properties: Map<string, string>
} {
  const attributes = new Map<string, string>()
  const properties = new Map<string, string>()
  return {
    attributes,
    properties,
    removeAttribute: (name) => attributes.delete(name),
    setAttribute: (name, value) => attributes.set(name, value),
    style: {
      removeProperty: (property) => {
        const previousValue = properties.get(property) ?? ''
        properties.delete(property)
        return previousValue
      },
      setProperty: (property, value) => {
        properties.set(property, value ?? '')
      }
    }
  }
}

function createFrameScheduler(): ProjectSidebarMotionFrameScheduler & {
  readonly advanceNextFrame: (milliseconds?: number) => void
  readonly advanceUntilIdle: () => void
  readonly pendingFrames: () => number
} {
  let nextFrameId = 1
  let now = 0
  const callbacks = new Map<number, FrameRequestCallback>()

  const advanceNextFrame = (milliseconds = 1000 / 120): void => {
    now += milliseconds
    const pendingCallbacks = [...callbacks.values()]
    callbacks.clear()
    pendingCallbacks.forEach((callback) => callback(now))
  }

  return {
    advanceNextFrame,
    advanceUntilIdle: () => {
      for (let frame = 0; frame < 240 && callbacks.size > 0; frame += 1) advanceNextFrame()
    },
    cancelFrame: (frameId) => callbacks.delete(frameId),
    now: () => now,
    pendingFrames: () => callbacks.size,
    requestFrame: (callback) => {
      const frameId = nextFrameId
      nextFrameId += 1
      callbacks.set(frameId, callback)
      return frameId
    }
  }
}
