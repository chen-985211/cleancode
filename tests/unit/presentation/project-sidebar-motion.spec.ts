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

  it.each([30, 60, 120, 144, 240])(
    'completes the brisk opening and the softer closing without recoil at %i Hz',
    (hz) => {
      const scheduler = createFrameScheduler()
      const elements = createElements()
      const controller = createProjectSidebarMotionController({ scheduler })
      const width = 280
      const frameMs = 1000 / hz
      const intent = (isCollapsed: boolean) =>
        controller.intentChanged(elements, {
          expandedWidth: width,
          isCollapsed,
          reducedMotion: false
        })
      intent(true)

      for (const isCollapsed of [false, true]) {
        intent(isCollapsed)
        const endpoint = isCollapsed ? -width : 0
        const offsets = advanceAndReadSidebarPresentation(
          scheduler,
          elements.sidebar,
          width,
          frameMs
        )
        const remaining = offsets.map((offset) => Math.abs(endpoint - offset))
        expect(offsets.every((x) => x >= -width && x <= 0)).toBe(true)
        expect(remaining[0]).toBe(width)
        expect(remaining.at(-1)).toBe(0)
        expect(remaining.slice(1).every((distance, i) => distance <= remaining[i]!)).toBe(true)

        const nearEndMs = frameMs * remaining.findIndex((distance) => distance <= 0.1 * width)
        expect(nearEndMs).toBeGreaterThanOrEqual(isCollapsed ? 235 : 215)
        expect(nearEndMs).toBeLessThanOrEqual((isCollapsed ? 270 : 240) + frameMs)
        expect(frameMs * remaining.findIndex((distance) => distance <= 1)).toBeLessThanOrEqual(
          (isCollapsed ? 460 : 325) + frameMs
        )
        expect(frameMs * (remaining.length - 1)).toBeLessThanOrEqual(
          (isCollapsed ? 550 : 375) + frameMs
        )
        expect(remaining.at(-2)).toBeLessThan(0.5)
        expect(scheduler.pendingFrames()).toBe(0)
      }
    }
  )

  it('starts opening on the first frame and gathers speed through the middle', () => {
    const scheduler = createFrameScheduler()
    const elements = createElements()
    const controller = createProjectSidebarMotionController({ scheduler })
    const width = 280
    const intent = { expandedWidth: width, reducedMotion: false }
    controller.intentChanged(elements, { ...intent, isCollapsed: true })
    controller.intentChanged(elements, { ...intent, isCollapsed: false })

    const positions = advanceAndReadSidebarPresentation(
      scheduler,
      elements.sidebar,
      width,
      1000 / 60
    )
    const steps = positions.slice(1).map((position, i) => position - positions[i]!)
    const first50ms = positions[3]! - positions[0]!
    const next50ms = positions[6]! - positions[3]!
    const middle50ms = positions[9]! - positions[6]!
    expect(steps[0]).toBeGreaterThan(0)
    expect(first50ms).toBeLessThan(28)
    expect(next50ms).toBeGreaterThan(2 * first50ms)
    expect(middle50ms).toBeGreaterThan(next50ms)
    expect(Math.max(...steps)).toBeLessThan(25)
  })

  it('keeps the compositor surfaces aligned through the spring and settles at the expanded endpoint', () => {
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

    expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe('opening')
    expect(elements.titlebar.attributes.get('data-project-sidebar-motion-state')).toBe('opening')
    scheduler.advanceNextFrame(100)
    expect(readTranslation(elements.spatial)).toBeGreaterThan(0)
    expect(readTranslation(elements.spatial)).toBeLessThan(280)
    // Each transform is independently rounded to 0.0001 CSS px.
    const centerOffsetError =
      readTranslation(elements.center) - readTranslation(elements.spatial) / 2
    expect(Math.abs(centerOffsetError)).toBeLessThan(0.0001)
    expect(readTranslation(elements.titlebar)).toBeCloseTo(readTranslation(elements.sidebar), 4)

    const sidebarOffsets = advanceAndReadTranslations(scheduler, elements.sidebar)
    expect(sidebarOffsets.some((offset) => offset < 0)).toBe(true)
    expect(elements.spatial.properties.has('transform')).toBe(false)
    expect(elements.center.properties.has('transform')).toBe(false)
    expect(elements.statusbar.properties.has('transform')).toBe(false)
    expect(elements.sidebar.properties.has('transform')).toBe(false)
    expect(elements.titlebar.properties.has('transform')).toBe(false)
    expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe('expanded')
    expect(elements.titlebar.attributes.get('data-project-sidebar-motion-state')).toBe('expanded')
    expect(elements.spatial.attributes.get('data-project-sidebar-motion-state')).toBe('expanded')
    expect(scheduler.pendingFrames()).toBe(0)
  })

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

  it.each([true, false])(
    'reverses a partial stroke from its live position and velocity (initially collapsed: %s)',
    (initiallyCollapsed) => {
      const scheduler = createFrameScheduler()
      const elements = createElements()
      const controller = createProjectSidebarMotionController({ scheduler })
      const width = 280
      const intent = (isCollapsed: boolean) =>
        controller.intentChanged(elements, {
          expandedWidth: width,
          isCollapsed,
          reducedMotion: false
        })
      intent(initiallyCollapsed)
      intent(!initiallyCollapsed)
      scheduler.advanceNextFrame(50)
      const spatialOffsetBeforeReversal = readTranslation(elements.spatial)
      const sidebarOffsetBeforeReversal = readTranslation(elements.sidebar)
      const titlebarOffsetBeforeReversal = readTranslation(elements.titlebar)

      intent(initiallyCollapsed)

      expect(readTranslation(elements.spatial)).toBe(spatialOffsetBeforeReversal)
      expect(readTranslation(elements.sidebar)).toBe(sidebarOffsetBeforeReversal)
      expect(readTranslation(elements.titlebar)).toBe(titlebarOffsetBeforeReversal)
      const state = initiallyCollapsed ? 'closing' : 'opening'
      for (const surface of [elements.sidebar, elements.titlebar, elements.spatial]) {
        expect(surface.attributes.get('data-project-sidebar-motion-state')).toBe(state)
      }
      scheduler.advanceNextFrame()
      const continuedTravel = readTranslation(elements.spatial) - spatialOffsetBeforeReversal
      expect(Math.sign(continuedTravel)).toBe(initiallyCollapsed ? 1 : -1)
      const returnPath = advanceAndReadSidebarPresentation(
        scheduler,
        elements.sidebar,
        width,
        1000 / 60
      )
      const endpoint = initiallyCollapsed ? -width : 0
      expect(returnPath.every((x) => Math.abs(x - endpoint) < width / 2)).toBe(true)
      expect(elements.spatial.properties.has('transform')).toBe(false)
      expect(elements.center.properties.has('transform')).toBe(false)
      expect(elements.statusbar.properties.has('transform')).toBe(false)
      expect(elements.statusbar.properties.has('margin-left')).toBe(false)
      expect(elements.sidebar.properties.has('transform')).toBe(false)
      expect(elements.titlebar.properties.has('transform')).toBe(false)
      const endState = initiallyCollapsed ? 'collapsed' : 'expanded'
      expect(elements.sidebar.attributes.get('data-project-sidebar-motion-state')).toBe(endState)
      expect(elements.titlebar.attributes.get('data-project-sidebar-motion-state')).toBe(endState)
    }
  )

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

  it.each([12, 30])('consumes all elapsed time when %i rendering frames are batched', (frames) => {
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

    for (let frame = 0; frame < frames; frame += 1) regularScheduler.advanceNextFrame()
    delayedScheduler.advanceNextFrame((frames * 1000) / 120)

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
  })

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
})

function readTranslation(surface: ReturnType<typeof createSurface>): number {
  const transform = surface.properties.get('transform') ?? 'translate3d(0px, 0, 0)'
  return Number.parseFloat(transform.slice(transform.indexOf('(') + 1))
}

function advanceAndReadTranslations(
  scheduler: ReturnType<typeof createFrameScheduler>,
  surface: ReturnType<typeof createSurface>
): number[] {
  const values: number[] = []
  for (let frame = 0; frame < 240 && scheduler.pendingFrames() > 0; frame += 1) {
    scheduler.advanceNextFrame()
    values.push(readTranslation(surface))
  }
  return values
}

function advanceAndReadSidebarPresentation(
  scheduler: ReturnType<typeof createFrameScheduler>,
  surface: ReturnType<typeof createSurface>,
  expandedWidth: number,
  frameMs: number
): number[] {
  const values = [readSidebarPresentation(surface, expandedWidth)]
  for (let frame = 0; frame < 240 && scheduler.pendingFrames() > 0; frame += 1) {
    scheduler.advanceNextFrame(frameMs)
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
