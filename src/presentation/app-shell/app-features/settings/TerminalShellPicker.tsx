import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { useReducer, useEffect, useRef, useState } from 'react'
import type { DesktopPreferencesApi } from '../../../../platform/ipc/desktopPreferences'
import { useI18n } from '../../../i18n/useI18n'
import { ChoiceSelect } from '../../../shared/components/ChoiceSelect'
import { PreferenceRow } from './PreferenceRow'
import './terminal-shell-picker.css'

type ShellMenu = Awaited<ReturnType<DesktopPreferencesApi['listShells']>>

export function TerminalShellPicker({ api }: { api: DesktopPreferencesApi }) {
  const { t } = useI18n()
  const [menu, setMenu] = useState<ShellMenu>()
  const [error, setError] = useState<
    'settings.term.shellLoadFailed' | 'settings.term.shellInvalid' | 'settings.saveError'
  >()
  const [revision, refresh] = useReducer((n: number) => n + 1, 0)
  const writing = useRef(false)

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (writing.current) return
      try {
        const next = await api.listShells()
        if (cancelled || writing.current) return
        setMenu(next)
        setError((current) => (current === 'settings.term.shellLoadFailed' ? undefined : current))
      } catch {
        if (!cancelled && !writing.current) setError('settings.term.shellLoadFailed')
      }
    }
    void load()
    window.addEventListener('focus', refresh)
    return () => {
      cancelled = true
      window.removeEventListener('focus', refresh)
    }
  }, [api, revision])

  async function choose(path: string | null) {
    if (writing.current) return
    writing.current = true
    setError(undefined)
    try {
      const result = await api.selectShell(path)
      if (result === 'invalid') setError('settings.term.shellInvalid')
    } catch {
      setError('settings.saveError')
    } finally {
      writing.current = false
      refresh()
    }
  }

  const selected = menu?.selected ?? 'auto'
  const options = [
    {
      value: 'auto',
      label: menu?.system
        ? t('settings.term.systemShell', { name: menu.system.name })
        : t('settings.term.auto'),
      detail: menu?.system?.path
    },
    ...(menu?.options ?? []).map(({ name, path }) => ({ value: path, label: name, detail: path })),
    ...(menu?.unavailable
      ? [
          {
            value: selected,
            label: selected.split(/[/\\]/u).pop() || selected,
            detail: selected,
            disabled: true
          }
        ]
      : [])
  ]

  return (
    <fieldset className="prefs-fields">
      <PreferenceRow titleKey="settings.term.shell" description={t('settings.term.shellHint')}>
        <ChoiceSelect
          label={t('settings.term.shell')}
          align="end"
          menuClassName="terminal-shell-menu"
          value={selected}
          options={options}
          onOpen={refresh}
          onChange={(path) => void choose(path)}
          action={{
            label: t('settings.term.customShell'),
            icon: <PlusIcon size={15} aria-hidden="true" />,
            onSelect: () => void choose(null)
          }}
        />
      </PreferenceRow>
      {menu?.unavailable && (
        <p className="terminal-shell-message" role="status">
          {t('settings.term.shellMissing', { path: selected })}
        </p>
      )}
      {error && (
        <p className="terminal-shell-message" role="alert">
          {t(error)}
        </p>
      )}
    </fieldset>
  )
}
