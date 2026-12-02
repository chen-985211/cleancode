import type { ImageCrop, ImageEdit, ImageStroke } from '../application/CanvasImages'

type Change = { stroke: ImageStroke } | { before: ImageCrop; after: ImageCrop }
type HistoryEntry = { change: Change; next: HistoryEntry | null }
export type HistoryDirection = 'undo' | 'redo'
export interface ImageDraft {
  edit: ImageEdit
  undo: HistoryEntry | null
  redo: HistoryEntry | null
}

export function openImageDraft(edit: ImageEdit): ImageDraft {
  return { edit, undo: null, redo: null }
}

// Each completed gesture appends one stroke or replaces the crop. History shares the stroke's points.
export function recordImageGesture(draft: ImageDraft, before: ImageEdit): ImageDraft {
  const { edit } = draft
  let change: Change
  if (edit.strokes.length > before.strokes.length) {
    change = { stroke: edit.strokes[edit.strokes.length - 1]! }
  } else {
    const previous = before.crop
    const next = edit.crop
    if (
      previous.x === next.x &&
      previous.y === next.y &&
      previous.width === next.width &&
      previous.height === next.height
    )
      return draft
    change = { before: previous, after: next }
  }
  return { edit, undo: { change, next: draft.undo }, redo: null }
}

export function stepImageHistory(draft: ImageDraft, direction: HistoryDirection): ImageDraft {
  const entry = draft[direction]
  if (!entry) return draft
  const { change } = entry
  const undoing = direction === 'undo'
  const opposite = undoing ? 'redo' : 'undo'
  const edit: ImageEdit =
    'stroke' in change
      ? {
          ...draft.edit,
          strokes: undoing
            ? draft.edit.strokes.slice(0, -1)
            : [...draft.edit.strokes, change.stroke]
        }
      : { ...draft.edit, crop: undoing ? change.before : change.after }
  const moved = { change, next: draft[opposite] }
  return undoing ? { edit, undo: entry.next, redo: moved } : { edit, undo: moved, redo: entry.next }
}
