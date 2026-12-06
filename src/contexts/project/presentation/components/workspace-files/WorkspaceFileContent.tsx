import { lazy, memo, Suspense, useCallback } from 'react'
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import {
  workspaceFilePreviewLimitKiB,
  type WorkspaceFileScope,
  type WorkspaceFilesApi
} from '../../../application/dto/WorkspaceFiles'
import { FileRequest } from './FileRequest'
import { FileSourceLines } from './FileSourceLines'

const HighlightedSource = lazy(() => import('./HighlightedSource'))

export const WorkspaceFileContent = memo(function WorkspaceFileContent({
  api,
  scope,
  path
}: {
  readonly api: WorkspaceFilesApi
  readonly scope: WorkspaceFileScope
  readonly path: string
}) {
  const { t } = useI18n()
  const load = useCallback(() => api.read({ ...scope, path }), [api, scope, path])
  return (
    <FileRequest kind="file" path={path} load={load}>
      {(preview) => {
        if (preview.kind !== 'text' || !preview.text)
          return (
            <div className="workspace-files__empty">
              <FileTextIcon size={28} aria-hidden="true" />
              {t(
                preview.kind === 'binary'
                  ? 'workspaceFiles.binary'
                  : preview.kind === 'too-large'
                    ? 'workspaceFiles.tooLarge'
                    : 'workspaceFiles.emptyFile',
                { limit: workspaceFilePreviewLimitKiB }
              )}
            </div>
          )
        const text = preview.text.replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        if (lines.length <= 2000) {
          const plain = <FileSourceLines lines={lines} />
          if (text.length > 65536) return plain
          return (
            <Suspense fallback={plain}>
              <HighlightedSource path={path} text={text} />
            </Suspense>
          )
        }
        // Keep newline-heavy files readable without mounting thousands of DOM rows.
        return (
          <div className="workspace-file-code">
            <pre className="workspace-file-code__numbers" aria-hidden="true">
              {lines.map((_, i) => i + 1).join('\n')}
            </pre>
            <pre className="workspace-file-code__source">
              <code>{text}</code>
            </pre>
          </div>
        )
      }}
    </FileRequest>
  )
})
