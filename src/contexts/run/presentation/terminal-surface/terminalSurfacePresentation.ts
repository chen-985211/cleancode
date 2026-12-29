import type { IBuffer, IDisposable, Terminal } from '@xterm/xterm'

/** A normal-buffer reading position. An absent line follows live output. */
export interface TerminalScrollBookmark {
  topLine?: number
  anchor?: readonly [number, number]
}

// Two adjacent rows distinguish repeated headings without keeping terminal text in the shell.
function rowFingerprint(buffer: IBuffer, row: number): number {
  const text = buffer.getLine(row)?.translateToString(true) ?? ''
  let value = 0
  for (let i = 0; i < text.length; i++) value = (Math.imul(value, 31) + text.charCodeAt(i)) | 0
  return value
}

function readingLine(buffer: IBuffer, bookmark: TerminalScrollBookmark): number {
  const start = Math.min(buffer.baseY, bookmark.topLine ?? buffer.baseY)
  if (!bookmark.anchor) return start
  const [first, next] = bookmark.anchor
  // Appending output can only move a surviving row towards the top of the bounded history.
  for (let i = start; i >= 0; i--) {
    if (rowFingerprint(buffer, i) === first && rowFingerprint(buffer, i + 1) === next) return i
  }
  return start
}

/** Owns the boundary between a restored buffer and its first visible frame. */
export class TerminalSurfacePresentation {
  private host: HTMLElement | null = null
  private bookmark?: TerminalScrollBookmark
  private renderSubscription: IDisposable | null = null
  private frame: number | null = null
  private revision = 0
  private ready = false
  private resuming = false
  private pendingGrid: { readonly cols: number; readonly rows: number } | null = null

  constructor(private readonly terminal: Terminal) {}

  attach(host: HTMLElement, resume = false, bookmark?: TerminalScrollBookmark): void {
    this.host = host
    this.bookmark = bookmark
    this.resuming = resume
    if (resume && this.ready) this.reveal(host)
    else this.conceal()
  }

  restoreScroll(previousBottomOffset: number | null): void {
    const buffer = this.terminal.buffer.active
    if (
      previousBottomOffset === null &&
      buffer.type === 'normal' &&
      this.bookmark?.topLine !== undefined
    ) {
      this.terminal.scrollToLine(readingLine(buffer, this.bookmark))
    } else if (previousBottomOffset && previousBottomOffset > 0) {
      this.terminal.scrollToLine(Math.max(0, buffer.baseY - previousBottomOffset))
    } else this.terminal.scrollToBottom()
  }

  conceal(): void {
    this.cancel()
    this.ready = false
    if (this.host) {
      this.host.dataset.terminalContentReady = 'false'
      this.host.setAttribute('aria-busy', 'true')
    }
    // Opacity preserves measurement and xterm's rendering while suppressing replay frames.
    if (this.terminal.element) {
      this.terminal.element.style.opacity = '0'
      this.terminal.element.setAttribute('aria-hidden', 'true')
    }
  }

  present(canPresent: () => boolean): void {
    if (!this.host || this.ready || !canPresent()) return
    const { cols, rows } = this.terminal
    if (
      this.renderSubscription &&
      this.pendingGrid?.cols === cols &&
      this.pendingGrid.rows === rows
    )
      return
    this.cancel()
    const revision = this.revision
    const host = this.host
    this.pendingGrid = { cols, rows }
    this.renderSubscription = this.terminal.onRender(({ start, end }) => {
      if (start > 0 || end < rows - 1 || this.frame !== null) return
      const reveal = () => {
        this.frame = null
        if (revision !== this.revision || this.host !== host || !canPresent()) return
        if (this.terminal.cols !== cols || this.terminal.rows !== rows) {
          this.cancel()
          this.present(canPresent)
          return
        }
        this.renderSubscription?.dispose()
        this.renderSubscription = null
        this.ready = true
        this.reveal(host)
      }
      if (this.resuming) reveal()
      else this.frame = window.requestAnimationFrame(reveal)
    })
    this.terminal.refresh(0, rows - 1)
  }

  detach(preserve = false): void {
    if (this.bookmark && this.ready) {
      const buffer = this.terminal.buffer.active
      if (buffer.type === 'normal' && buffer.viewportY < buffer.baseY) {
        this.bookmark.topLine = buffer.viewportY
        this.bookmark.anchor = [
          rowFingerprint(buffer, buffer.viewportY),
          rowFingerprint(buffer, buffer.viewportY + 1)
        ]
      } else {
        delete this.bookmark.topLine
        delete this.bookmark.anchor
      }
    }
    this.bookmark = undefined
    if (preserve) this.cancel()
    else this.conceal()
    this.host = null
  }

  private reveal(host: HTMLElement): void {
    if (this.terminal.element) {
      this.terminal.element.style.opacity = ''
      this.terminal.element.removeAttribute('aria-hidden')
    }
    host.dataset.terminalContentReady = 'true'
    host.setAttribute('aria-busy', 'false')
  }

  private cancel(): void {
    this.pendingGrid = null
    this.revision += 1
    this.renderSubscription?.dispose()
    this.renderSubscription = null
    if (this.frame !== null) window.cancelAnimationFrame(this.frame)
    this.frame = null
  }
}
