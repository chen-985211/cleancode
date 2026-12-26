import { useId, useRef, useState } from 'react'
import { FileIcon } from '@phosphor-icons/react/dist/csr/File'
import { FolderOpenIcon } from '@phosphor-icons/react/dist/csr/FolderOpen'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { WorkspaceDefaultsButton } from './WorkspaceDefaultsMotion'

// The picker returns native absolute paths. Workspace defaults store project-relative
// paths with "/" separators. Check the folder boundary before passing the suffix to validation.
function projectPath(directory: string, path: string) {
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(directory)
  const root = (windows ? directory.replaceAll('\\', '/') : directory).replace(/\/+$/, '')
  const full = windows ? path.replaceAll('\\', '/') : path
  if (full[root.length] !== '/') return null
  const parent = full.slice(0, root.length)
  if (windows ? parent.toLowerCase() !== root.toLowerCase() : parent !== root) return null
  return full.slice(root.length + 1)
}

export function WorkspaceCopyFiles({
  projectDirectory,
  files,
  onSave
}: {
  readonly projectDirectory?: string
  readonly files: readonly string[]
  readonly onSave: (files: readonly string[]) => boolean
}) {
  const { t } = useI18n()
  const chooser = useRef<HTMLInputElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<
    'settings.creation.invalid' | 'settings.creation.outside' | 'settings.creation.tooLarge' | null
  >(null)
  const hintId = useId()
  const errorId = useId()
  const pathForFile = window.cleancode?.getPathForFile

  function save(paths: readonly string[]) {
    setError(onSave(paths) ? null : 'settings.creation.invalid')
  }

  function selectFiles(selected: File[]) {
    if (!selected.length || !projectDirectory || !pathForFile) return
    const paths = new Set(files)
    for (const file of selected) {
      if (file.size > 16 * 1024 * 1024) return setError('settings.creation.tooLarge')
      const path = projectPath(projectDirectory, pathForFile(file) || '')
      if (!path) return setError('settings.creation.outside')
      paths.add(path)
    }
    if (paths.size === files.length) return setError(null)
    save([...paths])
  }

  return (
    <section className="workspace-creation">
      <h3 className="settings-group-title">{t('settings.creation.fileGroup')}</h3>
      <div className="settings-group-surface">
        <div className="pref-row">
          <div>
            <strong>{t('settings.creation.files')}</strong>
            {draft === null && <p>{t('settings.creation.fileHelp')}</p>}
          </div>
          <div className="workspace-file-actions">
            {draft === null && projectDirectory && pathForFile && (
              <>
                <input
                  type="file"
                  multiple
                  hidden
                  ref={chooser}
                  onChange={(event) => {
                    const selected = Array.from(event.currentTarget.files ?? [])
                    event.currentTarget.value = ''
                    selectFiles(selected)
                  }}
                />
                <WorkspaceDefaultsButton
                  className="workspace-defaults-add settings-action"
                  onClick={() => chooser.current?.click()}
                >
                  <FolderOpenIcon size={16} aria-hidden="true" />
                  {t('settings.creation.pick')}
                </WorkspaceDefaultsButton>
              </>
            )}
            <WorkspaceDefaultsButton
              buttonRef={editButton}
              className="workspace-edit-paths settings-action"
              aria-expanded={draft !== null}
              onClick={() => {
                setError(null)
                setDraft(draft === null ? files.join('\n') : null)
              }}
            >
              {t(
                draft === null
                  ? 'settings.creation.manual'
                  : error
                    ? 'settings.creation.discard'
                    : 'settings.creation.done'
              )}
            </WorkspaceDefaultsButton>
          </div>
        </div>
        {error && (
          <p className="workspace-defaults-error" role="alert" id={errorId}>
            {t(error)}
          </p>
        )}
        {draft !== null ? (
          <div className="workspace-paths">
            <textarea
              rows={3}
              spellCheck={false}
              autoFocus
              aria-label={t('settings.creation.paths')}
              aria-describedby={error ? errorId : hintId}
              aria-invalid={!!error}
              placeholder={t('settings.creation.pathExample')}
              value={draft}
              onChange={(event) => {
                const text = event.currentTarget.value
                setDraft(text)
                save(
                  text
                    .split(/\r?\n/)
                    .map((line) => line.trim())
                    .filter(Boolean)
                )
              }}
            />
            <p id={hintId}>{t('settings.creation.hint')}</p>
          </div>
        ) : files.length > 0 ? (
          <ul className="workspace-copy-list" aria-label={t('settings.creation.paths')}>
            {files.map((name) => (
              <li key={name}>
                <FileIcon size={16} aria-hidden="true" />
                <span>{name}</span>
                <WorkspaceDefaultsButton
                  className="workspace-defaults-remove"
                  aria-label={t('workspaceDefaults.remove', { name })}
                  onClick={(event) => {
                    const item = event.currentTarget.closest('li')
                    const next = item?.nextElementSibling ?? item?.previousElementSibling
                    const target = next?.querySelector('button') ?? editButton.current
                    target?.focus({ preventScroll: true })
                    save(files.filter((path) => path !== name))
                  }}
                >
                  <XIcon size={15} aria-hidden="true" />
                </WorkspaceDefaultsButton>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}
