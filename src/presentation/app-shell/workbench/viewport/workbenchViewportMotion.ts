import {
  getViewportForBounds,
  type Edge,
  type FitViewOptions,
  type ReactFlowInstance,
  type Rect,
  type Viewport
} from '@xyflow/react'

import {
  maximumCanvasZoom,
  minimumCanvasZoom
} from '../../../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import type { WorkbenchFlowNode } from '../../types/workbenchFlowNode'
import { isWorkbenchNodePresentationHidden } from '../../projections/workbenchNodeVisibility'
import {
  resolveWorkbenchViewportFlight,
  resolveWorkbenchViewportFlightPresentation,
  type WorkbenchViewportFlight
} from './workbenchViewportFlight'
import {
  resolveWorkbenchViewportCamera,
  resolveWorkbenchViewportCameraVelocity,
  resolveWorkbenchViewportFromCamera,
  resolveWorkbenchViewportSpatialTravel,
  resolveWorkbenchViewportVelocityFromCamera,
  type WorkbenchCanvasSize,
  type WorkbenchViewportCamera
} from './workbenchViewportCamera'
import {
  advanceCriticalSpringAxis,
  isCriticalSpringAxisSettled,
  type CriticalSpringAxis
} from './workbenchViewportSpring'
import {
  browserViewportMotionFrameScheduler,
  prefersReducedMotion,
  type WorkbenchViewportMotionFrameScheduler
} from './workbenchViewportMotionEnvironment'
import { cancelWorkbenchDirectZoom } from './workbenchDirectZoom'
import { SpringFrameClock } from '../../../shared/motion/springFrameLoop'
import { applyWorkbenchViewport } from './workbenchViewportAdapter'
import {
  areWorkbenchViewportsEqual,
  resolveWorkbenchCommandCanvasSize,
  resolveWorkbenchZoomTarget
} from './workbenchViewportMotionTarget'

export { prefersReducedMotion } from './workbenchViewportMotionEnvironment'

export type WorkbenchViewportMotionIntent =
  | { readonly type: 'instant'; readonly persist?: true }
  | { readonly type: 'quick' }
  | { readonly type: 'spatial' }
  | {
      readonly canvasSize: { readonly height: number; readonly width: number }
      readonly type: 'adaptive-focus'
    }

interface ResolveWorkbenchViewportTransitionInput {
  readonly currentViewport?: Viewport
  readonly intent: WorkbenchViewportMotionIntent
  readonly reducedMotion: boolean
  readonly targetViewport?: Viewport
}

export interface WorkbenchViewportTransition {
  readonly dampingRatio?: 1
  readonly response?: number
}

export interface WorkbenchViewportMotionCompletion {
  readonly intent: WorkbenchViewportMotionIntent
  readonly viewport: Viewport
}

export type WorkbenchViewportMotionCompletionListener = (
  completion: WorkbenchViewportMotionCompletion
) => void

export type WorkbenchViewportMotionPresentationListener = (viewport: Viewport) => void

export interface WorkbenchViewportMotionController {
  readonly isActive: (instance: ReactFlowInstance<WorkbenchFlowNode, Edge>) => boolean
  readonly cancel: (instance?: ReactFlowInstance<WorkbenchFlowNode, Edge>) => void
  readonly readPresentation: (instance: ReactFlowInstance<WorkbenchFlowNode, Edge>) => Viewport
  readonly readTargetZoom: (instance: ReactFlowInstance<WorkbenchFlowNode, Edge>) => number
  readonly setReducedMotion: (
    reducedMotion: boolean,
    instance?: ReactFlowInstance<WorkbenchFlowNode, Edge>
  ) => void
  readonly subscribe: (
    instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
    listener: WorkbenchViewportMotionCompletionListener
  ) => () => void
  readonly subscribePresentation: (
    instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
    listener: WorkbenchViewportMotionPresentationListener
  ) => () => void
  readonly transition: (
    instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
    command: WorkbenchViewportCommand
  ) => Promise<boolean>
}

type WorkbenchFitViewOptions = Omit<
  FitViewOptions<WorkbenchFlowNode>,
  'duration' | 'ease' | 'interpolate'
>

type WorkbenchFitBoundsOptions = Omit<
  NonNullable<Parameters<ReactFlowInstance<WorkbenchFlowNode, Edge>['fitBounds']>[1]>,
  'duration' | 'ease' | 'interpolate'
> &
  Pick<FitViewOptions<WorkbenchFlowNode>, 'maxZoom' | 'minZoom'>

export type WorkbenchViewportCommand =
  | {
      readonly center: { readonly x: number; readonly y: number }
      readonly intent: WorkbenchViewportMotionIntent
      readonly type: 'center'
      readonly zoom?: number
    }
  | ({
      readonly intent: WorkbenchViewportMotionIntent
      readonly type: 'fit-bounds'
    } & WorkbenchFitBoundsOptions & { readonly bounds: Rect })
  | ({
      readonly intent: WorkbenchViewportMotionIntent
      readonly type: 'fit-view'
    } & WorkbenchFitViewOptions)
  | {
      readonly intent: WorkbenchViewportMotionIntent
      readonly type: 'set-viewport'
      readonly reuseIfUnchanged?: boolean
      readonly viewport: Viewport
    }
  | { readonly intent: WorkbenchViewportMotionIntent; readonly type: 'zoom-in' }
  | { readonly intent: WorkbenchViewportMotionIntent; readonly type: 'zoom-out' }

const fallbackCanvasSize = { height: 640, width: 960 }
const quickSpringResponse = 0.3
const spatialSpringResponse = 0.34
const adaptiveFocusMaximumResponse = 0.42
const responsePerViewport = 0.05
const responsePerZoomStop = 0.02
const maximumSpringRuntime = 1_200
const viewportValueSettlement = 0.1
const viewportSpeedSettlement = 2
const zoomValueSettlement = 0.000_2
const zoomSpeedSettlement = 0.002
const flightProgressValueSettlement = 0.001
const flightProgressSpeedSettlement = 0.01

export function resolveWorkbenchViewportTransition(
  input: ResolveWorkbenchViewportTransitionInput
): WorkbenchViewportTransition {
  const { currentViewport, intent, reducedMotion, targetViewport } = input
  if (intent.type === 'instant' || reducedMotion) {
    return {}
  }

  if (intent.type === 'adaptive-focus') {
    if (!currentViewport || !targetViewport) {
      throw new TypeError('Adaptive viewport focus requires current and target geometry.')
    }
    if (currentViewport.zoom <= 0 || targetViewport.zoom <= 0) {
      throw new RangeError('Adaptive viewport focus zoom must be positive.')
    }

    const canvasSize =
      intent.canvasSize.width > 0 && intent.canvasSize.height > 0
        ? intent.canvasSize
        : fallbackCanvasSize
    const travelDistance = resolveWorkbenchViewportSpatialTravel(
      currentViewport,
      targetViewport,
      canvasSize
    )
    const viewportDiagonal = Math.hypot(canvasSize.width, canvasSize.height)
    const travelInViewports = travelDistance / viewportDiagonal
    const zoomStops = Math.abs(Math.log2(targetViewport.zoom / currentViewport.zoom))
    const response = Math.min(
      adaptiveFocusMaximumResponse,
      spatialSpringResponse +
        travelInViewports * responsePerViewport +
        zoomStops * responsePerZoomStop
    )

    return {
      dampingRatio: 1,
      response
    }
  }

  if (intent.type === 'quick') {
    return { dampingRatio: 1, response: quickSpringResponse }
  }

  return { dampingRatio: 1, response: spatialSpringResponse }
}

export function resolveWorkbenchViewportCommandTarget(
  instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
  command: WorkbenchViewportCommand,
  currentViewport = instance.getViewport()
): Viewport {
  if (command.type === 'set-viewport') return command.viewport
  const canvasSize = resolveWorkbenchCommandCanvasSize(command.intent, fallbackCanvasSize)

  switch (command.type) {
    case 'center': {
      const zoom = command.zoom ?? currentViewport.zoom
      return {
        x: canvasSize.width / 2 - command.center.x * zoom,
        y: canvasSize.height / 2 - command.center.y * zoom,
        zoom
      }
    }
    case 'fit-bounds':
      return getViewportForBounds(
        command.bounds,
        canvasSize.width,
        canvasSize.height,
        command.minZoom ?? minimumCanvasZoom,
        command.maxZoom ?? maximumCanvasZoom,
        command.padding ?? 0.1
      )
    case 'fit-view': {
      const nodes = (command.nodes ?? instance.getNodes())
        .map((node) => ('position' in node ? node : instance.getNode(node.id)))
        .filter((node): node is WorkbenchFlowNode =>
          Boolean(node && (command.includeHiddenNodes || !isWorkbenchNodePresentationHidden(node)))
        )
      if (nodes.length === 0) {
        return currentViewport
      }
      return getViewportForBounds(
        instance.getNodesBounds(nodes),
        canvasSize.width,
        canvasSize.height,
        command.minZoom ?? minimumCanvasZoom,
        command.maxZoom ?? maximumCanvasZoom,
        command.padding ?? 0.1
      )
    }
    case 'zoom-in':
      return resolveWorkbenchZoomTarget(currentViewport, canvasSize, 0.3)
    case 'zoom-out':
      return resolveWorkbenchZoomTarget(currentViewport, canvasSize, -0.3)
  }
}

interface ActiveViewportMotion {
  canvasSize: WorkbenchCanvasSize
  centerX: CriticalSpringAxis
  centerY: CriticalSpringAxis
  elapsedMilliseconds: number
  flight: WorkbenchViewportFlight | null
  flightProgress: CriticalSpringAxis
  frameId: number | null
  instance: ReactFlowInstance<WorkbenchFlowNode, Edge>
  intent: WorkbenchViewportMotionIntent
  clock: SpringFrameClock
  presentation: Viewport
  presentationVelocity: Viewport
  requestId: number
  resolve: (completed: boolean) => void
  response: number
  target: Viewport
  targetCamera: WorkbenchViewportCamera
  timeoutId: number | null
  zoomStops: CriticalSpringAxis
}

export function createWorkbenchViewportMotionController(
  scheduler: WorkbenchViewportMotionFrameScheduler
): WorkbenchViewportMotionController {
  let activeMotion: ActiveViewportMotion | null = null
  const completionListeners = new WeakMap<
    ReactFlowInstance<WorkbenchFlowNode, Edge>,
    Set<WorkbenchViewportMotionCompletionListener>
  >()
  const presentationListeners = new WeakMap<
    ReactFlowInstance<WorkbenchFlowNode, Edge>,
    Set<WorkbenchViewportMotionPresentationListener>
  >()
  let latestRequest: {
    readonly instance: ReactFlowInstance<WorkbenchFlowNode, Edge>
    readonly requestId: number
    readonly targetZoom: number
  } | null = null
  let nextRequestId = 1

  const readPresentation = (instance: ReactFlowInstance<WorkbenchFlowNode, Edge>): Viewport =>
    activeMotion?.instance === instance ? activeMotion.presentation : instance.getViewport()

  // Focus policy inherits the intended zoom, never a temporary flight zoom-out.
  const readTargetZoom = (instance: ReactFlowInstance<WorkbenchFlowNode, Edge>): number =>
    latestRequest?.instance === instance ? latestRequest.targetZoom : instance.getViewport().zoom

  const cancelMotionSchedule = (motion: ActiveViewportMotion): void => {
    if (motion.frameId !== null) {
      scheduler.cancelFrame(motion.frameId)
      motion.frameId = null
    }
    if (motion.timeoutId !== null) {
      scheduler.cancelTimeout(motion.timeoutId)
      motion.timeoutId = null
    }
  }

  const cancelActiveMotion = (instance?: ReactFlowInstance<WorkbenchFlowNode, Edge>): void => {
    if (!activeMotion || (instance && activeMotion.instance !== instance)) {
      return
    }
    cancelMotionSchedule(activeMotion)
    activeMotion.resolve(false)
    activeMotion = null
  }

  const cancel = (instance?: ReactFlowInstance<WorkbenchFlowNode, Edge>): void => {
    if (latestRequest && (!instance || latestRequest.instance === instance)) {
      latestRequest = null
    }
    cancelActiveMotion(instance)
  }

  const subscribe = (
    instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
    listener: WorkbenchViewportMotionCompletionListener
  ): (() => void) => {
    const listeners = completionListeners.get(instance) ?? new Set()
    listeners.add(listener)
    completionListeners.set(instance, listeners)

    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        completionListeners.delete(instance)
      }
    }
  }

  const subscribePresentation = (
    instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
    listener: WorkbenchViewportMotionPresentationListener
  ): (() => void) => {
    const listeners = presentationListeners.get(instance) ?? new Set()
    listeners.add(listener)
    presentationListeners.set(instance, listeners)

    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        presentationListeners.delete(instance)
      }
    }
  }

  const applyPresentedViewport = (
    instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
    viewport: Viewport,
    alreadyPresented = false
  ): Promise<boolean> => {
    const applied = alreadyPresented
      ? Promise.resolve(true)
      : applyWorkbenchViewport(instance, viewport)
    void applied.then((didApply) => {
      if (didApply) {
        presentationListeners.get(instance)?.forEach((listener) => listener(viewport))
      }
    })
    return applied
  }

  const completeRequest = (
    instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
    requestId: number,
    applied: boolean,
    completion: WorkbenchViewportMotionCompletion
  ): boolean => {
    const isLatest = latestRequest?.instance === instance && latestRequest.requestId === requestId
    if (isLatest) {
      latestRequest = null
    }
    const completed = applied && isLatest
    if (completed) {
      completionListeners.get(instance)?.forEach((listener) => listener(completion))
    }
    return completed
  }

  const scheduleNextFrame = (): void => {
    if (!activeMotion || activeMotion.frameId !== null) {
      return
    }
    activeMotion.frameId = scheduler.requestFrame(advanceMotion)
  }

  const finishMotion = (motion: ActiveViewportMotion): void => {
    if (activeMotion?.requestId !== motion.requestId) {
      return
    }
    cancelMotionSchedule(motion)
    activeMotion = null
    void applyPresentedViewport(motion.instance, motion.target).then((applied) =>
      motion.resolve(
        completeRequest(motion.instance, motion.requestId, applied, {
          intent: motion.intent,
          viewport: motion.target
        })
      )
    )
  }

  const scheduleMotionDeadline = (motion: ActiveViewportMotion): void => {
    motion.timeoutId = scheduler.requestTimeout(() => {
      const currentMotion = activeMotion
      if (!currentMotion || currentMotion.requestId !== motion.requestId) {
        return
      }
      currentMotion.timeoutId = null
      finishMotion(currentMotion)
    }, maximumSpringRuntime)
  }

  const advanceMotion = (timestamp: number): void => {
    const motion = activeMotion
    if (!motion) {
      return
    }
    motion.frameId = null
    const elapsedSinceFrame = motion.clock.elapsedSecondsAt(timestamp)
    motion.elapsedMilliseconds += elapsedSinceFrame * 1_000
    motion.centerX = advanceCriticalSpringAxis(
      motion.centerX,
      motion.targetCamera.centerX,
      motion.response,
      elapsedSinceFrame
    )
    motion.centerY = advanceCriticalSpringAxis(
      motion.centerY,
      motion.targetCamera.centerY,
      motion.response,
      elapsedSinceFrame
    )
    motion.zoomStops = advanceCriticalSpringAxis(
      motion.zoomStops,
      motion.targetCamera.zoomStops,
      motion.response,
      elapsedSinceFrame
    )
    motion.flightProgress = advanceCriticalSpringAxis(
      motion.flightProgress,
      1,
      motion.response,
      elapsedSinceFrame
    )

    const camera = resolveMotionCamera(motion)
    const baseViewport = resolveWorkbenchViewportFromCamera(camera, motion.canvasSize)
    const presentation = resolveWorkbenchViewportFlightPresentation(
      baseViewport,
      motion.flightProgress.value,
      motion.flight
    )
    motion.presentationVelocity = resolvePresentationVelocity(
      motion,
      presentation,
      elapsedSinceFrame
    )
    motion.presentation = presentation

    if (motion.elapsedMilliseconds >= maximumSpringRuntime || isMotionSettled(motion)) {
      finishMotion(motion)
      return
    }
    void applyPresentedViewport(motion.instance, presentation)
    scheduleNextFrame()
  }

  const transition = (
    instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
    command: WorkbenchViewportCommand
  ): Promise<boolean> => {
    const currentViewport = readPresentation(instance)
    const target = resolveWorkbenchViewportCommandTarget(instance, command, currentViewport)
    const transitionOptions = resolveWorkbenchViewportTransition({
      currentViewport,
      intent: command.intent,
      reducedMotion: prefersReducedMotion(),
      targetViewport: target
    })
    const requestId = nextRequestId
    nextRequestId += 1

    const stationary = areWorkbenchViewportsEqual(currentViewport, target)
    if (transitionOptions.response === undefined || stationary) {
      // A settled camera still publishes completion without starting another pan/zoom.
      const canReuse = command.type === 'set-viewport' && command.reuseIfUnchanged
      const alreadyPresented = canReuse && stationary && !latestRequest && !activeMotion
      cancelActiveMotion()
      latestRequest = { instance, requestId, targetZoom: target.zoom }
      return applyPresentedViewport(instance, target, alreadyPresented).then((applied) =>
        completeRequest(instance, requestId, applied, { intent: command.intent, viewport: target })
      )
    }
    const canvasSize = resolveWorkbenchCommandCanvasSize(command.intent, fallbackCanvasSize)
    const targetCamera = resolveWorkbenchViewportCamera(target, canvasSize)
    const springResponse = transitionOptions.response

    return new Promise<boolean>((resolve) => {
      if (activeMotion?.instance === instance) {
        cancelMotionSchedule(activeMotion)
        const camera = resolveWorkbenchViewportCamera(currentViewport, canvasSize)
        const cameraVelocity = resolveWorkbenchViewportCameraVelocity(
          currentViewport,
          activeMotion.presentationVelocity,
          canvasSize
        )
        activeMotion.resolve(false)
        activeMotion.canvasSize = canvasSize
        activeMotion.centerX = { value: camera.centerX, velocity: cameraVelocity.centerX }
        activeMotion.centerY = { value: camera.centerY, velocity: cameraVelocity.centerY }
        activeMotion.elapsedMilliseconds = 0
        activeMotion.flight = resolveWorkbenchViewportFlight(
          currentViewport,
          target,
          command.intent
        )
        activeMotion.flightProgress = { value: 0, velocity: 0 }
        activeMotion.intent = command.intent
        activeMotion.clock = new SpringFrameClock(scheduler.now())
        activeMotion.requestId = requestId
        activeMotion.resolve = resolve
        activeMotion.response = springResponse
        activeMotion.target = target
        activeMotion.targetCamera = targetCamera
        activeMotion.zoomStops = {
          value: camera.zoomStops,
          velocity: cameraVelocity.zoomStops
        }
        latestRequest = { instance, requestId, targetZoom: target.zoom }
        scheduleNextFrame()
        scheduleMotionDeadline(activeMotion)
        return
      }

      cancelActiveMotion()
      latestRequest = { instance, requestId, targetZoom: target.zoom }
      const camera = resolveWorkbenchViewportCamera(currentViewport, canvasSize)
      activeMotion = {
        canvasSize,
        centerX: { value: camera.centerX, velocity: 0 },
        centerY: { value: camera.centerY, velocity: 0 },
        elapsedMilliseconds: 0,
        flight: resolveWorkbenchViewportFlight(currentViewport, target, command.intent),
        flightProgress: { value: 0, velocity: 0 },
        frameId: null,
        instance,
        intent: command.intent,
        clock: new SpringFrameClock(scheduler.now()),
        presentation: currentViewport,
        presentationVelocity: { x: 0, y: 0, zoom: 0 },
        requestId,
        resolve,
        response: springResponse,
        target,
        targetCamera,
        timeoutId: null,
        zoomStops: { value: camera.zoomStops, velocity: 0 }
      }
      scheduleNextFrame()
      scheduleMotionDeadline(activeMotion)
    })
  }

  const setReducedMotion = (
    reducedMotion: boolean,
    instance?: ReactFlowInstance<WorkbenchFlowNode, Edge>
  ): void => {
    if (!reducedMotion || !activeMotion || (instance && activeMotion.instance !== instance)) return
    finishMotion(activeMotion)
  }

  return {
    cancel,
    isActive: (instance) => activeMotion?.instance === instance,
    readPresentation,
    readTargetZoom,
    setReducedMotion,
    subscribe,
    subscribePresentation,
    transition
  }
}

const browserViewportMotionController = createWorkbenchViewportMotionController(
  browserViewportMotionFrameScheduler
)

export function transitionWorkbenchViewport(
  instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
  command: WorkbenchViewportCommand
): Promise<boolean> {
  cancelWorkbenchDirectZoom(instance)
  return browserViewportMotionController.transition(instance, command)
}

export const isWorkbenchViewportMotionActive = browserViewportMotionController.isActive
export const readWorkbenchViewportPresentation = browserViewportMotionController.readPresentation
export const readWorkbenchViewportTargetZoom = browserViewportMotionController.readTargetZoom

export function cancelWorkbenchViewportMotion(
  instance?: ReactFlowInstance<WorkbenchFlowNode, Edge>
): void {
  browserViewportMotionController.cancel(instance)
}

export function setWorkbenchViewportReducedMotion(
  reducedMotion: boolean,
  instance?: ReactFlowInstance<WorkbenchFlowNode, Edge>
): void {
  browserViewportMotionController.setReducedMotion(reducedMotion, instance)
}

export function subscribeWorkbenchViewportMotionCompletion(
  instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
  listener: WorkbenchViewportMotionCompletionListener
): () => void {
  return browserViewportMotionController.subscribe(instance, listener)
}

export function subscribeWorkbenchViewportMotionPresentation(
  instance: ReactFlowInstance<WorkbenchFlowNode, Edge>,
  listener: WorkbenchViewportMotionPresentationListener
): () => void {
  return browserViewportMotionController.subscribePresentation(instance, listener)
}

function isMotionSettled(motion: ActiveViewportMotion): boolean {
  const centerThresholds = {
    speed: viewportSpeedSettlement / motion.target.zoom,
    value: viewportValueSettlement / motion.target.zoom
  }
  const zoomStopsThresholds = {
    speed: zoomSpeedSettlement / (motion.target.zoom * Math.LN2),
    value: zoomValueSettlement / (motion.target.zoom * Math.LN2)
  }

  return (
    isCriticalSpringAxisSettled(motion.centerX, motion.targetCamera.centerX, centerThresholds) &&
    isCriticalSpringAxisSettled(motion.centerY, motion.targetCamera.centerY, centerThresholds) &&
    isCriticalSpringAxisSettled(
      motion.zoomStops,
      motion.targetCamera.zoomStops,
      zoomStopsThresholds
    ) &&
    (!motion.flight ||
      isCriticalSpringAxisSettled(motion.flightProgress, 1, {
        speed: flightProgressSpeedSettlement,
        value: flightProgressValueSettlement
      }))
  )
}

function resolvePresentationVelocity(
  motion: ActiveViewportMotion,
  presentation: Viewport,
  deltaSeconds: number
): Viewport {
  if (!motion.flight) {
    return resolveWorkbenchViewportVelocityFromCamera(resolveMotionCamera(motion), {
      centerX: motion.centerX.velocity,
      centerY: motion.centerY.velocity,
      zoomStops: motion.zoomStops.velocity
    })
  }
  if (deltaSeconds <= 0) {
    return motion.presentationVelocity
  }

  return {
    x: (presentation.x - motion.presentation.x) / deltaSeconds,
    y: (presentation.y - motion.presentation.y) / deltaSeconds,
    zoom: (presentation.zoom - motion.presentation.zoom) / deltaSeconds
  }
}

function resolveMotionCamera(motion: ActiveViewportMotion): WorkbenchViewportCamera {
  return {
    centerX: motion.centerX.value,
    centerY: motion.centerY.value,
    zoomStops: motion.zoomStops.value
  }
}
