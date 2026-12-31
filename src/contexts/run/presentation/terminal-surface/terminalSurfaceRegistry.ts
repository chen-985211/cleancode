import { TerminalSurfaceRetention } from './terminalSurfaceRetention'
import { terminalViewCost, type TerminalMemoryPressure } from './terminalRetentionBudget'
import type { TerminalRunIdentity } from '../../application/dto/TerminalRunEvent'
import type { TerminalViewOutputEvent } from '../../application/ports/TerminalModelPort'
import type { TerminalScrollbackRows } from '../../application/dto/TerminalRuntimeSettings'
import type { TerminalZoomRasterCoordinator } from './terminalZoomRasterCoordinator'
import {
  TerminalWorkloadScheduler,
  type TerminalWorkloadDiagnostics
} from './terminalWorkloadScheduler'
import type { TerminalSurface, TerminalSurfaceDiagnostics } from './terminalSurfaceTypes'
import type { TerminalDimensions } from '../view-models/TerminalPresentationTypes'
import type { TerminalScrollBookmark } from './terminalSurfacePresentation'

export type {
  TerminalSurface,
  TerminalSurfaceAttachment,
  TerminalSearchResults,
  TerminalSearchDirection,
  TerminalRestoreResult,
  TerminalSurfaceRasterTarget,
  TerminalSurfaceWorkloadTarget,
  TerminalSurfaceRetentionHandlers
} from './terminalSurfaceTypes'

export interface TerminalSurfaceRegistryDiagnostics
  extends TerminalSurfaceDiagnostics, TerminalWorkloadDiagnostics {
  readonly surfaceCount: number
  readonly domSurfaceCount: number
  readonly focusedSurfaceCount: number
  readonly hiddenSurfaceCount: number
  readonly visibleSurfaceCount: number
  readonly webglSurfaceCount: number
}

export interface TerminalSurfaceLease {
  readonly viewId: string
  readonly surface: TerminalSurface
  readonly retained?: boolean
  readonly sessionDimensions?: TerminalDimensions
}

type TerminalSurfaceFactory = () => TerminalSurface
type TerminalViewIdFactory = () => string

/*
 * The registry owns a local scheduler only for isolated surfaces and tests. AppShell injects the
 * window-wide scheduler so Terminal and Agent views share one frame budget.
 */
export class TerminalSurfaceRegistry {
  private readonly retention = new TerminalSurfaceRetention((promoting) => {
    let count = 0
    let bytes = 0
    let graphicsCount = 0
    for (const view of this.views.values()) {
      if (view.retained) continue
      count++
      const cost = terminalViewCost(view.surface, view.surface === promoting)
      bytes += cost.full
      if (cost.graphics) graphicsCount++
    }
    return { count, bytes, graphicsCount }
  })
  private isDisposed = false
  private readonly bookmarks = new Map<
    string,
    { readonly identityKey: string; readonly position: TerminalScrollBookmark }
  >()
  private readonly views = new Map<
    string,
    {
      readonly identityKey: string
      readonly ownerKey: string
      readonly workspaceKey: string
      retentionAllowed: boolean
      retained: boolean
      sessionDimensions?: TerminalDimensions
      readonly surface: TerminalSurface
      readonly unregisterOutputStateObservers: () => void
      readonly unregisterWorkloadTarget: () => void
      readonly unregisterRasterTarget: () => void
    }
  >()
  private readonly outputStateListeners = new Set<() => void>()
  private readonly workloadScheduler: Pick<TerminalWorkloadScheduler, 'getDiagnostics' | 'register'>
  private readonly ownedWorkloadScheduler: TerminalWorkloadScheduler | null

  constructor(
    private readonly defaultFactory?: TerminalSurfaceFactory,
    private readonly createViewId: TerminalViewIdFactory = createDefaultViewId,
    private readonly rasterCoordinator?: Pick<TerminalZoomRasterCoordinator, 'register'>,
    workloadScheduler?: Pick<TerminalWorkloadScheduler, 'getDiagnostics' | 'register'>
  ) {
    this.ownedWorkloadScheduler = workloadScheduler ? null : new TerminalWorkloadScheduler()
    this.workloadScheduler = workloadScheduler ?? this.ownedWorkloadScheduler!
  }

  create(
    identity: TerminalRunIdentity,
    factory: TerminalSurfaceFactory | undefined = this.defaultFactory
  ): TerminalSurfaceLease {
    if (!factory) throw new Error('A terminal surface factory is required for a terminal view.')

    const identityKey = createTerminalSurfaceKey(identity)
    const workspaceKey = [identity.projectId, identity.workspaceId].join('\0')
    const ownerKey = terminalOwnerKey(identity)
    const retained = this.retention.take(identityKey, ownerKey)
    if (retained?.viewId) {
      const view = this.views.get(retained.viewId)
      if (view) {
        view.retained = false
        return {
          viewId: retained.viewId,
          surface: retained.surface,
          retained: true,
          sessionDimensions: view.sessionDimensions
        }
      }
    }
    const viewId = this.createUniqueViewId()
    for (const view of this.views.values()) {
      if (view.ownerKey === ownerKey) view.retentionAllowed = false
    }
    const surface = retained?.surface ?? factory()
    const unregisterRasterTarget = surface.rasterTarget
      ? (this.rasterCoordinator?.register({ id: viewId, ...surface.rasterTarget }) ??
        (() => undefined))
      : () => undefined
    const unregisterWorkloadTarget = surface.workloadTarget
      ? (this.workloadScheduler?.register({ id: viewId, ...surface.workloadTarget }) ??
        (() => undefined))
      : () => undefined
    const unregisterOutputStateObservers = combineUnsubscribers(
      surface.onOutputSettled(() => this.notifyOutputStateChange()),
      surface.rasterTarget?.onRasterPriorityChange?.(() => this.notifyOutputStateChange())
    )
    this.views.set(viewId, {
      identityKey,
      ownerKey,
      workspaceKey,
      retentionAllowed: true,
      retained: false,
      surface,
      unregisterOutputStateObservers,
      unregisterWorkloadTarget,
      unregisterRasterTarget
    })
    this.retention.scheduleTrim()
    this.notifyOutputStateChange()
    return { viewId, surface }
  }

  hasLiveView(identity: TerminalRunIdentity): boolean {
    const key = createTerminalSurfaceKey(identity)
    for (const view of this.views.values()) {
      if (view.retentionAllowed && view.identityKey === key) return true
    }
    return false
  }

  /** Only the geometry and reading position outlive an evicted shell renderer. */
  scrollBookmark(identity: TerminalRunIdentity): TerminalScrollBookmark {
    const owner = terminalOwnerKey(identity)
    const identityKey = createTerminalSurfaceKey(identity)
    const saved = this.bookmarks.get(owner)
    if (saved?.identityKey === identityKey) return saved.position
    const position: TerminalScrollBookmark = {}
    this.bookmarks.set(owner, { identityKey, position })
    return position
  }

  viewportForReturn(identity: TerminalRunIdentity) {
    const saved = this.bookmarks.get(terminalOwnerKey(identity))
    return saved?.identityKey === createTerminalSurfaceKey(identity)
      ? saved.position.viewport
      : undefined
  }

  /** Overlap the existing scheduler’s first-paint turns with workspace selection. */
  readonly prepareWorkspaceReturn = (
    projectId: string,
    workspaceId: string,
    lifetime: AbortSignal
  ) => {
    const key = [projectId, workspaceId].join('\0')
    const waits: Promise<void>[] = []
    const signal = AbortSignal.any([lifetime, AbortSignal.timeout(80)])
    for (const view of this.views.values()) {
      if (!view.retained || !view.retentionAllowed || view.workspaceKey !== key) continue
      const wait = view.surface.prepareReturn?.(signal)
      if (wait) waits.push(wait)
    }
    if (waits.length) return Promise.all(waits).then(() => undefined)
    return undefined
  }

  updateMemoryPressure(pressure: TerminalMemoryPressure): void {
    if (this.isDisposed) return
    const { oldestPendingOutputAgeMs } = this.workloadScheduler.getDiagnostics()
    this.retention.updateMemoryPressure(pressure, oldestPendingOutputAgeMs)
  }

  write(event: TerminalViewOutputEvent): void {
    if (event.sessionId !== event.scope.sessionId) return
    const view = this.views.get(event.viewId)
    if (!view || view.identityKey !== createTerminalSurfaceKey(event.scope)) return
    view.surface.write(event.output)
  }

  /** Keep the exact attached stream; only eviction hands query ownership back to Run. */
  retain(
    viewId: string,
    handlers: {
      readonly detach: () => Promise<unknown>
      readonly onInput: (input: string) => void
      readonly sessionDimensions?: TerminalDimensions
    }
  ): boolean {
    const view = this.views.get(viewId)
    if (!view || !view.retentionAllowed || view.retained || this.isDisposed) return false
    const priority = view.surface.rasterTarget?.getRasterPriority() ?? 'visible'
    if (
      !view.surface.retain?.({
        onInput: handlers.onInput,
        onRestoreRequired: () => this.retention.evict(view.identityKey, viewId)
      })
    )
      return false
    view.retained = true
    view.sessionDimensions = handlers.sessionDimensions
    this.retention.put(view.identityKey, view.ownerKey, {
      workspaceKey: view.workspaceKey,
      priority,
      surface: view.surface,
      viewId,
      setScrollbackRows: () => undefined, // Still registered in views, so updated there.
      dispose: () => {
        view.retentionAllowed = false
        // Keep draining and responding until the main process acknowledges the handoff.
        void handlers.detach().then(
          () => this.release(viewId),
          () => this.release(viewId)
        )
      }
    })
    this.notifyOutputStateChange()
    return true
  }

  release(viewId: string, options: { readonly retain?: boolean } = {}): void {
    const view = this.views.get(viewId)
    if (!view) return
    this.views.delete(viewId)
    view.unregisterOutputStateObservers()
    view.unregisterWorkloadTarget()
    view.unregisterRasterTarget()
    if (
      options.retain &&
      view.retentionAllowed &&
      !this.isDisposed &&
      view.surface.isOutputSettled()
    ) {
      view.surface.park()
      this.retention.put(view.identityKey, view.ownerKey, {
        workspaceKey: view.workspaceKey,
        priority: 'detached',
        surface: view.surface,
        dispose: () => view.surface.dispose(),
        setScrollbackRows: (rows) => view.surface.setScrollbackRows(rows)
      })
    } else view.surface.dispose()
    this.notifyOutputStateChange()
  }

  forget(identity: TerminalRunIdentity): void {
    const identityKey = createTerminalSurfaceKey(identity)
    const owner = terminalOwnerKey(identity)
    if (this.bookmarks.get(owner)?.identityKey === identityKey) this.bookmarks.delete(owner)
    this.retention.evict(identityKey)
    for (const view of this.views.values()) {
      if (view.identityKey === identityKey) view.retentionAllowed = false
    }
  }

  disposeAll(): void {
    this.isDisposed = true
    this.bookmarks.clear()
    this.retention.dispose()
    for (const view of this.views.values()) {
      view.unregisterOutputStateObservers()
      view.unregisterWorkloadTarget()
      view.unregisterRasterTarget()
      view.surface.dispose()
    }
    this.views.clear()
    this.ownedWorkloadScheduler?.dispose()
    this.notifyOutputStateChange()
  }

  waitForOutputSettled(identity: TerminalRunIdentity): Promise<void> {
    const identityKey = createTerminalSurfaceKey(identity)
    if (!this.hasBlockingOutputSurface(identityKey)) return Promise.resolve()

    return new Promise((resolve) => {
      const settle = (): void => {
        if (this.hasBlockingOutputSurface(identityKey)) return
        this.outputStateListeners.delete(settle)
        resolve()
      }
      this.outputStateListeners.add(settle)
      settle()
    })
  }

  setScrollbackRows(rows: TerminalScrollbackRows): void {
    this.retention.setScrollbackRows(rows)
    for (const view of this.views.values()) view.surface.setScrollbackRows(rows)
  }

  getDiagnostics(): TerminalSurfaceRegistryDiagnostics {
    let pendingOutputBytes = 0
    let domSurfaceCount = 0
    let focusedSurfaceCount = 0
    let hiddenSurfaceCount = 0
    let visibleSurfaceCount = 0
    let webglSurfaceCount = 0
    for (const view of this.views.values()) {
      const diagnostics = view.surface.getDiagnostics()
      pendingOutputBytes += diagnostics.pendingOutputBytes
      if (diagnostics.rendererState === 'webgl') webglSurfaceCount += 1
      else domSurfaceCount += 1
      const rasterPriority = view.surface.rasterTarget?.getRasterPriority()
      if (rasterPriority === 'focused') focusedSurfaceCount += 1
      if (rasterPriority === 'visible') visibleSurfaceCount += 1
      if (rasterPriority === 'hidden') hiddenSurfaceCount += 1
    }
    const workloadDiagnostics = this.workloadScheduler.getDiagnostics()
    return {
      surfaceCount: this.views.size,
      pendingOutputBytes,
      rendererState: webglSurfaceCount > 0 ? 'webgl' : 'dom',
      domSurfaceCount,
      focusedSurfaceCount,
      hiddenSurfaceCount,
      visibleSurfaceCount,
      webglSurfaceCount,
      ...workloadDiagnostics
    }
  }

  private createUniqueViewId(): string {
    let viewId = this.createViewId()
    while (this.views.has(viewId)) viewId = this.createViewId()
    return viewId
  }

  private hasBlockingOutputSurface(identityKey: string): boolean {
    for (const view of this.views.values()) {
      if (view.identityKey !== identityKey) continue
      if (view.surface.rasterTarget?.getRasterPriority() === 'hidden') continue
      if (!view.surface.isOutputSettled()) return true
    }
    return false
  }

  private notifyOutputStateChange(): void {
    for (const listener of this.outputStateListeners) listener()
  }
}

function terminalOwnerKey(identity: TerminalRunIdentity): string {
  return [identity.projectId, identity.workspaceId, identity.blockId].join('\0')
}

export function createTerminalSurfaceKey(
  identity: Pick<
    TerminalRunIdentity,
    'projectId' | 'workspaceId' | 'blockId' | 'sessionId' | 'runId' | 'generation'
  >
): string {
  return [
    identity.projectId,
    identity.workspaceId,
    identity.blockId,
    identity.sessionId,
    identity.runId,
    identity.generation
  ].join('\0')
}

function createDefaultViewId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `terminal-view-${Date.now()}-${Math.random()}`
}

function combineUnsubscribers(...unsubscribers: Array<(() => void) | undefined>): () => void {
  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe?.()
  }
}
