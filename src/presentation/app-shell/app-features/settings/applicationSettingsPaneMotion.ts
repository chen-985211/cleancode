import {
  browserSpringFrameScheduler,
  createSpringFrameLoop,
  SpringFrameClock
} from '../../../shared/motion/springFrameLoop'
import {
  advanceSpringAxis,
  isSpringAxisSettled,
  retargetSpringAxis,
  type SpringAxis
} from '../../../shared/motion/motionSpring'
import type { SpringProgressMotionFrameScheduler } from '../../../shared/motion/springProgressMotion'

export type ApplicationSettingsPane = (typeof applicationSettingsPaneOrder)[number]
export type ApplicationSettingsPaneDirection = 'backward' | 'forward' | 'none'

export interface ApplicationSettingsPaneMotionRoot {
  readonly style: Pick<CSSStyleDeclaration, 'removeProperty' | 'setProperty'>
}

export interface ApplicationSettingsPaneMotionLayer {
  readonly id: string
  readonly initialOpacity: number
  readonly initialX: number
  readonly root: ApplicationSettingsPaneMotionRoot
  readonly targetOpacity: number
  readonly targetX: number
}

interface ApplicationSettingsPaneMotionControllerOptions {
  readonly scheduler?: SpringProgressMotionFrameScheduler
}

interface ApplicationSettingsPaneMotionIntent {
  readonly onSettled: () => void
  readonly reducedMotion: boolean
}

export interface ApplicationSettingsPaneMotionController {
  readonly dispose: () => void
  readonly layersChanged: (
    layers: readonly ApplicationSettingsPaneMotionLayer[],
    intent: ApplicationSettingsPaneMotionIntent
  ) => void
}

interface LiveLayerMotion {
  readonly id: string
  clock: SpringFrameClock
  opacity: SpringAxis
  root: ApplicationSettingsPaneMotionRoot
  targetOpacity: number
  targetX: number
  x: SpringAxis
}

export const applicationSettingsPaneEntryOffset = 30

export const applicationSettingsPaneOrder = [
  'general',
  'appearance',
  'shortcuts',
  'notify',
  'canvas',
  'workspace',
  'terminal',
  'todo',
  'agents',
  'mcp',
  'storage',
  'diagnostics',
  'about'
] as const
const dynamics = { dampingRatio: 1, response: 0.3 }
const opacityProperty = '--application-settings-pane-motion-opacity'
const translationProperty = '--application-settings-pane-motion-x'
const opacityThresholds = { speed: 0.002, value: 0.0002 }
const translationThresholds = { speed: 0.02, value: 0.01 }

export function resolveApplicationSettingsPaneDirection(
  from: ApplicationSettingsPane,
  to: ApplicationSettingsPane
): ApplicationSettingsPaneDirection {
  const difference =
    applicationSettingsPaneOrder.indexOf(to) - applicationSettingsPaneOrder.indexOf(from)
  if (difference === 0) return 'none'
  return difference > 0 ? 'forward' : 'backward'
}

export function createApplicationSettingsPaneMotionController({
  scheduler = browserSpringFrameScheduler
}: ApplicationSettingsPaneMotionControllerOptions = {}): ApplicationSettingsPaneMotionController {
  const liveLayers = new Map<string, LiveLayerMotion>()
  const frames = createSpringFrameLoop(advanceFrame, scheduler)
  let onSettled = (): void => undefined

  function advanceFrame(_elapsedSeconds: number, timestamp: number): boolean {
    for (const layer of liveLayers.values()) {
      const elapsedSeconds = layer.clock.elapsedSecondsAt(timestamp)
      layer.x = advanceSpringAxis(layer.x, layer.targetX, dynamics, elapsedSeconds)
      layer.opacity = advanceSpringAxis(
        layer.opacity,
        layer.targetOpacity,
        dynamics,
        elapsedSeconds
      )
      settleAndPresentLayer(layer)
    }

    if (!allLayersSettled(liveLayers.values())) return true
    onSettled()
    return false
  }

  return {
    dispose: () => {
      frames.cancel()
      for (const layer of liveLayers.values()) clearLayer(layer.root)
      liveLayers.clear()
    },
    layersChanged: (layers, intent) => {
      onSettled = intent.onSettled
      const now = scheduler.now()
      const nextIds = new Set(layers.map((layer) => layer.id))
      for (const [id, liveLayer] of liveLayers) {
        if (nextIds.has(id)) continue
        clearLayer(liveLayer.root)
        liveLayers.delete(id)
      }

      for (const layer of layers) {
        const current = liveLayers.get(layer.id)
        if (!current) {
          liveLayers.set(layer.id, {
            id: layer.id,
            clock: new SpringFrameClock(now),
            opacity: { value: layer.initialOpacity, velocity: 0 },
            root: layer.root,
            targetOpacity: layer.targetOpacity,
            targetX: layer.targetX,
            x: { value: layer.initialX, velocity: 0 }
          })
          continue
        }
        if (current.root !== layer.root) {
          clearLayer(current.root)
          current.root = layer.root
        }
        if (current.targetX !== layer.targetX || current.targetOpacity !== layer.targetOpacity) {
          current.clock = new SpringFrameClock(now)
        }
        current.x = retargetSpringAxis(current.x, layer.targetX, 'toward-target-only')
        current.opacity = retargetSpringAxis(
          current.opacity,
          layer.targetOpacity,
          'toward-target-only'
        )
        current.targetX = layer.targetX
        current.targetOpacity = layer.targetOpacity
      }

      if (intent.reducedMotion) {
        frames.cancel()
        for (const layer of liveLayers.values()) {
          layer.x = { value: layer.targetX, velocity: 0 }
          layer.opacity = { value: layer.targetOpacity, velocity: 0 }
          presentLayer(layer)
        }
        onSettled()
        return
      }

      for (const layer of liveLayers.values()) presentLayer(layer)
      if (allLayersSettled(liveLayers.values())) {
        frames.cancel()
        onSettled()
      } else frames.ensureRunning()
    }
  }
}

function settleAndPresentLayer(layer: LiveLayerMotion): void {
  if (isSpringAxisSettled(layer.x, layer.targetX, translationThresholds)) {
    layer.x = { value: layer.targetX, velocity: 0 }
  }
  if (isSpringAxisSettled(layer.opacity, layer.targetOpacity, opacityThresholds)) {
    layer.opacity = { value: layer.targetOpacity, velocity: 0 }
  }
  presentLayer(layer)
}

function presentLayer(layer: LiveLayerMotion): void {
  layer.root.style.setProperty(translationProperty, `${round(layer.x.value)}px`)
  layer.root.style.setProperty(opacityProperty, `${round(layer.opacity.value)}`)
}

function clearLayer(root: ApplicationSettingsPaneMotionRoot): void {
  root.style.removeProperty(translationProperty)
  root.style.removeProperty(opacityProperty)
}

function allLayersSettled(layers: Iterable<LiveLayerMotion>): boolean {
  for (const layer of layers) {
    if (
      !isSpringAxisSettled(layer.x, layer.targetX, translationThresholds) ||
      !isSpringAxisSettled(layer.opacity, layer.targetOpacity, opacityThresholds)
    ) {
      return false
    }
  }
  return true
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000
}
