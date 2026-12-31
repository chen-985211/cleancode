import type { WebglAddon } from '@xterm/addon-webgl'
import type { IDisposable, Terminal } from '@xterm/xterm'

import type { TerminalRasterScale } from './terminalZoomRasterPolicy'

export type TerminalRendererState = 'dom' | 'webgl'

interface TerminalRendererAddon {
  dispose(): void
  onContextLoss(listener: () => void): IDisposable
  setRasterScale(scale: TerminalRasterScale): void
  refreshRasterAlignment?(): void
}

interface TerminalRendererHost {
  readonly element?: HTMLElement
  readonly rows: number
  loadAddon(addon: TerminalRendererAddon): void
  refresh(start: number, end: number): void
  repaintNow?(): void
}

// The pinned xterm build supports synchronous redraws for backing-store
// changes. Its public refresh() waits a frame, leaving a newly installed
// WebGL canvas transparent after it has replaced live DOM rows.
type RedrawTerminal = Terminal & {
  _core?: {
    _renderService?: {
      refreshRows(start: number, end: number, redrawOnly: boolean, sync: boolean): void
    }
  }
}

interface TerminalRendererControllerOptions {
  readonly loadAddon?: () => Promise<TerminalRendererAddon>
  readonly onStateChange?: (state: TerminalRendererState) => void
  readonly scheduleRefresh?: (refresh: () => void) => void
}

export class TerminalRendererController {
  private addon: TerminalRendererAddon | null = null
  private contextLossSubscription: IDisposable | null = null
  private terminal: TerminalRendererHost | null = null
  private isDisposed = false
  private inlineImages = false
  private reserveBeforePromotion?: () => void
  private resumeTimer?: ReturnType<typeof setTimeout>
  private resumeAfterPaint?: IDisposable
  private requestPromotion?: () => void
  private promotionPending = false
  private activationId = 0
  private currentState: TerminalRendererState = 'dom'
  private rasterScale: TerminalRasterScale = 1
  private readonly loadAddon: () => Promise<TerminalRendererAddon>
  private readonly onStateChange: (state: TerminalRendererState) => void
  private readonly scheduleRefresh: (refresh: () => void) => void

  constructor(options: TerminalRendererControllerOptions = {}) {
    this.loadAddon = options.loadAddon ?? loadWebglAddon
    this.onStateChange = options.onStateChange ?? (() => undefined)
    this.scheduleRefresh = options.scheduleRefresh ?? scheduleRendererRefresh
  }

  get state(): TerminalRendererState {
    return this.currentState
  }

  get needsPromotion(): boolean {
    return this.promotionPending
  }

  get hasProvisionalGrid(): boolean {
    return !!this.reserveBeforePromotion && !this.inlineImages
  }

  releaseBackgroundGraphics(reserveBeforePromotion: () => void): boolean {
    if (this.isDisposed || this.currentState !== 'webgl') return false
    this.reserveBeforePromotion = reserveBeforePromotion
    this.fallBackToDom()
    return true
  }

  // The DOM renderer is already usable. Only request acceleration if the
  // user stays here. The window scheduler still decides when to run it.
  resumeGraphics(notify: () => void): void {
    if (!this.hasProvisionalGrid || this.isDisposed) return
    this.cancelPromotion()
    this.requestPromotion = () => {
      this.promotionPending = true
      notify()
    }
    this.resumeTimer = setTimeout(this.requestPromotion, 300)
  }

  cancelPromotion(): void {
    clearTimeout(this.resumeTimer)
    this.resumeAfterPaint?.dispose()
    this.resumeAfterPaint = undefined
    this.requestPromotion = undefined
    this.promotionPending = false
    if (this.reserveBeforePromotion) this.activationId++
  }

  refreshRasterAlignment(): void {
    if (!this.isDisposed) this.addon?.refreshRasterAlignment?.()
  }

  setRasterScale(scale: TerminalRasterScale): void {
    if (this.isDisposed || scale === this.rasterScale) return
    this.addon?.setRasterScale(scale)
    this.rasterScale = scale
  }

  activateXterm(terminal: Terminal): Promise<void> {
    // DEC 2026 deliberately suppresses redraws. Keep the last complete DOM
    // frame until xterm commits the update, then rejoin the scheduler.
    if (this.requestPromotion && terminal.modes.synchronizedOutputMode) {
      this.promotionPending = false
      this.resumeAfterPaint ??= terminal.onRender(() => {
        this.resumeAfterPaint?.dispose()
        this.resumeAfterPaint = undefined
        this.requestPromotion?.()
      })
      return Promise.resolve()
    }
    return this.activate({
      element: terminal.element,
      get rows() {
        return terminal.rows
      },
      loadAddon: (addon) =>
        terminal.loadAddon(addon as unknown as Parameters<Terminal['loadAddon']>[0]),
      refresh: (start, end) => terminal.refresh(start, end),
      repaintNow: () =>
        (terminal as RedrawTerminal)._core?._renderService?.refreshRows(
          0,
          terminal.rows - 1,
          true,
          true
        )
    })
  }

  async activate(terminal: TerminalRendererHost): Promise<void> {
    this.promotionPending = false
    this.requestPromotion = undefined
    if (this.isDisposed || this.addon || this.inlineImages) return
    const activationId = ++this.activationId

    try {
      const addon = await this.loadAddon()
      if (this.isDisposed || activationId !== this.activationId) {
        addon.dispose()
        return
      }

      try {
        addon.setRasterScale(this.rasterScale)
      } catch {
        addon.dispose()
        return
      }
      const contextLossSubscription = addon.onContextLoss(() => this.fallBackToDom())
      try {
        // Do not evict a working renderer while this promotion can still be
        // cancelled. Reserve and install in the same scheduler turn.
        this.reserveBeforePromotion?.()
        terminal.loadAddon(addon)
      } catch {
        contextLossSubscription.dispose()
        addon.dispose()
        return
      }

      this.terminal = terminal
      this.addon = addon
      this.contextLossSubscription = contextLossSubscription
      this.setState('webgl')
      if (this.reserveBeforePromotion) terminal.repaintNow?.()
    } catch {
      // The built-in DOM renderer remains authoritative when WebGL is unavailable.
    } finally {
      if (activationId === this.activationId) this.reserveBeforePromotion = undefined
    }
  }

  dispose(terminal?: IDisposable): void {
    if (this.isDisposed) return
    this.isDisposed = true
    this.cancelPromotion()
    this.reserveBeforePromotion = undefined
    this.activationId += 1
    // xterm owns installed addons. Disposing the addon first rebuilds a DOM
    // renderer even when the entire terminal is about to disappear.
    this.releaseRenderer(terminal)
    this.terminal = null
  }

  private releaseRenderer(owner: IDisposable | null = this.addon): void {
    if (!owner) return
    this.contextLossSubscription?.dispose()
    this.contextLossSubscription = null
    const canvases = this.terminal?.element?.querySelectorAll('canvas')
    owner.dispose()
    this.addon = null
    // Removing a canvas does not return its WebGL slot until GC. Release only
    // canvases removed by this addon, after its own loss handlers are gone.
    for (const canvas of canvases ?? []) {
      if (canvas.parentNode) continue
      const context = canvas.getContext('webgl2')
      if (context && !context.isContextLost()) {
        context.getExtension('WEBGL_lose_context')?.loseContext()
      }
    }
  }

  // A WebGL canvas cannot move individual text rows. Use xterm's DOM renderer
  // for this surface once an inline image needs independent row positions.
  useDomForImages(): void {
    if (this.inlineImages) return
    this.inlineImages = true
    this.cancelPromotion()
    this.reserveBeforePromotion = undefined
    this.activationId++
    this.fallBackToDom()
  }

  private fallBackToDom(): void {
    if (this.isDisposed || this.currentState !== 'webgl') return
    const terminal = this.terminal
    this.releaseRenderer()
    this.terminal = null
    this.setState('dom')
    if (!terminal) return
    // Preview layout runs on render. Fill the replacement DOM rows in that
    // same frame, before a live terminal can expose a blank screen.
    if (this.inlineImages) terminal.repaintNow?.()
    terminal.refresh(0, Math.max(0, terminal.rows - 1))
    this.scheduleRefresh(() => {
      if (!this.isDisposed && this.currentState === 'dom') {
        terminal.refresh(0, Math.max(0, terminal.rows - 1))
      }
    })
  }

  private setState(state: TerminalRendererState): void {
    if (this.currentState === state) return
    this.currentState = state
    this.onStateChange(state)
  }
}

function scheduleRendererRefresh(refresh: () => void): void {
  if (typeof requestAnimationFrame !== 'function') {
    setTimeout(refresh, 0)
    return
  }

  requestAnimationFrame(() => requestAnimationFrame(refresh))
}

// Re-entering the dynamic loader can push activation past the idle turn.
// Cache only the successfully loaded code, never a renderer or its context.
let WebglRenderer: typeof WebglAddon | undefined
async function loadWebglAddon(): Promise<TerminalRendererAddon> {
  WebglRenderer ??= (await import('@xterm/addon-webgl')).WebglAddon
  return new WebglRenderer()
}
