import type { TerminalFilePreviewSource } from './terminalFilePreviewSource'
import type { TerminalScrollBookmark } from './terminalSurfacePresentation'
import type { TerminalSnapshot } from '../../application/dto/TerminalModelSnapshot'
import type { SequencedTerminalOutput } from '../../application/ports/TerminalModelPort'
import type { TerminalScrollbackRows } from '../../application/dto/TerminalRuntimeSettings'
import type { TerminalDimensions } from '../view-models/TerminalPresentationTypes'
import type { TerminalColorPair } from './terminalTheme'
import type { TerminalRendererState } from './terminalRendererController'
import type { TerminalZoomRasterPriority } from './terminalZoomRasterCoordinator'
import type { TerminalRasterScale } from './terminalZoomRasterPolicy'
import type { TerminalWorkloadTarget } from './terminalWorkloadScheduler'

export interface TerminalSurfaceAttachment {
  readonly onPresented?: () => void
  readonly restoreAfterRendererReady?: boolean
  readonly scrollBookmark?: TerminalScrollBookmark
  readonly preview?: TerminalFilePreviewSource
  readonly resume?: boolean
  readonly element: HTMLDivElement
  readonly isResizeSuspended: boolean
  readonly onDimensionsChange: (dimensions: TerminalDimensions) => void
  readonly onInput: (input: string) => void
  readonly onOpenLink: (target: string) => void
  readonly onOpenSearch: () => void
  readonly onRestoreRequired: () => void
  readonly onSearchResultsChange: (results: TerminalSearchResults) => void
}

export interface TerminalSearchResults {
  readonly resultIndex: number
  readonly resultCount: number
}

export type TerminalSearchDirection = 'incremental' | 'next' | 'previous'

export type TerminalRestoreResult = 'ready' | 'retry'

export interface TerminalSurfaceDiagnostics {
  readonly pendingOutputBytes: number
  readonly scrollbackCells?: number
  readonly awaitingAcceleration?: boolean
  readonly rendererState: TerminalRendererState
}

export interface TerminalSurfaceRasterTarget {
  getRasterPriority(): TerminalZoomRasterPriority
  getRasterScale(): TerminalRasterScale
  getRasterCost(scale: TerminalRasterScale): number
  onRasterCostChange?(listener: () => void): () => void
  onRasterPriorityChange?(listener: () => void): () => void
  refreshRasterAlignment?(): void
  setRasterScale(scale: TerminalRasterScale): void
}

export type TerminalSurfaceWorkloadTarget = Omit<TerminalWorkloadTarget, 'id'>

export interface TerminalSurfaceRetentionHandlers {
  readonly onInput: (input: string) => void
  readonly onRestoreRequired: () => void
}

export interface TerminalSurface {
  readonly dimensions?: TerminalDimensions
  readonly rasterTarget?: TerminalSurfaceRasterTarget
  readonly workloadTarget?: TerminalSurfaceWorkloadTarget
  attach(attachment: TerminalSurfaceAttachment): void
  detach(element: HTMLDivElement): void
  dispose(): void
  park(): void
  releaseBackgroundGraphics?(reserveBeforePromotion: () => void): boolean
  prepareReturn?(signal: AbortSignal): Promise<void> | undefined
  retain?(handlers: TerminalSurfaceRetentionHandlers): boolean
  clearSearch(): void
  find(query: string, direction: TerminalSearchDirection): void
  focus(): void
  getDiagnostics(): TerminalSurfaceDiagnostics
  getTextBeforeCursor?(maximumLength?: number): string
  isBracketedPasteMode(): boolean
  isOutputSettled(): boolean
  onOutputSettled(listener: () => void): () => void
  restore(snapshot: TerminalSnapshot): Promise<TerminalRestoreResult>
  setColorPairs?(pairs?: readonly TerminalColorPair[]): void
  setScrollbackRows(rows: TerminalScrollbackRows): void
  setResizeSuspended(isResizeSuspended: boolean): void
  write(output: SequencedTerminalOutput): void
}
