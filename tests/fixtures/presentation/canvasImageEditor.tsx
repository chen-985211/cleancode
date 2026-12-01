import { createRoot } from 'react-dom/client'
import { useRef, useState } from 'react'
import { CanvasImageEditor } from '../../../src/contexts/canvas-image/presentation/CanvasImageEditor'
import type {
  CanvasImage,
  ImageEdit
} from '../../../src/contexts/canvas-image/application/CanvasImages'
import '../../../src/platform/renderer-bootstrap/renderer.css'
import '../../../src/presentation/app-shell/shell/AppShell.css'
import '../../../src/contexts/canvas-image/presentation/canvas-images.css'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { useThemePreference } from '../../../src/presentation/app-shell/app-features/settings/useThemePreference'

const width = 640,
  height = 340
const canvas = document.createElement('canvas')
canvas.width = width
canvas.height = height
const ctx = canvas.getContext('2d')!
ctx.fillStyle = 'lightslategray'
ctx.fillRect(0, 0, width, height)
ctx.fillStyle = 'cadetblue'
ctx.fillRect(0, 0, width / 2, height)
const bitmap = new Image()
bitmap.src = canvas.toDataURL()
const image: CanvasImage = {
  id: crypto.randomUUID(),
  width,
  height,
  scale: 1,
  position: { x: 0, y: 0 },
  revision: 0,
  edit: { crop: { x: 0, y: 0, width, height }, strokes: [] }
}
declare global {
  interface Window {
    canvasImageSaveAttempts: ImageEdit[]
  }
}
window.canvasImageSaveAttempts = []
// eslint-disable-next-line react-refresh/only-export-components
function Fixture() {
  useThemePreference()
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={opener} onClick={() => setOpen(true)}>
        Open image
      </button>
      {open && (
        <CanvasImageEditor
          bitmap={bitmap}
          image={image}
          close={() => setOpen(false)}
          restoreFocus={() => opener.current?.focus()}
          save={async (edit) => {
            window.canvasImageSaveAttempts.push(edit)
            if (window.canvasImageSaveAttempts.length === 1) throw new Error('Write failed')
          }}
        />
      )}
    </>
  )
}
void bitmap.decode().then(() =>
  createRoot(document.getElementById('root')!).render(
    <I18nProvider initialLocale="en">
      <Fixture />
    </I18nProvider>
  )
)
