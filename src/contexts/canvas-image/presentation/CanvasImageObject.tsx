import { XIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import type { CanvasImage, ImageEdit } from '../application/CanvasImages'
import { CanvasImageBitmap } from './CanvasImageBitmap'
import { CanvasImageEditor } from './CanvasImageEditor'
import { decodeImage } from './canvasImageInteraction'

interface Props {
  image: CanvasImage
  selected: boolean
  controlScale: number
  read(): Promise<string>
  edit(revision: number, edit: ImageEdit): Promise<void>
  remove(): Promise<void>
}

export function CanvasImageObject({ image, selected, controlScale, read, edit, remove }: Props) {
  const { t } = useI18n()
  const [bitmap, setBitmap] = useState<HTMLImageElement | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [editor, setEditor] = useState<CanvasImage | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let active = true
    void read()
      .then(decodeImage)
      .then((loaded) => {
        if (active) setBitmap(loaded)
      })
      .catch(() => {
        if (active) setLoadFailed(true)
      })
    return () => {
      active = false
    }
  }, [read])
  return (
    <div className="canvas-image-node">
      <button
        ref={button}
        type="button"
        className="canvas-image-object"
        aria-label={t('canvas.image.edit')}
        aria-pressed={selected}
        title={t('canvas.image.openHint')}
        onDoubleClick={() => {
          if (bitmap) setEditor(image)
        }}
        onClick={(event) => {
          if (event.detail === 0 && bitmap) setEditor(image)
        }}
      >
        {bitmap ? (
          <CanvasImageBitmap bitmap={bitmap} crop={image.edit.crop} strokes={image.edit.strokes} />
        ) : (
          <span role="status">
            {t(loadFailed ? 'canvas.image.loadFailed' : 'canvas.image.loading')}
          </span>
        )}
      </button>
      <button
        type="button"
        className="canvas-image-remove nodrag nopan"
        style={{ maxWidth: 24 * controlScale }}
        aria-label={t('canvas.image.remove')}
        title={t('canvas.image.remove')}
        onClick={(event) => {
          event.stopPropagation()
          void remove()
        }}
      >
        <XIcon aria-hidden="true" size="60%" weight="bold" />
      </button>
      {editor && bitmap && (
        <CanvasImageEditor
          image={editor}
          bitmap={bitmap}
          close={() => setEditor(null)}
          restoreFocus={() => button.current?.focus({ preventScroll: true })}
          save={(draft) => edit(editor.revision, draft)}
        />
      )}
    </div>
  )
}
