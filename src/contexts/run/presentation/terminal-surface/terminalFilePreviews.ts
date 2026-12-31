import type { Terminal, IDisposable, IBufferRange } from '@xterm/xterm'
import { terminalPreviewFormat } from '../../application/services/terminalPreviewFormat'
import { readTerminalImages } from './terminalImageLinks'
import type { TerminalImageLink } from './terminalFileLinks'
import type { TerminalFilePreviewSource } from './terminalFilePreviewSource'
import {
  TerminalPreviewLayout,
  type InlinePicture,
  type TerminalPreviewBookmark
} from './terminalPreviewLayout'
import { terminalTextFingerprint } from './terminalSurfacePresentation'
import { renderCodePreview } from './terminalCodePreview'

interface PictureResource {
  state: 'queued' | 'loading' | 'loaded' | 'failed'
  url?: string
  picture?: { image: HTMLImageElement; button: HTMLButtonElement }
}

const maxVisibleImages = 8
const maxPendingImages = 2

function imageKey(target: string, range: IBufferRange) {
  return [range.end.y, range.end.x, target].join(':')
}

export class TerminalFilePreviews {
  links: readonly TerminalImageLink[] = []
  private imageHover?: { key: string; x: number; y: number }
  private readonly pictures = new Map<string, PictureResource>()
  private pending = 0
  private readonly layout: TerminalPreviewLayout
  private readonly subscriptions: IDisposable[]
  private readonly host: HTMLElement
  private bufferType: TerminalPreviewBookmark['bufferType']
  private panel: HTMLElement | null = null
  private dialog: HTMLDialogElement | null = null
  private timer: number | undefined
  private hoverId = 0
  private restoring = true
  private disposed = false

  constructor(
    private readonly terminal: Terminal,
    private readonly source: TerminalFilePreviewSource,
    private readonly enableRows: () => void,
    private previous?: TerminalPreviewBookmark
  ) {
    this.host = terminal.element!
    this.layout = new TerminalPreviewLayout(terminal, this.leave)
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

  hover(target: string, event: MouseEvent, range: IBufferRange) {
    this.leave()
    const format = terminalPreviewFormat(target)
    if (!format) return
    const revision = this.hoverId
    const rect = this.host.getBoundingClientRect()
    const x = ((event.clientX - rect.left) * this.host.clientWidth) / rect.width
    const y = ((event.clientY - rect.top) * this.host.clientHeight) / rect.height
    this.timer = window.setTimeout(() => {
      if (format.kind === 'image') {
        this.imageHover = { key: imageKey(target, range), x, y }
        this.showImage()
      } else void this.showCode(target, revision, x, y).catch(() => undefined)
    }, 280)
  }

  private showImage() {
    if (!this.imageHover || this.panel) return
    const { key, x, y } = this.imageHover
    const picture = this.pictures.get(key)?.picture
    if (!picture) return
    const panel = document.createElement('div')
    panel.className = 'terminal-image-preview'
    panel.setAttribute('role', 'tooltip')
    const image = picture.image.cloneNode() as HTMLImageElement
    image.alt = picture.image.alt
    image.style.maxHeight = Math.max(1, Math.max(y, this.host.clientHeight - y) - 16) + 'px'
    panel.append(image)
    this.positionPanel(panel, x, y)
  }

  private async showCode(target: string, revision: number, x: number, y: number) {
    const code = await this.source.load(target, 'code')
    if (this.hoverId !== revision || code?.kind !== 'code') return
    const panel = await renderCodePreview(target, code)
    if (this.hoverId !== revision) return
    this.positionPanel(panel, x, y)
  }

  private positionPanel(panel: HTMLElement, x: number, y: number) {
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
    this.imageHover = undefined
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

  // Keep only occurrence fingerprints and the reading offset, never paths or pixels.
  bookmark(): TerminalPreviewBookmark | undefined {
    if (this.previous) return this.previous
    if (!this.pictures.size) return
    const occurrences = new Set<number>()
    for (const [key, resource] of this.pictures) {
      if (resource.state !== 'failed') occurrences.add(terminalTextFingerprint(key))
    }
    if (occurrences.size)
      return { bufferType: this.bufferType, occurrences, manualOffset: this.layout.manualOffset }
  }

  restore() {
    this.restoring = false
    const bookmark = this.previous
    this.previous = undefined
    // Request against the restored rows before the first paint. A prompt rejection
    // can stay on WebGL. A known reading position needs its slots immediately.
    if (bookmark?.bufferType === this.terminal.buffer.active.type) this.render(bookmark)
    else this.render(undefined, true)
  }

  private readonly refresh = () => {
    // A replay can render intermediate rows before the reading line is restored.
    if (!this.restoring) this.render()
  }

  private render(bookmark?: TerminalPreviewBookmark, preloadOnly = false) {
    if (this.disposed) return
    const { terminal } = this
    const buffer = terminal.buffer.active
    if (this.bufferType !== buffer.type) {
      this.clear()
      this.bufferType = buffer.type
    }
    const { images, lastRow } = readTerminalImages(terminal)
    this.links = images
    const visible = new Map<string, { row: number; target: string }>()
    for (const { target, range } of images.slice(-maxVisibleImages)) {
      visible.set(imageKey(target, range), { row: range.end.y - buffer.viewportY - 1, target })
    }
    if (this.imageHover && !visible.has(this.imageHover.key)) this.leave()
    // A command can mention a path before the file exists. A later result at
    // the same path is a new occurrence, including when it replaces an image.
    for (const [key, resource] of this.pictures) {
      if (!visible.has(key)) {
        if (resource.url) URL.revokeObjectURL(resource.url)
        this.pictures.delete(key)
      }
    }
    const rendered: InlinePicture[] = []
    let manualOffset: number | undefined
    for (const [key, { row, target }] of visible) {
      let resource = this.pictures.get(key)
      if (!resource) {
        resource = { state: 'queued' }
        this.pictures.set(key, resource)
      }
      if (resource.state === 'queued' && this.pending < maxPendingImages) {
        resource.state = 'loading'
        void this.loadImage(key, target, resource)
      }
      if (preloadOnly || resource.state === 'failed') continue
      if (bookmark?.occurrences.has(terminalTextFingerprint(key)))
        manualOffset = bookmark.manualOffset
      rendered.push({ row, ...resource.picture })
    }
    if (preloadOnly) return
    if (rendered.length) this.enableRows()
    this.layout.show(rendered, lastRow, manualOffset)
    this.showImage()
  }

  private async loadImage(key: string, target: string, resource: PictureResource) {
    this.pending++
    try {
      const result = await this.source.load(target, 'image')
      if (this.pictures.get(key) !== resource || result?.kind !== 'image') return
      const blob = new Blob([new Uint8Array(result.bytes)], { type: result.mime })
      resource.url = URL.createObjectURL(blob)
      const image = new Image()
      image.alt = target
      image.src = resource.url
      await image.decode()
      if (this.pictures.get(key) !== resource) return
      resource.picture = this.picture(target, image)
    } catch {
      if (resource.url) URL.revokeObjectURL(resource.url)
    } finally {
      resource.state = resource.picture ? 'loaded' : 'failed'
      this.pending--
      this.refresh()
    }
  }

  private picture(target: string, image: HTMLImageElement) {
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
    return { image, button }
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
    this.restoring = true
    this.clear()
  }

  private clear() {
    this.dialog?.close()
    this.dialog = null
    this.leave()
    this.links = []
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
