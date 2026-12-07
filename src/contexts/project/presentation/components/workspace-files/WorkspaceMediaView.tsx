import { useLayoutEffect, useRef, useState } from 'react'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type { WorkspaceMediaType } from '../../../application/dto/WorkspaceFiles'

export function WorkspaceMediaView({
  content,
  mimeType,
  label,
  inline = false
}: {
  readonly content: ArrayBuffer | string
  readonly mimeType: WorkspaceMediaType
  readonly label: string
  readonly inline?: boolean
}) {
  const { t } = useI18n()
  const img = useRef<HTMLImageElement>(null)
  const pdf = useRef<HTMLIFrameElement>(null)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    const element = mimeType === 'application/pdf' ? pdf.current : img.current
    if (!element) return
    const next = URL.createObjectURL(new Blob([content], { type: mimeType }))
    element.src = next
    return () => URL.revokeObjectURL(next)
  }, [content, mimeType])
  if (mimeType === 'application/pdf')
    return <iframe ref={pdf} className="workspace-file-pdf" title={label} />
  const image = (
    <>
      <img
        ref={img}
        alt={label}
        hidden={failed}
        onLoad={() => setFailed(false)}
        onError={() => setFailed(true)}
      />
      {failed && (
        <span className="workspace-files__notice" role="status">
          {t('workspaceFiles.imageUnavailable', { path: label })}
        </span>
      )}
    </>
  )
  return inline ? image : <div className="workspace-file-image">{image}</div>
}
