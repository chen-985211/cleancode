import type { IDisposable, Terminal } from '@xterm/xterm'
import type { TerminalSourceTheme } from '../../domain/aggregates/TerminalSession'
import {
  createTerminalColorProjection,
  readTerminalSourceTheme,
  type TerminalColorPair
} from './terminalTheme'

/** Commit the surrounding terminal chrome with the palette of the last complete xterm frame. */
export class TerminalProjectionFrames {
  private root?: HTMLElement
  private wrapper?: HTMLElement
  private observer?: MutationObserver
  private render?: IDisposable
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
    this.update()
    this.observer = new MutationObserver(() => this.update())
    this.observer.observe(this.root, { attributes: true, attributeFilter: ['data-theme'] })
  }

  /** Retain the last painted theme across a workspace move, including during DEC 2026. */
  moveTo(host: HTMLElement): void {
    if (!this.wrapper || this.wrapper === host) return
    const painted = this.wrapper.dataset.terminalProjected
    delete this.wrapper.dataset.terminalProjected
    this.wrapper = host
    if (painted === undefined) delete host.dataset.terminalProjected
    else host.dataset.terminalProjected = painted
  }

  setColorPairs(pairs?: readonly TerminalColorPair[]): void {
    if (pairs === this.pairs) return
    this.pairs = pairs
    this.update()
  }

  private update(): void {
    if (!this.root) return
    const display = readTerminalSourceTheme(this.root)
    const mismatch = display !== this.source
    const changedTheme = mismatch !== Boolean(this.terminal.options.colorProjection)
    this.render?.dispose()
    if (this.wrapper) {
      this.render = this.terminal.onRender(({ start, end }) => {
        if (start !== 0 || end < this.terminal.rows - 1) return
        if (this.wrapper) this.wrapper.dataset.terminalProjected = String(mismatch)
        this.render?.dispose()
        this.render = undefined
      })
    }
    this.terminal.options.colorProjection = createTerminalColorProjection(
      this.source,
      display,
      this.pairs
    )
    if (changedTheme) this.refreshSearch()
    this.terminal.refresh(0, this.terminal.rows - 1)
  }

  detach(): void {
    this.observer?.disconnect()
    this.render?.dispose()
    this.observer = undefined
    this.render = undefined
    if (this.wrapper) delete this.wrapper.dataset.terminalProjected
    this.wrapper = undefined
    this.root = undefined
    this.terminal.options.colorProjection = null
  }
}
