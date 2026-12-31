import type { IBuffer, Terminal } from '@xterm/xterm'

export interface TerminalPreviewBookmark {
  readonly bufferType: IBuffer['type']
  readonly occurrences: ReadonlySet<number>
  readonly manualOffset?: number
}

export interface InlinePicture {
  readonly row: number
  readonly button?: HTMLButtonElement
  readonly image?: HTMLImageElement
}

type GridScreen = HTMLElement & { terminalGridY?: (localY: number) => number }

// xterm keeps exactly the same buffer, columns and rows. Only the presentation
// moves. The input coordinate adapter uses the inverse of these translations.
export class TerminalPreviewLayout {
  private readonly screen: GridScreen
  private readonly observer: MutationObserver
  private offsets: number[] = []
  private rowHeight = 0
  private overflow = 0
  private scrollOffset = 0
  private pictures: InlinePicture[] = []
  private lastRow = 0
  private following = true
  private match?: number

  constructor(
    private readonly terminal: Terminal,
    private readonly onOverflowScroll: () => void
  ) {
    this.screen = terminal.element!.querySelector('.xterm-screen')!
    this.observer = new MutationObserver(() => this.alignOverlays())
    this.screen.addEventListener('wheel', this.wheel, { capture: true, passive: false })
  }

  get manualOffset() {
    return this.following ? undefined : this.scrollOffset
  }

  show(pictures: InlinePicture[], lastRow: number, manualOffset?: number) {
    if (!pictures.length) {
      if (this.pictures.length) this.reset()
      return
    }
    const rows = this.screen.querySelector<HTMLElement>('.xterm-rows')
    if (!rows) return
    if (manualOffset !== undefined) {
      this.following = false
      this.scrollOffset = manualOffset
    }
    if (!this.pictures.length) {
      this.screen.terminalGridY = this.gridY
      for (const layer of this.screen.querySelectorAll(
        '.xterm-selection,.xterm-decoration-container'
      )) {
        this.observer.observe(layer, { childList: true, subtree: true })
      }
    }
    for (const item of this.pictures) {
      if (item.button && !pictures.some((p) => p.button === item.button)) item.button.remove()
    }
    this.pictures = pictures
    this.lastRow = lastRow
    this.render()
  }

  revealMatch(bufferRow?: number) {
    this.match = bufferRow
    if (this.pictures.length) this.render()
  }

  private render() {
    const rows = this.screen.querySelector<HTMLElement>('.xterm-rows')
    const height = this.screen.clientHeight
    if (!rows || !height) return
    this.rowHeight = height / this.terminal.rows
    const width = Math.min(320, Math.max(1, this.screen.clientWidth - 24))
    // A slot depends only on viewport geometry. Queued, decoding and displayed
    // pictures must reserve the same rows even when aspect ratios differ.
    const slot = Math.max(1, Math.min(Math.floor(height * 0.4), Math.round(width / 2)))
    const extra = Array<number>(this.terminal.rows).fill(0)
    const positions = this.pictures.map(({ row, image, button }) => {
      const top = (row + 1) * this.rowHeight + extra[row]! + 5
      extra[row]! += slot + 10
      if (!image || !button) return top
      const h = Math.max(
        1,
        Math.min(slot, Math.round((width * image.naturalHeight) / image.naturalWidth))
      )
      button.style.height = h + 'px'
      button.style.width = width + 'px'
      return top + (slot - h) / 2
    })
    let shift = 0
    this.offsets = extra.map((space) => {
      const previous = shift
      shift += space
      return previous
    })
    this.overflow = Math.max(0, (this.lastRow + 1) * this.rowHeight + shift - height)
    const buffer = this.terminal.buffer.active
    if (buffer.viewportY < buffer.baseY) this.following = false
    else if (buffer.baseY > 0) this.following = true
    this.scrollOffset = this.following ? this.overflow : Math.min(this.scrollOffset, this.overflow)
    // SearchAddon scrolls within the grid. Account for rows obscured only by images.
    if (this.match !== undefined) {
      const row = this.match - buffer.viewportY
      const offset = this.offsets[row]
      if (offset !== undefined) {
        const top = row * this.rowHeight + offset
        this.scrollOffset = Math.max(
          top + this.rowHeight - height,
          Math.min(this.scrollOffset, top)
        )
      }
    }
    this.offsets = this.offsets.map((offset) => offset - this.scrollOffset)
    for (const [i, row] of Array.from(rows.children).entries()) {
      this.shift(row as HTMLElement, i)
    }
    // Decoding can finish out of order. Insert before the next loaded picture
    // without detaching a focused button or changing its reserved position.
    let next: HTMLButtonElement | null = null
    for (let i = this.pictures.length - 1; i >= 0; i--) {
      const { button, row } = this.pictures[i]!
      if (!button) continue
      button.style.top = positions[i]! + this.offsets[row]! + 'px'
      if (button.parentNode !== this.screen) this.screen.insertBefore(button, next)
      next = button
    }
    this.alignOverlays()
  }

  private shift(element: HTMLElement, row: number) {
    const y = this.offsets[row] ?? 0
    element.style.translate = y ? '0 ' + y + 'px' : ''
  }

  private alignOverlays() {
    if (!this.rowHeight) return
    for (const layer of this.screen.querySelectorAll<HTMLElement>(
      '.xterm-selection > div,.xterm-decoration,.xterm-helper-textarea,.composition-view'
    )) {
      this.shift(layer, Math.round(parseFloat(layer.style.top) / this.rowHeight))
    }
  }

  private readonly gridY = (y: number) => {
    // xterm uses the distance past either edge to drive selection auto-scroll.
    if (y < 0 || y >= this.rowHeight * this.offsets.length) return y
    for (let row = this.offsets.length - 1; row >= 0; row--) {
      const value = y - this.offsets[row]!
      if (value >= row * this.rowHeight) return Math.min(value, (row + 1) * this.rowHeight)
    }
    return y
  }

  // Even without any scrollback there can be more visible content than grid
  // space. Consume just that extra range before handing the wheel to xterm.
  private readonly wheel = (event: WheelEvent) => {
    this.match = undefined
    if (
      !this.overflow ||
      event.ctrlKey ||
      !event.deltaY ||
      this.terminal.buffer.active.viewportY !== 0
    )
      return
    const delta = event.deltaY * (event.deltaMode === 0 ? 1 : this.rowHeight)
    const next = Math.min(this.overflow, Math.max(0, this.scrollOffset + delta))
    if (next === this.scrollOffset) return
    event.preventDefault()
    event.stopImmediatePropagation()
    this.onOverflowScroll()
    this.scrollOffset = next
    this.following = next === this.overflow
    this.render()
  }

  reset() {
    this.observer.disconnect()
    delete this.screen.terminalGridY
    this.pictures.forEach((p) => p.button?.remove())
    this.pictures = []
    this.offsets = []
    this.scrollOffset = this.overflow = 0
    this.following = true
    for (const row of this.screen.querySelectorAll<HTMLElement>('.xterm-rows > div'))
      row.style.translate = ''
    this.alignOverlays()
  }
  dispose() {
    this.reset()
    this.screen.removeEventListener('wheel', this.wheel, true)
  }
}
