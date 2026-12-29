import type { WebglAddon } from '@xterm/addon-webgl'
import type { IDisposable } from '@xterm/xterm'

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

  refreshRasterAlignment(): void {
    if (!this.isDisposed) this.addon?.refreshRasterAlignment?.()
  }

  setRasterScale(scale: TerminalRasterScale): void {
    if (this.isDisposed || scale === this.rasterScale) return
    this.addon?.setRasterScale(scale)
    this.rasterScale = scale
  }

  async activate(terminal: TerminalRendererHost): Promise<void> {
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
    } catch {
      // The built-in DOM renderer remains authoritative when WebGL is unavailable.
    }
  }

  dispose(terminal?: IDisposable): void {
    if (this.isDisposed) return
    this.isDisposed = true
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
