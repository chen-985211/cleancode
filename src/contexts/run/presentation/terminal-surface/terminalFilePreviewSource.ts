import { useRef, useLayoutEffect, useCallback } from 'react'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import type { TerminalFilePreview, TerminalLinkIdentity } from '../../application/dto/TerminalLink'

export interface TerminalFilePreviewSource {
  readonly closeLabel: string
  load(rawTarget: string, kind: 'image' | 'code'): Promise<TerminalFilePreview | null>
}

export function useTerminalFilePreviewSource() {
  const { t } = useI18n()
  const translate = useRef(t)
  useLayoutEffect(() => {
    translate.current = t
  }, [t])
  return useCallback((identity: TerminalLinkIdentity): TerminalFilePreviewSource | undefined => {
    const api = window.cleancode
    if (!api?.previewTerminalFile) return undefined
    return {
      get closeLabel() {
        return translate.current('terminal.preview.close')
      },
      load: (rawTarget, kind) => api.previewTerminalFile({ ...identity, rawTarget, kind })
    }
  }, [])
}
