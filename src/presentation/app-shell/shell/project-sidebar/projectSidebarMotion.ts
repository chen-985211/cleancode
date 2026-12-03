import { cubicBezier } from 'motion'

import {
  createSpringFrameLoop,
  type SpringFrameScheduler
} from '../../../shared/motion/springFrameLoop'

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
const fullTravelMs = 320
const carbonStandardProductive = cubicBezier(0.2, 0, 0.38, 0.9)
export const projectSidebarExpandedWidth = 280

export function createProjectSidebarMotionController({
  onMotionActiveChange = () => undefined,
  scheduler
}: ProjectSidebarMotionControllerOptions = {}): ProjectSidebarMotionController {
  let elements: ProjectSidebarMotionElements | null = null
  let progress = 1
  let startProgress = 1
  let target = 1
  let elapsedMs = 0
  let durationMs = 0
  let expandedWidth = projectSidebarExpandedWidth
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
    const spatialOffset = expandedWidth * progress
    // Only lightweight overlays reflow; canvas/terminal surfaces keep compositor motion.
    elements.taskArea?.style.setProperty('left', `${round(spatialOffset)}px`)
    if (state === 'collapsed' || state === 'expanded') {
      clearMotionStyles(elements)
    } else {
      setTranslation(elements.sidebar, expandedWidth * (progress - 1))
      setTranslation(elements.titlebar, expandedWidth * (progress - 1))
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

  function settle(): void {
    progress = target
    present(target === 0 ? 'collapsed' : 'expanded')
  }

  function advanceFrame(elapsedSeconds: number): boolean {
    elapsedMs += elapsedSeconds * 1000
    if (elapsedMs >= durationMs) {
      settle()
      return false
    }

    progress =
      startProgress + (target - startProgress) * carbonStandardProductive(elapsedMs / durationMs)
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
      const changedElements = !hasSameElements(elements, nextElements)
      if (changedElements) {
        clearElements()
        elements = nextElements
      }
      expandedWidth = resolveExpandedWidth(intent.expandedWidth)

      if (changedElements || intent.reducedMotion || progress === nextTarget) {
        frames.cancel()
        target = nextTarget
        settle()
        return
      }
      if (nextTarget === target) return

      startProgress = progress
      target = nextTarget
      elapsedMs = 0
      // A reversal covers only the distance back from the last painted position.
      durationMs = fullTravelMs * Math.abs(target - startProgress)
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
  return Number.isFinite(value) && value > 0 ? value : projectSidebarExpandedWidth
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000
}
