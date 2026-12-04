import { createSpringFrameLoop, type SpringFrameScheduler } from './springFrameLoop'
import {
  advanceSpringAxis,
  isSpringAxisSettled,
  retargetSpringAxis,
  type SpringAxis
} from './motionSpring'

export interface MenuOptionHighlightMotionRoot {
  readonly style: Pick<CSSStyleDeclaration, 'removeProperty' | 'setProperty'>
  readonly removeAttribute: (name: string) => unknown
  readonly setAttribute: (name: string, value: string) => unknown
}

export type MenuOptionHighlightMotionFrameScheduler = SpringFrameScheduler

interface MenuOptionHighlightMotionControllerOptions {
  readonly scheduler?: MenuOptionHighlightMotionFrameScheduler
}

interface MenuOptionHighlightGeometry {
  readonly height: number
  readonly top: number
}

export interface MenuOptionHighlightMotionController {
  readonly dispose: () => void
  readonly hide: (root: MenuOptionHighlightMotionRoot) => void
  readonly moveTo: (
    root: MenuOptionHighlightMotionRoot,
    geometry: MenuOptionHighlightGeometry
  ) => void
  readonly setReducedMotion: (reducedMotion: boolean) => void
}

const heightProperty = '--cc-menu-option-highlight-height'
const yProperty = '--cc-menu-option-highlight-y'
const visibleAttribute = 'data-visible'
const motionStateAttribute = 'data-motion-state'
const targetYAttribute = 'data-target-y'
const springDynamics = { dampingRatio: 1, response: 0.22 }
const settlementThresholds = { speed: 0.4, value: 0.05 }

export function createMenuOptionHighlightMotionController({
  scheduler
}: MenuOptionHighlightMotionControllerOptions = {}): MenuOptionHighlightMotionController {
  let root: MenuOptionHighlightMotionRoot | null = null
  let axis: SpringAxis = { value: 0, velocity: 0 }
  let target = 0
  let initialized = false
  let visible = false
  let reducedMotion = false
  const frames = createSpringFrameLoop(advanceFrame, scheduler)

  const clearRoot = (): void => {
    if (!root) return
    root.style.removeProperty(heightProperty)
    root.style.removeProperty(yProperty)
    root.removeAttribute(visibleAttribute)
    root.removeAttribute(motionStateAttribute)
    root.removeAttribute(targetYAttribute)
    visible = false
  }

  const projectPosition = (): void => {
    root?.style.setProperty(yProperty, `${round(axis.value)}px`)
  }

  const present = (state: 'idle' | 'moving'): void => {
    if (!root) return
    projectPosition()
    root.setAttribute(visibleAttribute, 'true')
    root.setAttribute(motionStateAttribute, state)
    visible = true
  }

  function advanceAxis(elapsedSeconds: number): boolean {
    axis = advanceSpringAxis(axis, target, springDynamics, elapsedSeconds)
    if (!isSpringAxisSettled(axis, target, settlementThresholds)) return true
    axis = { value: target, velocity: 0 }
    return false
  }

  function advanceFrame(elapsedSeconds: number): boolean {
    const moving = advanceAxis(elapsedSeconds)
    if (visible) present(moving ? 'moving' : 'idle')
    else projectPosition()
    return moving
  }

  return {
    dispose: () => {
      frames.cancel()
      clearRoot()
      root = null
      initialized = false
    },
    hide: (currentRoot) => {
      if (currentRoot !== root) return
      root.removeAttribute(visibleAttribute)
      root.removeAttribute(motionStateAttribute)
      root.removeAttribute(targetYAttribute)
      visible = false
    },
    moveTo: (nextRoot, geometry) => {
      if (nextRoot !== root) {
        frames.cancel()
        clearRoot()
        root = nextRoot
        initialized = false
      }

      root.style.setProperty(heightProperty, `${round(geometry.height)}px`)
      root.setAttribute(targetYAttribute, `${round(geometry.top)}`)

      if (!initialized || reducedMotion) {
        frames.cancel()
        initialized = true
        target = geometry.top
        axis = { value: target, velocity: 0 }
        present('idle')
        return
      }

      if (geometry.top === target) {
        if (visible) return
        if (isSpringAxisSettled(axis, target, settlementThresholds)) {
          axis = { value: target, velocity: 0 }
          present('idle')
          return
        }
        present('moving')
        frames.ensureRunning()
        return
      }

      advanceAxis(frames.takeElapsedSeconds())
      axis = retargetSpringAxis(axis, geometry.top, 'preserve')
      target = geometry.top
      present('moving')
      frames.ensureRunning()
    },
    setReducedMotion: (nextReducedMotion) => {
      reducedMotion = nextReducedMotion
      if (!reducedMotion || !initialized) return
      frames.cancel()
      axis = { value: target, velocity: 0 }
      if (visible) present('idle')
      else projectPosition()
    }
  }
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000
}
