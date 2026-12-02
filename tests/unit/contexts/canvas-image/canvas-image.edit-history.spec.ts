import type { ImageEdit } from '../../../../src/contexts/canvas-image/application/CanvasImages'
import {
  openImageDraft,
  recordImageGesture,
  stepImageHistory
} from '../../../../src/contexts/canvas-image/presentation/canvasImageEditHistory'
import { rectangleStroke } from '../../../../src/contexts/canvas-image/presentation/canvasImageInteraction'

const saved: ImageEdit = {
  crop: { x: 10, y: 12, width: 96, height: 72 },
  strokes: [{ width: 3, points: [{ x: 24, y: 30 }] }]
}

it('undoes and redoes crops and outlines in order, retaining annotations from before the session', () => {
  const baseline = openImageDraft(saved)
  const crop = { x: 25, y: 20, width: 48, height: 40 }
  const cropped = recordImageGesture({ ...baseline, edit: { ...saved, crop } }, saved)
  const outline = rectangleStroke({ x: 60, y: 55 }, { x: 32, y: 28 }, 2)!
  expect(outline.points).toEqual([
    { x: 32, y: 28 },
    { x: 60, y: 28 },
    { x: 60, y: 55 },
    { x: 32, y: 55 },
    { x: 32, y: 28 }
  ])
  const framed = recordImageGesture(
    {
      ...cropped,
      edit: { crop, strokes: [...saved.strokes, outline] }
    },
    cropped.edit
  )
  const undoFrame = stepImageHistory(framed, 'undo')
  expect(undoFrame.edit).toEqual(cropped.edit)
  const undoCrop = stepImageHistory(undoFrame, 'undo')
  expect(undoCrop.edit).toEqual(saved)
  expect(stepImageHistory(undoCrop, 'undo')).toBe(undoCrop)
  const replayed = stepImageHistory(stepImageHistory(undoCrop, 'redo'), 'redo')
  expect(replayed.edit).toEqual(framed.edit)
  expect(replayed.redo).toBeNull()
})

it('preserves redo for a no-op and discards the abandoned branch on the next edit', () => {
  const baseline = openImageDraft(saved)
  const edit = { ...saved, crop: { ...saved.crop, width: 30 } }
  const undone = stepImageHistory(recordImageGesture({ ...baseline, edit }, saved), 'undo')
  const duplicate = recordImageGesture(
    { ...undone, edit: { ...saved, crop: { ...saved.crop } } },
    undone.edit
  )
  expect(duplicate.redo).toBe(undone.redo)
  const drawn = recordImageGesture(
    { ...duplicate, edit: { ...saved, strokes: [...saved.strokes, saved.strokes[0]!] } },
    duplicate.edit
  )
  expect(drawn.redo).toBeNull()
  expect(stepImageHistory(drawn, 'redo')).toBe(drawn)
  expect(stepImageHistory(drawn, 'undo').edit).toEqual(saved)
  expect(openImageDraft(drawn.edit)).toMatchObject({ undo: null, redo: null })
})
