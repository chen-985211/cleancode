import {
  createSpringFrameLoop,
  type SpringFrameScheduler
} from '../../../shared/motion/springFrameLoop'
import {
  advanceSpringAxis,
  isSpringAxisSettled,
  retargetSpringAxis,
  type SpringAxis
} from '../../../shared/motion/motionSpring'

export interface ProjectSidebarMotionSurface {
  readonly style: Pick<CSSStyleDeclaration, 'removeProperty' | 'setProperty'>
  readonly removeAttribute: (name: string) => unknown
  readonly setAttribute: (name: string, value: string) => unknown
}

export interface ProjectSidebarMotionElements {
  readonly sidebar: ProjectSidebarMotionSurface | null
  readonly titlebar: ProjectSidebarMotionSurface | null
  readonly spatial: ProjectSidebarMotionSurface | null
  readonly center: ProjectSidebarMotionSurface | null
  readonly statusbar?: ProjectSidebarMotionSurface | null
  readonly minimap?: ProjectSidebarMotionSurface | null
  readonly taskArea?: ProjectSidebarMotionSurface | null
}

export type ProjectSidebarMotionFrameScheduler = SpringFrameScheduler

interface ProjectSidebarMotionIntent {
  readonly expandedWidth: number
  readonly isCollapsed: boolean
  readonly reducedMotion: boolean
}

interface ProjectSidebarMotionControllerOptions {
  readonly onMotionActiveChange?: (isActive: boolean) => void
  readonly scheduler?: ProjectSidebarMotionFrameScheduler
}

export interface ProjectSidebarMotionController {
  readonly dispose: () => void
  readonly intentChanged: (
    elements: ProjectSidebarMotionElements,
    intent: ProjectSidebarMotionIntent
  ) => void
}

const transformProperty = 'transform'
const stateAttribute = 'data-project-sidebar-motion-state'
const closingSpring = { dampingRatio: 0.93, response: 0.45 }
const openingSpring = { dampingRatio: 0.93, response: 0.15 }
const openingAnchorSpeed = 1 / 0.2 // One sidebar width in 200 ms.
// In the moving anchor's coordinates, damping shifts equilibrium by −2ζv/ω.
const openingDragOffset =
  (openingSpring.dampingRatio * openingSpring.response * openingAnchorSpeed) / Math.PI
// On a 280 px sidebar these normalized limits are 5.6 px/s and 0.224 px.
const settlementThresholds = { speed: 0.02, value: 0.0008 }
export const defaultProjectSidebarWidth = 280

export function createProjectSidebarMotionController({
  onMotionActiveChange = () => undefined,
  scheduler
}: ProjectSidebarMotionControllerOptions = {}): ProjectSidebarMotionController {
  let elements: ProjectSidebarMotionElements | null = null
  let axis: SpringAxis = { value: 1, velocity: 0 }
  let target = 1
  let openingAnchor = 1
  let expandedWidth = defaultProjectSidebarWidth
  const frames = createSpringFrameLoop(advanceFrame, scheduler)
  let presentationState: 'collapsed' | 'closing' | 'expanded' | 'opening' | null = null
  let isMotionActive = false

  const setMotionActive = (nextIsActive: boolean): void => {
    if (nextIsActive === isMotionActive) return
    isMotionActive = nextIsActive
    onMotionActiveChange(nextIsActive)
  }

  const present = (state: 'collapsed' | 'closing' | 'expanded' | 'opening'): void => {
    if (!elements) return
    const layoutProgress = clamp(axis.value, 0, 1)
    const spatialOffset = expandedWidth * layoutProgress
    // Only lightweight overlays reflow; canvas/terminal surfaces keep compositor motion.
    elements.taskArea?.style.setProperty('left', `${round(spatialOffset)}px`)
    if (state === 'collapsed' || state === 'expanded') {
      clearMotionStyles(elements)
    } else {
      setTranslation(elements.sidebar, expandedWidth * (layoutProgress - 1))
      setTranslation(elements.titlebar, expandedWidth * (layoutProgress - 1))
      setTranslation(elements.spatial, spatialOffset)
      setTranslation(elements.center, spatialOffset / 2)
      // Keep the statusbar's actual right boundary fixed, including its glass
      // and outline. Its local flex layout handles the path and dock together.
      elements.statusbar?.style.setProperty('margin-left', `${round(spatialOffset)}px`)
      // The minimap stays anchored inside the translated full-width canvas.
      setTranslation(elements.minimap ?? null, -spatialOffset)
    }
    if (presentationState !== state) {
      setPresentationState(elements, state)
      presentationState = state
    }
    setMotionActive(state === 'opening' || state === 'closing')
  }

  function advanceFrame(elapsedSeconds: number): boolean {
    if (target === 1 && openingAnchor < 1) {
      // Follow a moving equilibrium to build speed without delaying the first frame.
      const movingSeconds = Math.min(elapsedSeconds, (1 - openingAnchor) / openingAnchorSpeed)
      const relative = advanceSpringAxis(
        { value: axis.value - openingAnchor, velocity: axis.velocity - openingAnchorSpeed },
        -openingDragOffset,
        openingSpring,
        movingSeconds
      )
      openingAnchor = Math.min(1, openingAnchor + openingAnchorSpeed * movingSeconds)
      axis = {
        value: openingAnchor + relative.value,
        velocity: openingAnchorSpeed + relative.velocity
      }
      elapsedSeconds -= movingSeconds
    }
    axis = advanceSpringAxis(
      axis,
      target,
      target === 1 ? openingSpring : closingSpring,
      elapsedSeconds
    )

    if (isSpringAxisSettled(axis, target, settlementThresholds)) {
      axis = { value: target, velocity: 0 }
      present(target === 0 ? 'collapsed' : 'expanded')
      return false
    }

    present(target === 0 ? 'closing' : 'opening')
    return true
  }

  const clearElements = (): void => {
    if (!elements) return
    clearMotionStyles(elements)
    elements.taskArea?.style.removeProperty('left')
    elements.sidebar?.removeAttribute(stateAttribute)
    elements.titlebar?.removeAttribute(stateAttribute)
    elements.spatial?.removeAttribute(stateAttribute)
    elements.center?.removeAttribute(stateAttribute)
    elements.statusbar?.removeAttribute(stateAttribute)
    presentationState = null
  }

  return {
    dispose: () => {
      frames.cancel()
      setMotionActive(false)
      clearElements()
      elements = null
    },
    intentChanged: (nextElements, intent) => {
      const nextTarget = intent.isCollapsed ? 0 : 1
      const nextExpandedWidth = resolveExpandedWidth(intent.expandedWidth)

      if (!hasSameElements(elements, nextElements)) {
        frames.cancel()
        clearElements()
        elements = nextElements
        expandedWidth = nextExpandedWidth
        target = nextTarget
        axis = { value: target, velocity: 0 }
        present(target === 0 ? 'collapsed' : 'expanded')
        return
      }

      expandedWidth = nextExpandedWidth

      if (intent.reducedMotion) {
        frames.cancel()
        target = nextTarget
        axis = { value: target, velocity: 0 }
        present(target === 0 ? 'collapsed' : 'expanded')
        return
      }

      if (nextTarget === target) {
        if (!frames.pending) present(target === 0 ? 'collapsed' : 'expanded')
        return
      }

      axis = retargetSpringAxis(axis, nextTarget, 'preserve')
      if (nextTarget === 1) openingAnchor = clamp(axis.value, 0, 1)
      target = nextTarget
      present(target === 0 ? 'closing' : 'opening')
      frames.startSegment()
    }
  }
}

function hasSameElements(
  current: ProjectSidebarMotionElements | null,
  next: ProjectSidebarMotionElements
): boolean {
  return (
    current?.sidebar === next.sidebar &&
    current.titlebar === next.titlebar &&
    current.spatial === next.spatial &&
    current.center === next.center &&
    current.statusbar === next.statusbar &&
    current.minimap === next.minimap &&
    current.taskArea === next.taskArea
  )
}

function setTranslation(element: ProjectSidebarMotionSurface | null, offset: number): void {
  element?.style.setProperty(transformProperty, `translate3d(${round(offset)}px, 0, 0)`)
}

function clearMotionStyles(elements: ProjectSidebarMotionElements): void {
  elements.sidebar?.style.removeProperty(transformProperty)
  elements.titlebar?.style.removeProperty(transformProperty)
  elements.spatial?.style.removeProperty(transformProperty)
  elements.center?.style.removeProperty(transformProperty)
  elements.statusbar?.style.removeProperty('margin-left')
  elements.minimap?.style.removeProperty(transformProperty)
}

function setPresentationState(
  elements: ProjectSidebarMotionElements,
  state: 'collapsed' | 'closing' | 'expanded' | 'opening'
): void {
  elements.sidebar?.setAttribute(stateAttribute, state)
  elements.titlebar?.setAttribute(stateAttribute, state)
  elements.spatial?.setAttribute(stateAttribute, state)
  elements.center?.setAttribute(stateAttribute, state)
  elements.statusbar?.setAttribute(stateAttribute, state)
}

function resolveExpandedWidth(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : defaultProjectSidebarWidth
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000
}
