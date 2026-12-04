import { createProjectReorderSpringController } from '../../../src/contexts/project/presentation/motion/projectReorderMotion'
import { createWorkspaceArchiveFillMotion } from '../../../src/contexts/project/presentation/motion/workspaceArchiveFillMotion'
import { createApplicationSettingsPaneMotionController } from '../../../src/presentation/app-shell/app-features/settings/applicationSettingsPaneMotion'
import { createProjectSidebarMotionController } from '../../../src/presentation/app-shell/shell/project-sidebar/projectSidebarMotion'
import { createCanvasMenuMotionController } from '../../../src/presentation/app-shell/workbench/menus/canvasMenuMotion'
import { createMinimapPanelMotionController } from '../../../src/presentation/app-shell/workbench/minimap/minimapPanelMotion'
import { createMenuOptionHighlightMotionController } from '../../../src/presentation/shared/motion/menuOptionHighlightMotion'
import { createSelectionIndicatorMotionController } from '../../../src/presentation/shared/motion/selectionMotion'
import { createSpringProgressMotionController } from '../../../src/presentation/shared/motion/springProgressMotion'

interface MotionSample {
  readonly read: () => number
  readonly dispose: () => void
}

type StartMotion = (element: HTMLDivElement) => MotionSample

const noop = () => undefined
const cssNumber = (element: HTMLElement, property: string) =>
  Number.parseFloat(element.style.getPropertyValue(property))

function startSidebar(element: HTMLDivElement, closing = false) {
  const controller = createProjectSidebarMotionController()
  const elements = { sidebar: element, titlebar: null, spatial: null, center: null }
  const toggle = (isCollapsed: boolean) =>
    controller.intentChanged(elements, { isCollapsed, expandedWidth: 280, reducedMotion: false })
  toggle(!closing)
  toggle(closing)
  return {
    toggle,
    dispose: controller.dispose,
    read: () => Number.parseFloat(element.style.transform.slice('translate3d('.length))
  }
}

function startArchive(element: HTMLElement, complete: boolean): MotionSample {
  const controller = createWorkspaceArchiveFillMotion()
  const intent = { present: true, pending: true, reducedMotion: false, onFilled: noop }
  controller.intentChanged(element, intent)
  if (complete) controller.intentChanged(element, { ...intent, present: false, pending: false })
  return { read: () => cssNumber(element, '--workspace-archive-fill'), dispose: controller.dispose }
}

const cases: ReadonlyArray<{ name: string; start: StartMotion }> = [
  { name: 'sidebar opening', start: (element) => startSidebar(element) },
  { name: 'sidebar closing', start: (element) => startSidebar(element, true) },
  {
    name: 'canvas menu',
    start() {
      let progress = 0
      const controller = createCanvasMenuMotionController({
        onPresent: (state) => {
          progress = state.progress
        }
      })
      void controller.setOpen(true)
      return { read: () => progress, dispose: controller.dispose }
    }
  },
  {
    name: 'selection indicator frame fallback',
    start(element) {
      const controller = createSelectionIndicatorMotionController({
        animationDriver: { animate: () => null }
      })
      const target = { x: 0, y: 0, width: 100, height: 30 }
      controller.targetChanged(element, target, { reducedMotion: false })
      controller.targetChanged(element, { ...target, x: 100 }, { reducedMotion: false })
      return {
        read: () => cssNumber(element, '--cc-selection-motion-x'),
        dispose: controller.dispose
      }
    }
  },
  {
    name: 'shared surface progress',
    start(element) {
      const controller = createSpringProgressMotionController({
        clear: noop,
        dynamics: { response: 0.3, dampingRatio: 1 },
        stateAttribute: 'data-motion-state'
      })
      controller.intentChanged(element, {
        visible: true,
        reducedMotion: false,
        onSettled: noop,
        present: (_, progress) => {
          element.style.opacity = String(progress)
        }
      })
      return { read: () => Number(element.style.opacity), dispose: controller.dispose }
    }
  },
  {
    name: 'menu highlight',
    start(element) {
      const controller = createMenuOptionHighlightMotionController()
      controller.moveTo(element, { top: 0, height: 28 })
      controller.moveTo(element, { top: 80, height: 28 })
      return {
        read: () => cssNumber(element, '--cc-menu-option-highlight-y'),
        dispose: controller.dispose
      }
    }
  },
  {
    name: 'minimap panel',
    start(element) {
      const controller = createMinimapPanelMotionController()
      controller.intentChanged(element, { expanded: true, reducedMotion: false, onSettled: noop })
      return {
        read: () => cssNumber(element, '--canvas-minimap-panel-height'),
        dispose: controller.dispose
      }
    }
  },
  {
    name: 'settings pane',
    start(element) {
      const controller = createApplicationSettingsPaneMotionController()
      controller.layersChanged(
        [
          {
            id: 'canvas',
            root: element,
            initialX: 30,
            targetX: 0,
            initialOpacity: 0,
            targetOpacity: 1
          }
        ],
        { reducedMotion: false, onSettled: noop }
      )
      return {
        read: () => cssNumber(element, '--application-settings-pane-motion-x'),
        dispose: controller.dispose
      }
    }
  },
  {
    name: 'project reorder',
    start(element) {
      const controller = createProjectReorderSpringController()
      controller.layoutChanged([{ id: 'project', top: 0, surface: element }], false)
      controller.targetsChanged(new Map([['project', 60]]), null, false, noop)
      return { read: () => controller.offsetFor('project'), dispose: controller.dispose }
    }
  },
  { name: 'archive waiting', start: (element) => startArchive(element, false) },
  { name: 'archive completion', start: (element) => startArchive(element, true) }
]

function withFrameClock<T>(
  run: (clock: {
    at: (time: number) => void
    paint: (timestamp: number, callbackLag?: number) => void
  }) => T
): T {
  let now = 0
  let nextId = 0
  const callbacks = new Map<number, FrameRequestCallback>()
  const time = vi.spyOn(window.performance, 'now').mockImplementation(() => now)
  const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callbacks.set(++nextId, callback)
    return nextId
  })
  const cancel = vi
    .spyOn(window, 'cancelAnimationFrame')
    .mockImplementation((id) => callbacks.delete(id))
  try {
    return run({
      at: (time) => {
        now = time
      },
      paint: (timestamp, callbackLag = 0) => {
        now = Math.max(now, timestamp + callbackLag)
        const pending = [...callbacks.values()]
        callbacks.clear()
        for (const callback of pending) callback(timestamp)
      }
    })
  } finally {
    cancel.mockRestore()
    request.mockRestore()
    time.mockRestore()
  }
}

function sample(start: StartMotion, times: readonly number[], lag: number, startedAt = 0) {
  return withFrameClock((clock) => {
    clock.at(startedAt)
    const motion = start(document.createElement('div'))
    try {
      const initial = motion.read()
      for (const time of times) clock.paint(time, lag)
      const value = motion.read()
      expect(Number.isFinite(value)).toBe(true)
      expect(value).not.toBe(initial)
      return value
    } finally {
      motion.dispose()
    }
  })
}

describe.each(cases)('$name frame timing', ({ start }) => {
  it.each([30, 60, 120, 144, 240])(
    'reaches the same position at 100 ms on a %i Hz clock with late callbacks',
    (hz) => {
      const frames: number[] = []
      for (let index = 1; (index * 1000) / hz < 100; index++) frames.push((index * 1000) / hz)
      frames.push(100)
      expect(sample(start, frames, 2)).toBeCloseTo(sample(start, [100], 0), 4)
    }
  )

  it('consumes a missed frame and keeps a frame timestamp older than the intent from rewinding time', () => {
    expect(sample(start, [97, 108, 126, 200], 4, 100)).toBeCloseTo(sample(start, [200], 0, 100), 4)
  })
})

it.each([30, 60, 120])(
  'keeps a neighboring card moving through subpixel drag measurements at %i Hz',
  (hz) => {
    withFrameClock((clock) => {
      const controller = createProjectReorderSpringController()
      const ids = ['grabbed', 'measured', 'reference']
      controller.layoutChanged(
        ids.map((id, i) => ({ id, top: i * 60, surface: document.createElement('div') })),
        false
      )
      const drag = (pointer: number, measuredSpan: number) =>
        controller.targetsChanged(
          new Map([
            ['measured', measuredSpan],
            ['reference', 60]
          ]),
          { id: 'grabbed', offset: pointer },
          false,
          noop
        )
      drag(0, 60)
      for (let frame = 1; frame <= hz / 5; frame++) {
        const timestamp = (frame * 1000) / hz
        clock.at(timestamp - 1)
        drag(timestamp, 60 + (frame % 2 ? 0.001 : -0.001))
        clock.paint(timestamp)
        expect(controller.offsetFor('grabbed')).toBe(timestamp)
      }
      expect(controller.offsetFor('reference')).toBeGreaterThan(50)
      expect(controller.offsetFor('measured')).toBeCloseTo(controller.offsetFor('reference'), 2)
      controller.dispose()
    })
  }
)

it.each([30, 60, 120])(
  'preserves menu highlight travel when rows change just before each frame at %i Hz',
  (hz) => {
    const sweep = (paintAtInput: boolean) =>
      withFrameClock((clock) => {
        const root = document.createElement('div')
        const controller = createMenuOptionHighlightMotionController()
        const move = (top: number) => controller.moveTo(root, { height: 28, top })
        move(0)
        for (let row = 1; row <= 8; row++) {
          const timestamp = (row * 1000) / hz
          clock.at(timestamp - 1)
          if (paintAtInput) clock.paint(timestamp - 1)
          move(row * 28)
          clock.paint(timestamp)
        }
        const position = cssNumber(root, '--cc-menu-option-highlight-y')
        controller.dispose()
        return position
      })
    const withIntermediateFrames = sweep(true)
    expect(withIntermediateFrames).toBeGreaterThan(28)
    expect(sweep(false)).toBeCloseTo(withIntermediateFrames, 3)
  }
)

it('starts a sidebar reversal at the time of the new intent, including between two delayed frames', () => {
  const reverse = (intentTime: number) =>
    withFrameClock((clock) => {
      const motion = startSidebar(document.createElement('div'))
      try {
        clock.paint(80)
        const lastPosition = motion.read()
        clock.at(intentTime)
        motion.toggle(true)
        expect(motion.read()).toBe(lastPosition)
        clock.paint(intentTime + 10)
        return motion.read()
      } finally {
        motion.dispose()
      }
    })
  expect(reverse(145)).toBeCloseTo(reverse(80), 4)
})

it('gives a new settings layer its own start time while the existing layer continues', () => {
  const sampleLayers = (includeSecond: boolean, end: number) =>
    withFrameClock((clock) => {
      const controller = createApplicationSettingsPaneMotionController()
      const layer = {
        id: 'first',
        root: document.createElement('div'),
        initialX: 30,
        targetX: 0,
        initialOpacity: 0,
        targetOpacity: 1
      }
      const second = { ...layer, id: 'second', root: document.createElement('div') }
      const intent = { reducedMotion: false, onSettled: noop }
      controller.layersChanged([layer], intent)
      if (includeSecond) {
        clock.paint(60)
        clock.at(90)
        controller.layersChanged([layer, second], intent)
      }
      clock.paint(end)
      const result = [layer, second].map(({ root }) =>
        cssNumber(root, '--application-settings-pane-motion-x')
      )
      controller.dispose()
      return result
    })
  const [first, second] = sampleLayers(true, 100)
  expect(first).toBeCloseTo(sampleLayers(false, 100)[0]!, 4)
  expect(second).toBeCloseTo(sampleLayers(false, 10)[0]!, 4)
})

it('times a newly displaced project card independently from another card already moving', () => {
  const sampleCards = (moveSecond: boolean, end: number) =>
    withFrameClock((clock) => {
      const controller = createProjectReorderSpringController()
      controller.layoutChanged(
        ['first', 'second'].map((id, index) => ({
          id,
          top: index * 60,
          surface: document.createElement('div')
        })),
        false
      )
      const targets = new Map([['first', 60]])
      controller.targetsChanged(targets, null, false, noop)
      if (moveSecond) {
        clock.paint(60)
        clock.at(90)
        controller.targetsChanged(new Map([...targets, ['second', 60]]), null, false, noop)
      }
      clock.paint(end)
      const result = [controller.offsetFor('first'), controller.offsetFor('second')]
      controller.dispose()
      return result
    })
  const [first, second] = sampleCards(true, 100)
  expect(first).toBeCloseTo(sampleCards(false, 100)[0]!, 4)
  expect(second).toBeCloseTo(sampleCards(false, 10)[0]!, 4)
})
