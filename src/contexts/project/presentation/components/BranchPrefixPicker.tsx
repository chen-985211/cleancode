import { useId, useLayoutEffect, useRef, useState } from 'react'
import { NotePencilIcon } from '@phosphor-icons/react/dist/csr/NotePencil'
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/csr/PencilSimple'
import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash'
import {
  isBranchPrefix,
  presetBranchPrefixes
} from '../../application/dto/WorkspaceInitializationDetails'
import { ChoiceSelect } from '../../../../presentation/shared/components/ChoiceSelect'
import { OverlaySurfaceMotion } from '../../../../presentation/shared/components/SurfaceMotion'
import { useI18n } from '../../../../presentation/i18n/useI18n'

interface Draft {
  prefixes: readonly string[]
  editing?: string
  input: string
}

const background = () =>
  Array.from(document.querySelectorAll<HTMLElement>('#application-settings-dialog'))

export function BranchPrefixPicker({
  label,
  selected,
  custom,
  onSave
}: {
  label: string
  selected: string
  custom: readonly string[]
  onSave: (prefix: string, customPrefixes: readonly string[]) => void
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState<Draft>()
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const errorId = useId()
  const open = Boolean(draft)
  useLayoutEffect(() => {
    if (open) input.current?.focus()
    else if (trigger.current) {
      trigger.current.focus({ preventScroll: true })
      trigger.current = null
    }
  }, [open])

  const name = draft?.input ?? ''
  const error =
    name && !isBranchPrefix(name)
      ? t('settings.creation.invalidPrefix')
      : name &&
          name !== draft?.editing &&
          (presetBranchPrefixes.includes(name) || draft?.prefixes.includes(name))
        ? t('settings.creation.duplicatePrefix')
        : undefined
  const removingSelected = custom.includes(selected) && !draft?.prefixes.includes(selected)
  const canSave =
    draft &&
    !error &&
    (draft.editing
      ? name && name !== draft.editing
      : name || draft.prefixes.length !== custom.length)
  function confirm() {
    if (!draft || !canSave) return
    let prefix = removingSelected ? '' : selected
    let list = draft.prefixes
    if (draft.editing) {
      list = list.map((item) => (item === draft.editing ? name : item))
      if (prefix === draft.editing) prefix = name
    } else if (name) {
      list = [...list, name]
      prefix = name
    }
    onSave(prefix, list)
    setDraft(undefined)
  }

  return (
    <>
      <ChoiceSelect
        label={label}
        value={selected}
        pointerPolicy="passthrough"
        align="end"
        menuClassName="workspace-prefix-menu"
        options={['', ...custom, ...presetBranchPrefixes].map((value) => ({
          value,
          label: value || t('settings.creation.noPrefix')
        }))}
        onChange={(value) => onSave(value, custom)}
        action={{
          label: t('settings.creation.managePrefixes'),
          icon: <NotePencilIcon size={16} aria-hidden="true" />,
          onSelect: () => {
            trigger.current = document.activeElement as HTMLElement
            setDraft({ prefixes: custom, input: '' })
          }
        }}
      />
      <OverlaySurfaceMotion
        open={open}
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.creation.prefixes')}
        className="prefix-overlay overlay-surface-motion overlay-surface-motion--dialog"
        isolationTargets={background}
        data-shortcut-capture=""
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDraft(undefined)
        }}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') {
            event.preventDefault()
            setDraft(undefined)
          }
          if (event.key === 'Enter' && event.target === input.current) {
            event.preventDefault()
            confirm()
          }
          if (event.key === 'Tab') {
            const targets =
              event.currentTarget.querySelectorAll<HTMLElement>('input,button:enabled')
            const first = targets[0],
              last = targets[targets.length - 1]
            if (event.target === (event.shiftKey ? first : last)) {
              event.preventDefault()
              ;(event.shiftKey ? last : first).focus()
            }
          }
        }}
      >
        <div className="prefix-manager overlay-surface-motion__content">
          <h3>{t('settings.creation.prefixes')}</h3>
          <input
            ref={input}
            aria-label={t('settings.creation.customPrefix')}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            value={name}
            maxLength={128}
            placeholder={t('settings.creation.prefixExample')}
            spellCheck={false}
            onChange={(event) => {
              if (draft) setDraft({ ...draft, input: event.currentTarget.value })
            }}
          />
          {error && (
            <p id={errorId} role="alert">
              {error}
            </p>
          )}
          {draft && draft.prefixes.length > 0 && (
            <ul>
              {draft.prefixes.map((item) => (
                <li key={item}>
                  <span>{item}</span>
                  <button
                    type="button"
                    aria-label={t('settings.creation.editPrefix', { name: item })}
                    aria-pressed={draft.editing === item}
                    onClick={() => {
                      setDraft({ ...draft, editing: item, input: item })
                      input.current?.focus()
                      input.current?.select()
                    }}
                  >
                    <PencilSimpleIcon size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={t('settings.creation.deletePrefix', { name: item })}
                    onClick={() => {
                      setDraft({
                        ...draft,
                        prefixes: draft.prefixes.filter((p) => p !== item),
                        ...(draft.editing === item ? { editing: undefined, input: '' } : {})
                      })
                      input.current?.focus()
                    }}
                  >
                    <TrashIcon size={15} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {draft && removingSelected && (!name || draft.editing) && (
            <p role="status">{t('settings.creation.prefixRemoved')}</p>
          )}
          <footer>
            <button type="button" onClick={() => setDraft(undefined)}>
              {t('common.cancel')}
            </button>
            <button type="button" disabled={!canSave} onClick={confirm}>
              {t('settings.creation.confirm')}
            </button>
          </footer>
        </div>
      </OverlaySurfaceMotion>
    </>
  )
}
