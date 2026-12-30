import { watchSelection } from './inputPreferences'
import { displayOptions, watchTerminalDisplay } from './terminalDisplay'
import { TerminalFilePreviews } from './terminalFilePreviews'
import { TerminalSurfacePresentation } from './terminalSurfacePresentation'
import { createRetainedTerminalHost } from './terminalSurfaceRetention'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal as XTerm, type IDisposable } from '@xterm/xterm'
import type { TerminalSnapshot } from '../../application/dto/TerminalModelSnapshot'
import type { TerminalScrollbackRows } from '../../application/dto/TerminalRuntimeSettings'
import type { SequencedTerminalOutput } from '../../application/ports/TerminalModelPort'
import type { TerminalSourceTheme } from '../../domain/aggregates/TerminalSession'
import type { TerminalDimensions } from '../view-models/TerminalPresentationTypes'
import { installTerminalSelectionCopy } from './terminalSelectionCopy'
import type {
  TerminalRestoreResult,
  TerminalSearchDirection,
  TerminalSearchResults,
  TerminalSurface,
  TerminalSurfaceAttachment,
  TerminalSurfaceRetentionHandlers,
  TerminalSurfaceWorkloadTarget
} from './terminalSurfaceRegistry'
import {
  readSearchDecorations,
  readCanonicalTerminalTheme,
  readTerminalSourceTheme,
  type TerminalColorPair
} from './terminalTheme'
import { TerminalProjectionFrames } from './terminalProjectionFrames'
import { TerminalRendererController } from './terminalRendererController'
import { createTerminalFileLinkProvider, hasOpenModifier } from './terminalFileLinks'
import { TerminalXtermRasterTarget } from './terminalXtermRasterTarget'
import {
  hasContiguousSequence,
  measureTerminalOutput,
  takeTerminalOutputBatch,
  type MeasuredTerminalOutput
} from './terminalWorkloadScheduler'
const terminalSurfaceScrollbackRows = 1000
const terminalPendingOutputLimitBytes = 1024 * 1024
export function createTerminalXtermSurface(
  terminalSourceTheme: TerminalSourceTheme = readTerminalSourceTheme()
): TerminalSurface {
  return new XtermTerminalSurface(terminalSourceTheme)
}
class XtermTerminalSurface implements TerminalSurface {
  private readonly projectionFrames: TerminalProjectionFrames
  private readonly terminal: XTerm
  private previews?: TerminalFilePreviews
  private readonly presentation: TerminalSurfacePresentation
  private restoreRevision = 0
  private readonly fitAddon = new FitAddon()
  private readonly searchAddon = new SearchAddon({ highlightLimit: 1000 })
  private readonly unicodeAddon = new Unicode11Addon()
  private readonly webLinksAddon = new WebLinksAddon((event, target) => {
    this.activateDetectedLink(event, target)
  })
  private readonly rendererController = new TerminalRendererController({
    onStateChange: (state) => {
      if (this.element) this.element.dataset.terminalRenderer = state
      this.requestFitAndReportDimensions()
    }
  })
  private readonly xtermRasterTarget = new TerminalXtermRasterTarget(
    (scale) => this.rendererController.setRasterScale(scale),
    () => this.rendererController.refreshRasterAlignment()
  )
  readonly rasterTarget = this.xtermRasterTarget.target
  readonly workloadTarget: TerminalSurfaceWorkloadTarget = {
    blocksFirstPaint: () => this.expectedSequence < this.presentationSequence,
    drainOutput: (maximumBatchBytes) => this.drainOutput(maximumBatchBytes),
    // Only output through the captured sequence competes for a first-paint turn.
    // The actual host stays hidden and cannot take focus or a visible raster slot.
    getOutputPriority: () =>
      this.presentation.awaitingReturn && this.expectedSequence < this.presentationSequence
        ? 'visible'
        : this.xtermRasterTarget.target.getRasterPriority(),
    hasPendingInitialization: () => this.hasPendingRendererInitialization(),
    hasPendingOutput: (maximumBatchBytes) => this.hasPendingOutput(maximumBatchBytes),
    onNonCriticalWorkChange: (listener) => subscribe(this.nonCriticalWorkListeners, listener),
    onOutputPendingChange: (listener) => subscribe(this.pendingOutputListeners, listener),
    onOutputPriorityChange: (listener) =>
      this.xtermRasterTarget.target.onRasterPriorityChange?.(listener) ?? (() => undefined),
    onTerminalInput: (listener) => subscribe(this.terminalInputListeners, listener),
    runInitialization: () => this.activateRenderer()
  }
  private readonly pendingOutputs: MeasuredTerminalOutput[] = []
  private readonly replayWaiters = new Set<() => void>()
  private readonly nonCriticalWorkListeners = new Set<() => void>()
  private readonly outputSettledListeners = new Set<() => void>()
  private readonly pendingOutputListeners = new Set<() => void>()
  private readonly terminalInputListeners = new Set<() => void>()
  private element: HTMLDivElement | null = null
  private retainedHost: HTMLDivElement | null = null
  private resizeObserver: ResizeObserver | null = null
  private selectionCopy?: ReturnType<typeof watchSelection>
  private stopDisplay?: () => void
  private dataSubscription: IDisposable | null = null
  private searchSubscription: IDisposable | null = null
  private fileLinkProviderSubscription: IDisposable | null = null
  private pendingFitAnimationFrame: number | null = null
  private lastReportedDimensions: TerminalDimensions | null = null
  private restoreAfterRendererReady = false
  private isResizeSuspended = false
  private hasDeferredResizeFit = false
  private isOpened = false
  private isRendererActivationStarted = false
  private isRendererActivationSettled = false
  private isDisposed = false
  private isRestoring = true
  private isWriteInFlight = false
  private lastPublishedHasPendingOutput = false
  private lastPublishedIsOutputSettled = false
  private hasSnapshot = false
  private restoredScreen: { readonly sequence: number; readonly content: string } | null = null
  private restoreRequired = false
  private presentationSequence = 0
  private expectedSequence = 0
  private lastQueuedSequence = 0
  private pendingOutputBytes = 0
  private onDimensionsChange: (dimensions: TerminalDimensions) => void = () => undefined
  private onInput: (input: string) => void = () => undefined
  private onOpenLink: (target: string) => void = () => undefined
  private onOpenSearch: () => void = () => undefined
  private onRestoreRequired: () => void = () => undefined
  private onSearchResultsChange: (results: TerminalSearchResults) => void = () => undefined
  private searchQuery = ''
  constructor(private readonly terminalSourceTheme: TerminalSourceTheme) {
    this.terminal = new XTerm({
      allowProposedApi: true,
      convertEol: true,
      ...displayOptions(),
      fontWeight: 600,
      linkHandler: {
        activate: (_event, target) => this.onOpenLink(target)
      },
      macOptionClickForcesSelection: true,
      rows: 9,
      scrollback: terminalSurfaceScrollbackRows,
      theme: readCanonicalTerminalTheme(terminalSourceTheme)
    })
    this.projectionFrames = new TerminalProjectionFrames(this.terminal, terminalSourceTheme, () => {
      if (this.searchQuery)
        this.searchAddon.refreshDecorations(readSearchDecorations(this.terminal.element))
    })
    this.presentation = new TerminalSurfacePresentation(this.terminal)
    this.terminal.loadAddon(this.fitAddon)
    this.terminal.loadAddon(this.searchAddon)
    this.terminal.loadAddon(this.unicodeAddon)
    this.terminal.loadAddon(this.webLinksAddon)
    this.terminal.unicode.activeVersion = '11'
    for (const code of [10, 11])
      this.terminal.parser.registerOscHandler(code, (data) => data === '?')
    this.fileLinkProviderSubscription = this.terminal.registerLinkProvider(
      createTerminalFileLinkProvider(
        this.terminal,
        (target) => this.onOpenLink(target),
        (target, event, range) => this.previews?.hover(target, event, range),
        () => this.previews?.leave(),
        () => this.previews?.links
      )
    )
  }
  private activateDetectedLink(event: MouseEvent, target: string): void {
    if (hasOpenModifier(event)) this.onOpenLink(target)
  }
  attach(attachment: TerminalSurfaceAttachment): void {
    if (this.isDisposed) return
    if (this.element && this.element !== attachment.element) this.detach(this.element)
    this.restoreRevision += 1
    Object.assign(this.terminal.options, displayOptions())
    const resume = Boolean(
      attachment.resume && this.retainedHost && this.hasSnapshot && !this.isRestoring
    )
    this.isRestoring = !resume
    this.restoreAfterRendererReady = Boolean(attachment.restoreAfterRendererReady)
    this.presentationSequence = this.lastQueuedSequence
    const prepared = resume && this.presentation.prepared
    const { element, scrollBookmark, onPresented } = attachment
    this.presentation.attach(element, resume, scrollBookmark, onPresented)
    this.element = attachment.element
    if (!resume) this.xtermRasterTarget.attach(attachment.element)
    this.element.dataset.terminalRenderer = this.rendererController.state
    this.element.dataset.terminalRendererReady = String(this.isRendererActivationSettled)
    this.element.dataset.terminalSourceTheme = this.terminalSourceTheme
    this.onDimensionsChange = attachment.onDimensionsChange
    this.onInput = attachment.onInput
    this.onOpenLink = attachment.onOpenLink
    this.onOpenSearch = attachment.onOpenSearch
    this.onRestoreRequired = attachment.onRestoreRequired
    this.onSearchResultsChange = attachment.onSearchResultsChange
    this.isResizeSuspended = attachment.isResizeSuspended
    attachment.element.addEventListener('pointerdown', this.focus, true)
    if (!this.isOpened) {
      this.terminal.open(attachment.element)
      installTerminalSelectionCopy(this.terminal, { onOpenSearch: () => this.onOpenSearch() })
      this.dataSubscription = this.terminal.onData((input) => {
        if (this.element) for (const listener of this.terminalInputListeners) listener()
        this.onInput(input)
      })
      this.searchSubscription = this.searchAddon.onDidChangeResults((results) => {
        // Search selects the hit before reporting results, including on output and resize.
        this.selectionCopy?.cancel()
        this.onSearchResultsChange(results)
      })
      this.isOpened = true
      this.notifyNonCriticalWorkChange()
    } else if (this.terminal.element?.parentElement !== attachment.element) {
      // The idle measurement surface is adopted by its first run without reopening xterm.
      if (this.terminal.element) attachment.element.append(this.terminal.element)
    }
    this.previews?.dispose()
    const enableRows = () => this.rendererController.useDomForImages()
    this.previews = attachment.preview
      ? new TerminalFilePreviews(
          this.terminal,
          attachment.preview,
          enableRows,
          scrollBookmark?.previews
        )
      : undefined
    this.projectionFrames.attach(attachment.element)
    this.retainedHost?.remove()
    this.retainedHost = null
    this.rendererController.resumeGraphics(() => this.notifyNonCriticalWorkChange())
    if (!resume || (!prepared && !this.isOutputSettled())) this.presentation.conceal()
    if (!resume) this.fitAndReportDimensions()
    this.stopDisplay?.()
    this.selectionCopy?.dispose()
    this.selectionCopy = watchSelection(this.terminal)
    this.stopDisplay = watchTerminalDisplay(this.terminal, this.requestFitAndReportDimensions)
    const observer = new ResizeObserver(this.requestFitAndReportDimensions)
    this.resizeObserver = observer
    observer.observe(attachment.element)
    if (!resume) return
    // Move all retained viewports first. Measure once the commit is complete, before paint.
    queueMicrotask(() => {
      if (this.resizeObserver !== observer) return
      this.xtermRasterTarget.attach(attachment.element)
      this.fitAndReportDimensions()
      this.previews?.restore()
      this.terminal.refresh(0, this.terminal.rows - 1)
    })
  }
  detach(element: HTMLDivElement, size?: { width: number; height: number }): void {
    const preserve = !!size
    if (this.element !== element) return
    this.rendererController.cancelPromotion()
    this.restoreRevision += 1
    this.presentation.detach(preserve, size, this.previews?.bookmark())
    this.previews?.dispose()
    this.previews = undefined
    if (this.pendingFitAnimationFrame !== null) {
      window.cancelAnimationFrame(this.pendingFitAnimationFrame)
      this.pendingFitAnimationFrame = null
    }
    element.removeEventListener('pointerdown', this.focus, true)
    this.stopDisplay?.()
    this.stopDisplay = undefined
    this.selectionCopy?.dispose()
    this.selectionCopy = undefined
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    if (!preserve) this.projectionFrames.detach()
    this.xtermRasterTarget.detach(element, preserve)
    if (!preserve) this.terminal.element?.remove()
    this.element = null
    this.resumeReplay()
  }
  setColorPairs(pairs?: readonly TerminalColorPair[]): void {
    this.projectionFrames.setColorPairs(pairs)
  }
  readonly focus = (): void => {
    if (this.element) this.terminal.focus()
  }
  clearSearch(): void {
    if (this.searchQuery && this.terminal.hasSelection()) this.terminal.clearSelection()
    this.previews?.showSearchMatch(false)
    this.searchQuery = ''
    this.searchAddon.clearDecorations()
    this.onSearchResultsChange({ resultCount: 0, resultIndex: 0 })
  }
  find(query: string, direction: TerminalSearchDirection): void {
    if (!query) {
      this.clearSearch()
      return
    }
    this.searchQuery = query

    const decorations = readSearchDecorations(this.terminal.element)
    const options = { decorations, incremental: direction === 'incremental' }
    if (direction === 'previous') this.searchAddon.findPrevious(query, options)
    else this.searchAddon.findNext(query, options)
    this.previews?.showSearchMatch(true)
  }

  getDiagnostics() {
    return {
      pendingOutputBytes: this.pendingOutputBytes,
      scrollbackCells: this.terminal.buffer.normal.length * this.terminal.cols,
      awaitingAcceleration: !this.isRendererActivationSettled,
      rendererState: this.rendererController.state
    }
  }

  isBracketedPasteMode(): boolean {
    return this.terminal.modes.bracketedPasteMode
  }
  get dimensions(): TerminalDimensions {
    return { columns: this.terminal.cols, rows: this.terminal.rows }
  }

  getTextBeforeCursor(maximumLength = 128): string {
    return this.presentation.getTextBeforeCursor(maximumLength)
  }
  prepareReturn(signal: AbortSignal): Promise<void> | undefined {
    if (!this.retainedHost || signal.aborted) return
    this.presentationSequence = this.lastQueuedSequence
    const ready = this.presentation.prepareReturn(this.retainedHost, signal, this.isOutputSettled())
    if (ready) {
      this.presentRestoredContent()
      this.notifyNonCriticalWorkChange()
    }
    return ready
  }
  isOutputSettled(): boolean {
    return (
      this.isDisposed ||
      (!this.isRestoring && !this.isWriteInFlight && this.pendingOutputs.length === 0)
    )
  }

  onOutputSettled(listener: () => void): () => void {
    return subscribe(this.outputSettledListeners, listener)
  }

  async restore(snapshot: TerminalSnapshot): Promise<TerminalRestoreResult> {
    if (this.isDisposed) return 'retry'
    const revision = ++this.restoreRevision
    this.previews?.reset()
    this.presentation.conceal()
    this.isRestoring = true
    this.notifyPendingOutputChange()
    this.notifyOutputSettledChange()
    await this.waitToReplay()
    if (this.isDisposed || revision !== this.restoreRevision) return 'retry'

    const previousBuffer = this.terminal.buffer.active
    const bottomOffset = this.hasSnapshot ? previousBuffer.baseY - previousBuffer.viewportY : null
    const canReuseBuffer =
      this.hasSnapshot &&
      !this.restoreRequired &&
      snapshot.sequence === this.expectedSequence &&
      snapshot.sequence === this.restoredScreen?.sequence &&
      snapshot.content === this.restoredScreen.content &&
      snapshot.dimensions.columns === this.terminal.cols &&
      snapshot.dimensions.rows === this.terminal.rows
    this.terminal.options.scrollback = snapshot.scrollbackRows
    if (!canReuseBuffer) {
      this.terminal.reset()
      // xterm.reset() leaves OSC overrides in place. Rebuild from the pinned palette
      // before replaying this snapshot, including older snapshots with no palette data.
      this.terminal.options.theme = readCanonicalTerminalTheme(this.terminalSourceTheme)
      this.terminal.resize(snapshot.dimensions.columns, snapshot.dimensions.rows)
      await this.writeToTerminal(snapshot.content)
    }
    if (this.isDisposed || revision !== this.restoreRevision) return 'retry'
    this.expectedSequence = snapshot.sequence
    while (this.pendingOutputs[0]?.sequence <= snapshot.sequence) this.pendingOutputs.shift()
    this.recalculatePendingState(snapshot.sequence)

    if (this.restoreRequired || !hasContiguousSequence(this.pendingOutputs, snapshot.sequence)) {
      this.clearPendingOutputs(snapshot.sequence)
      this.restoreRequired = false
      return 'retry'
    }

    this.presentationSequence = this.lastQueuedSequence
    this.restoredScreen = { sequence: snapshot.sequence, content: snapshot.content }
    this.hasSnapshot = true
    this.isRestoring = false
    this.notifyPendingOutputChange()
    this.notifyOutputSettledChange()
    this.fitAndReportDimensions()
    this.presentation.restoreScroll(bottomOffset)
    this.previews?.restore()
    if (this.searchQuery) this.find(this.searchQuery, 'incremental')
    this.presentRestoredContent()
    return 'ready'
  }

  setResizeSuspended(isResizeSuspended: boolean): void {
    const wasResizeSuspended = this.isResizeSuspended
    this.isResizeSuspended = isResizeSuspended
    if (wasResizeSuspended && !isResizeSuspended && this.hasDeferredResizeFit) {
      this.hasDeferredResizeFit = false
      this.requestFitAndReportDimensions()
    }
  }

  setScrollbackRows(rows: TerminalScrollbackRows): void {
    if (!this.isDisposed) this.terminal.options.scrollback = rows
  }

  write(output: SequencedTerminalOutput): void {
    if (this.isDisposed || output.sequence <= this.lastQueuedSequence) return
    if (this.hasSnapshot && output.sequence !== this.lastQueuedSequence + 1) {
      this.requestRestore()
      return
    }
    if (
      !this.hasSnapshot &&
      this.pendingOutputs.length > 0 &&
      output.sequence !== this.lastQueuedSequence + 1
    ) {
      this.restoreRequired = true
      return
    }

    const measuredOutput = measureTerminalOutput(output)
    if (this.pendingOutputBytes + measuredOutput.byteLength > terminalPendingOutputLimitBytes) {
      if (this.hasSnapshot) this.requestRestore()
      else this.restoreRequired = true
      return
    }

    this.pendingOutputs.push(measuredOutput)
    this.pendingOutputBytes += measuredOutput.byteLength
    this.lastQueuedSequence = output.sequence
    this.notifyPendingOutputChange()
    this.notifyOutputSettledChange()
  }

  park(): void {
    this.presentation.detach()
    this.terminal.blur()
    this.terminal.options.cursorBlink = false
    this.onDimensionsChange = () => undefined
    this.onInput = () => undefined
    this.onOpenLink = () => undefined
    this.onOpenSearch = () => undefined
    this.onRestoreRequired = () => undefined
    this.onSearchResultsChange = () => undefined
    this.lastReportedDimensions = null
    this.clearSearch()
  }

  releaseBackgroundGraphics(reserveBeforePromotion: () => void): boolean {
    return (
      !!this.retainedHost &&
      this.rendererController.releaseBackgroundGraphics(reserveBeforePromotion)
    )
  }

  retain(handlers: TerminalSurfaceRetentionHandlers): boolean {
    const element = this.element
    if (!element || !this.hasSnapshot || this.isRestoring || !this.isRendererActivationSettled)
      return false
    const size = this.xtermRasterTarget.sizeForRetention(element)
    const host = createRetainedTerminalHost(element.ownerDocument, size)
    this.retainedHost = host
    this.onInput = handlers.onInput
    this.onRestoreRequired = handlers.onRestoreRequired
    this.onDimensionsChange = () => undefined
    this.onOpenLink = () => undefined
    this.onOpenSearch = () => undefined
    this.onSearchResultsChange = () => undefined
    this.clearSearch()
    this.terminal.blur()
    this.terminal.options.cursorBlink = false
    if (this.terminal.element) host.append(this.terminal.element)
    this.projectionFrames.moveTo(host)
    this.detach(element, size)
    this.lastReportedDimensions = null
    return true
  }

  private presentRestoredContent(): void {
    this.presentation.present(
      () =>
        !this.isDisposed &&
        !this.isRestoring &&
        this.hasSnapshot &&
        this.isRendererActivationSettled &&
        this.expectedSequence >= this.presentationSequence
    )
  }

  dispose(): void {
    if (this.isDisposed) return
    if (this.element) this.detach(this.element)
    else {
      this.projectionFrames.detach()
      this.xtermRasterTarget.detach(null)
    }
    this.isDisposed = true
    this.restoreRevision += 1
    this.presentation.detach()
    this.pendingOutputs.length = 0
    this.pendingOutputBytes = 0
    this.notifyPendingOutputChange()
    this.notifyNonCriticalWorkChange()
    this.resumeReplay()
    this.notifyOutputSettledChange()
    this.dataSubscription?.dispose()
    this.searchSubscription?.dispose()
    this.fileLinkProviderSubscription?.dispose()
    this.rendererController.dispose(this.terminal)
    this.retainedHost?.remove()
    this.retainedHost = null
  }

  private async drainOutput(
    maximumBatchBytes: number | null
  ): Promise<{ bytesWritten: number; durationMs: number } | null> {
    if (!this.hasPendingOutput()) return null
    const firstOutput = this.pendingOutputs[0]
    if (!firstOutput) return null
    const batch = takeTerminalOutputBatch(
      this.pendingOutputs,
      maximumBatchBytes ?? firstOutput.byteLength
    )
    if (!batch) return null

    const consumedOutputs = this.pendingOutputs.splice(0, batch.consumedCount)
    const consumedBytes = consumedOutputs.reduce((total, output) => total + output.byteLength, 0)
    this.pendingOutputBytes = Math.max(0, this.pendingOutputBytes - consumedBytes)
    this.isWriteInFlight = true
    this.notifyPendingOutputChange()
    this.notifyOutputSettledChange()
    const startedAt = performance.now()

    return new Promise((resolve) => {
      this.terminal.write(batch.data, () => {
        const durationMs = Math.max(0, performance.now() - startedAt)
        this.isWriteInFlight = false
        this.expectedSequence = batch.sequence
        this.resumeReplay()
        if (this.pendingOutputs.length === 0 && this.searchQuery) {
          this.find(this.searchQuery, 'incremental')
        }
        this.notifyPendingOutputChange()
        this.notifyOutputSettledChange()
        this.presentRestoredContent()
        resolve({ bytesWritten: batch.byteLength, durationMs })
      })
    })
  }

  private hasPendingOutput(maximumBatchBytes = Infinity): boolean {
    const first = this.pendingOutputs[0]
    return (
      !this.isDisposed &&
      !this.isRestoring &&
      !this.isWriteInFlight &&
      first !== undefined &&
      first.byteLength <= maximumBatchBytes
    )
  }

  private hasPendingRendererInitialization(): boolean {
    return (
      !this.isDisposed &&
      this.isOpened &&
      ((!this.isRendererActivationStarted && !this.isRendererActivationSettled) ||
        this.rendererController.needsPromotion)
    )
  }

  private async activateRenderer(): Promise<boolean> {
    if (!this.hasPendingRendererInitialization()) return false
    this.isRendererActivationStarted = true
    this.notifyNonCriticalWorkChange()
    try {
      await this.rendererController.activateXterm(this.terminal)
      return true
    } finally {
      this.isRendererActivationSettled = true
      this.resumeReplay()
      if (this.element) this.element.dataset.terminalRendererReady = 'true'
      this.notifyNonCriticalWorkChange()
      if (this.restoreAfterRendererReady && !this.isResizeSuspended) this.fitAndReportDimensions()
      else {
        this.requestFitAndReportDimensions()
        this.presentRestoredContent()
      }
    }
  }

  private requestRestore(): void {
    if (this.isRestoring) return
    this.previews?.reset()
    this.presentation.conceal()
    this.isRestoring = true
    this.clearPendingOutputs(this.expectedSequence)
    this.hasSnapshot = false
    this.notifyPendingOutputChange()
    this.notifyOutputSettledChange()
    this.onRestoreRequired()
  }

  private clearPendingOutputs(sequence: number): void {
    this.pendingOutputs.length = 0
    this.pendingOutputBytes = 0
    this.expectedSequence = sequence
    this.lastQueuedSequence = sequence
    this.notifyPendingOutputChange()
  }

  private recalculatePendingState(snapshotSequence: number): void {
    this.pendingOutputBytes = this.pendingOutputs.reduce(
      (total, output) => total + output.byteLength,
      0
    )
    this.lastQueuedSequence = this.pendingOutputs.at(-1)?.sequence ?? snapshotSequence
  }

  private waitToReplay(): Promise<void> {
    // An Agent's provisional DOM renderer would measure the whole viewport just
    // before WebGL replaces it. Let snapshot IPC overlap initialization, not replay.
    const initializing =
      this.restoreAfterRendererReady && this.element && !this.isRendererActivationSettled
    if (!this.isWriteInFlight && !initializing) return Promise.resolve()
    return new Promise((resolve) => this.replayWaiters.add(resolve))
  }

  private resumeReplay(): void {
    if (this.isWriteInFlight && !this.isDisposed) return
    for (const resolve of this.replayWaiters) resolve()
    this.replayWaiters.clear()
  }

  private writeToTerminal(output: string): Promise<void> {
    return new Promise((resolve) => this.terminal.write(output, resolve))
  }

  private notifyPendingOutputChange(): void {
    const hasPendingOutput = this.hasPendingOutput()
    if (hasPendingOutput === this.lastPublishedHasPendingOutput) return
    this.lastPublishedHasPendingOutput = hasPendingOutput
    for (const listener of this.pendingOutputListeners) listener()
  }

  private notifyOutputSettledChange(): void {
    const isOutputSettled = this.isOutputSettled()
    if (isOutputSettled === this.lastPublishedIsOutputSettled) return
    this.lastPublishedIsOutputSettled = isOutputSettled
    if (!isOutputSettled) return
    for (const listener of this.outputSettledListeners) listener()
  }

  private notifyNonCriticalWorkChange(): void {
    for (const listener of this.nonCriticalWorkListeners) listener()
  }

  private readonly requestFitAndReportDimensions = (): void => {
    if (!this.element) return
    if (this.isResizeSuspended) {
      this.hasDeferredResizeFit = true
      return
    }
    if (this.pendingFitAnimationFrame !== null) return

    this.pendingFitAnimationFrame = window.requestAnimationFrame(() => {
      this.pendingFitAnimationFrame = null
      this.fitAndReportDimensions()
    })
  }

  private fitAndReportDimensions(): void {
    if (!this.element) return
    // A provisional DOM grid can force a live TUI to redraw before WebGL takes over.
    if (this.restoreAfterRendererReady && (!this.isRendererActivationSettled || this.isRestoring))
      return
    const { cols, rows } = this.terminal
    if (!this.rendererController.hasProvisionalGrid) this.fitAddon.fit()
    if (cols !== this.terminal.cols || rows !== this.terminal.rows) this.presentation.conceal()
    this.presentRestoredContent()
    const dimensions = this.dimensions
    if (
      dimensions.columns <= 0 ||
      dimensions.rows <= 0 ||
      (this.lastReportedDimensions?.columns === dimensions.columns &&
        this.lastReportedDimensions.rows === dimensions.rows)
    ) {
      return
    }
    this.lastReportedDimensions = dimensions
    this.onDimensionsChange(dimensions)
  }
}

function subscribe(listeners: Set<() => void>, listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
