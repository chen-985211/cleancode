import type { Terminal } from '@xterm/xterm'
import type { TerminalSourceTheme } from '../../domain/aggregates/TerminalSession'
import {
  createTerminalColorProjection,
  readTerminalSourceTheme,
  type TerminalColorPair
} from './terminalTheme'

/** Keep the terminal chrome and search decorations on the palette xterm is painting. */
export class TerminalProjectionFrames {
  private root?: HTMLElement
  private wrapper?: HTMLElement
  private observer?: MutationObserver
  private paintedProjection?: boolean
  private paintedBackground?: string
  private pairs?: readonly TerminalColorPair[]

  constructor(
    private readonly terminal: Terminal,
    private readonly source: TerminalSourceTheme,
    private readonly refreshSearch: () => void
  ) {}

  attach(viewport: HTMLElement): void {
    const root = viewport.ownerDocument.documentElement
    const parent = viewport.parentElement
    const wrapper = parent?.matches(
      `.terminal-theme-projection[data-terminal-source-theme="${this.source}"]`
    )
      ? parent
      : undefined
    if (wrapper && this.wrapper && this.root === root) {
      this.moveTo(wrapper)
      return
    }
    this.detach()
    this.root = root
    this.wrapper = wrapper
    this.terminal.options.onWillPaintColors = this.paintColors
    this.update()
    this.observer = new MutationObserver(() => this.update())
    this.observer.observe(this.root, { attributes: true, attributeFilter: ['data-theme'] })
  }

  /** Retain the last painted theme across a workspace move, including during DEC 2026. */
  moveTo(host: HTMLElement): void {
    if (!this.wrapper || this.wrapper === host) return
    delete this.wrapper.dataset.terminalProjected
    this.wrapper.style.removeProperty('--cc-terminal-background')
    this.wrapper = host
    if (this.paintedProjection !== undefined)
      host.dataset.terminalProjected = String(this.paintedProjection)
    if (this.paintedBackground !== undefined)
      host.style.setProperty('--cc-terminal-background', this.paintedBackground)
  }

  setColorPairs(pairs?: readonly TerminalColorPair[]): void {
    if (pairs === this.pairs) return
    this.pairs = pairs
    this.update()
  }

  private update(): void {
    if (!this.root) return
    const display = readTerminalSourceTheme(this.root)
    this.terminal.options.colorProjection = createTerminalColorProjection(
      this.source,
      display,
      this.pairs
    )
    this.terminal.refresh(0, this.terminal.rows - 1)
  }

  private readonly paintColors = (projected: boolean, background: string): void => {
    if (this.paintedBackground !== background) {
      this.paintedBackground = background
      this.wrapper?.style.setProperty('--cc-terminal-background', background)
    }
    if (this.paintedProjection !== projected) {
      this.paintedProjection = projected
      if (this.wrapper) this.wrapper.dataset.terminalProjected = String(projected)
      this.refreshSearch()
    }
  }

  detach(): void {
    this.observer?.disconnect()
    this.observer = undefined
    if (this.wrapper) {
      delete this.wrapper.dataset.terminalProjected
      this.wrapper.style.removeProperty('--cc-terminal-background')
    }
    this.paintedProjection = undefined
    this.paintedBackground = undefined
    this.wrapper = undefined
    this.root = undefined
    this.terminal.options.onWillPaintColors = null
    this.terminal.options.colorProjection = null
  }
}
