import { useEffect, useState } from 'react'
import { CanvasImageEditor, type CanvasImageEditorProps } from './CanvasImageEditor'
import { decodeImage } from './canvasImageInteraction'

type Props = Omit<CanvasImageEditorProps, 'bitmap' | 'loadFailed'> & { read(): Promise<string> }

export function CanvasImageObject({ read, ...props }: Props) {
  const [bitmap, setBitmap] = useState<HTMLImageElement | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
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
  return <CanvasImageEditor {...props} bitmap={bitmap} loadFailed={loadFailed} />
}
