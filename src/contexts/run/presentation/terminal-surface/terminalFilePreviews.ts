import type { Terminal, IDisposable } from '@xterm/xterm'
import { terminalPreviewFormat } from '../../application/services/terminalPreviewFormat'
import { findTerminalFileLinkCandidates, readTerminalLogicalLine } from './terminalFileLinks'
import type { TerminalFilePreviewSource } from './terminalFilePreviewSource'
import { TerminalPreviewLayout, type InlinePicture } from './terminalPreviewLayout'
import { renderCodePreview } from './terminalCodePreview'

interface PictureResource {
  url?: string
  picture?: InlinePicture
}

const maxVisibleImages = 8
const maxPendingImages = 2

export class TerminalFilePreviews {
  private readonly pictures = new Map<string, PictureResource>()
  private pending = 0
  private readonly layout: TerminalPreviewLayout
  private readonly subscriptions: IDisposable[]
  private readonly host: HTMLElement
  private bufferType: string
  private panel: HTMLElement | null = null
  private dialog: HTMLDialogElement | null = null
  private timer: number | undefined
  private hoverId = 0
  private disposed = false

  constructor(
    private readonly terminal: Terminal,
    private readonly source: TerminalFilePreviewSource,
    private readonly enableRows: () => void
  ) {
    this.host = terminal.element!
    this.layout = new TerminalPreviewLayout(terminal)
    this.bufferType = terminal.buffer.active.type
    this.subscriptions = [
      terminal.onRender(this.refresh),
      terminal.onScroll(() => this.leave()),
      terminal.onResize(() => this.leave())
    ]
    this.host.addEventListener('mouseleave', this.leave)
  }

  showSearchMatch(active: boolean) {
    this.layout.revealMatch(active ? this.terminal.getSelectionPosition()?.start.y : undefined)
  }

  hover(target: string, event: MouseEvent) {
    this.leave()
    if (terminalPreviewFormat(target)?.kind !== 'code') return
    const revision = this.hoverId
    const rect = this.host.getBoundingClientRect()
    const x = ((event.clientX - rect.left) * this.host.clientWidth) / rect.width
    const y = ((event.clientY - rect.top) * this.host.clientHeight) / rect.height
    this.timer = window.setTimeout(() => {
      void this.showCode(target, revision, x, y).catch(() => undefined)
    }, 280)
  }

  private async showCode(target: string, revision: number, x: number, y: number) {
    const code = await this.source.load(target, 'code')
    if (this.hoverId !== revision || code?.kind !== 'code') return
    const panel = await renderCodePreview(target, code)
    if (this.hoverId !== revision) return
    document.addEventListener('keydown', this.keydown, true)
    this.panel = panel
    this.host.append(panel)
    const top = Math.max(0, y - 16)
    const bottom = Math.max(0, this.host.clientHeight - y - 16)
    const available = Math.max(top, bottom)
    // Keep complete lines on either side of the requested location in short terminals.
    const rows = Array.from(panel.querySelectorAll<HTMLElement>('div'))
    const current = Math.max(
      0,
      rows.findIndex((row) => row.dataset.current)
    )
    const rowHeight = rows[0]?.offsetHeight ?? 0
    if (rowHeight && panel.offsetHeight > available) {
      const count = Math.max(
        1,
        rows.length - Math.ceil((panel.offsetHeight - available) / rowHeight)
      )
      const first = Math.max(0, Math.min(rows.length - count, current - Math.floor(count / 2)))
      rows.forEach((row, i) => {
        if (i < first || i >= first + count) row.remove()
      })
      if (panel.offsetHeight > available) panel.querySelector('strong')?.remove()
    }
    panel.style.maxHeight = available + 'px'
    panel.style.left =
      Math.max(0, Math.min(x - 16, this.host.clientWidth - panel.offsetWidth - 8)) + 'px'
    const below = bottom >= top || bottom >= panel.offsetHeight
    panel.style.top = (below ? y + 16 : top - panel.offsetHeight) + 'px'
  }

  readonly leave = () => {
    this.hoverId++
    window.clearTimeout(this.timer)
    document.removeEventListener('keydown', this.keydown, true)
    this.panel?.remove()
    this.panel = null
  }

  private readonly keydown = (event: KeyboardEvent) => {
    if (this.panel && event.key === 'Escape' && !event.isComposing) {
      if (event.target instanceof Node && this.host.contains(event.target)) {
        event.preventDefault()
        event.stopPropagation()
      }
      this.leave()
    }
  }

  private readonly refresh = () => {
    if (this.disposed) return
    const { terminal } = this
    const buffer = terminal.buffer.active
    if (this.bufferType !== buffer.type) {
      this.reset()
      this.bufferType = buffer.type
    }
    const first = buffer.viewportY
    const end = first + terminal.rows
    let lastRow = Math.min(terminal.rows - 1, buffer.baseY + buffer.cursorY - first)
    const visible = new Map<string, { row: number; target: string }>()
    for (let i = first; i < end;) {
      const line = readTerminalLogicalLine(terminal, i)
      lastRow = Math.max(lastRow, Math.min(line.lastNonEmpty, end - 1) - first)
      if (/\.(?:png|jpe?g|webp|gif)\b/iu.test(line.text)) {
        for (const { text: target, startIndex } of findTerminalFileLinkCandidates(line.text)) {
          if (terminalPreviewFormat(target)?.kind !== 'image') continue
          // Cursor-addressed TUI redraws can retain wrap flags on subsequent rows.
          const anchor = line.cell(startIndex + target.length - 1)
          if (!anchor || anchor.y <= first || anchor.y > end) continue
          if (visible.size >= maxVisibleImages) visible.delete(visible.keys().next().value!)
          visible.set([anchor.y, anchor.x, target].join(':'), { row: anchor.y - first - 1, target })
        }
      }
      i = Math.max(line.last + 1, i + 1)
    }
    // A command can mention a path before the file exists. A later result at
    // the same path is a new occurrence, including when it replaces an image.
    for (const [key, resource] of this.pictures) {
      if (!visible.has(key)) {
        if (resource.url) URL.revokeObjectURL(resource.url)
        this.pictures.delete(key)
      }
    }
    const rendered: InlinePicture[] = []
    for (const [key, { row, target }] of visible) {
      const resource = this.pictures.get(key)
      if (!resource && this.pending < maxPendingImages) {
        const entry: PictureResource = {}
        this.pictures.set(key, entry)
        void this.loadImage(key, target, row, entry)
      }
      if (resource?.picture) rendered.push({ ...resource.picture, row })
    }
    if (rendered.length) this.enableRows()
    this.layout.show(rendered, lastRow)
  }

  private async loadImage(key: string, target: string, row: number, resource: PictureResource) {
    this.pending++
    try {
      const result = await this.source.load(target, 'image')
      if (this.pictures.get(key) !== resource || result?.kind !== 'image') return
      const blob = new Blob([new Uint8Array(result.bytes)], { type: result.mime })
      resource.url = URL.createObjectURL(blob)
      const image = new Image()
      image.src = resource.url
      await image.decode()
      if (this.pictures.get(key) !== resource) return
      resource.picture = this.picture(target, row, image)
    } catch {
      if (resource.url) URL.revokeObjectURL(resource.url)
    } finally {
      this.pending--
      this.refresh()
    }
  }

  private picture(target: string, row: number, image: HTMLImageElement): InlinePicture {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'terminal-inline-image'
    const thumbnail = image.cloneNode() as HTMLImageElement
    thumbnail.alt = target
    thumbnail.draggable = false
    button.append(thumbnail)
    button.onmousedown = (event) => event.stopPropagation()
    button.onclick = (event) => {
      event.stopPropagation()
      this.zoom(thumbnail)
    }
    return { image, row, button }
  }

  private zoom(image: HTMLImageElement) {
    this.leave()
    this.dialog?.close()
    const dialog = document.createElement('dialog')
    dialog.className = 'terminal-image-viewer'
    dialog.setAttribute('aria-label', image.alt)
    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = '×'
    close.setAttribute('aria-label', this.source.closeLabel)
    dialog.append(image.cloneNode(), close)
    dialog.onclick = () => dialog.close()
    dialog.onclose = () => {
      dialog.remove()
      if (this.dialog !== dialog) return
      this.dialog = null
      if (!this.disposed) this.terminal.focus()
    }
    this.dialog = dialog
    this.host.append(dialog)
    dialog.showModal()
  }

  reset() {
    this.dialog?.close()
    this.dialog = null
    this.leave()
    this.layout.reset()
    for (const entry of this.pictures.values()) if (entry.url) URL.revokeObjectURL(entry.url)
    this.pictures.clear()
  }

  dispose() {
    this.disposed = true
    this.reset()
    this.layout.dispose()
    this.subscriptions.forEach((subscription) => subscription.dispose())
    this.host.removeEventListener('mouseleave', this.leave)
  }
}
