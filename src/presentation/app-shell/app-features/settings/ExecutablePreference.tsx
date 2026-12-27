import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { useExecutablePreference } from './useDesktopPreferences'
import type { DesktopPreferencesApi } from '../../../../platform/ipc/desktopPreferences'
import { useI18n } from '../../../i18n/useI18n'
import { ChoiceSelect } from '../../../shared/components/ChoiceSelect'
import { PreferenceRow } from './PreferenceRow'
import './executable-preference.css'

const labels = {
  shell: {
    titleKey: 'settings.term.shell',
    system: 'settings.term.systemShell',
    fallback: 'settings.term.auto',
    custom: 'settings.term.customShell',
    missing: 'settings.term.shellMissing',
    invalid: 'settings.term.shellInvalid',
    loadFailed: 'settings.term.shellLoadFailed'
  },
  browser: {
    titleKey: 'settings.browser',
    system: 'settings.browser.systemNamed',
    fallback: 'settings.defaultBrowser',
    custom: 'settings.browser.custom',
    missing: 'settings.browser.missing',
    invalid: 'settings.browser.invalid',
    loadFailed: 'settings.browser.loadFailed'
  }
} as const

export function ExecutablePreference({
  api,
  kind
}: {
  api: DesktopPreferencesApi
  kind: keyof typeof labels
}) {
  const { t } = useI18n()
  const copy = labels[kind]
  const {
    data: menu,
    pending,
    readFailed,
    failures,
    refresh,
    select
  } = useExecutablePreference(api, kind)
  const failure = failures.get('selection')
  const error =
    failure === 'invalid'
      ? copy.invalid
      : failure
        ? 'settings.saveError'
        : readFailed
          ? copy.loadFailed
          : undefined
  const loading = !menu && !readFailed
  const automatic = kind === 'browser' ? 'system' : 'auto'
  const selected = menu?.selected ?? automatic
  const legacyBrowser =
    kind === 'browser' && (selected === 'chrome' || selected === 'firefox' || selected === 'safari')
      ? t(`settings.browser.${selected}`)
      : undefined
  const fileName = selected.split(/[/\\]/u).pop() || selected
  const missingName =
    kind === 'browser' ? (legacyBrowser ?? fileName.replace(/\.(app|exe)$/iu, '')) : fileName
  const options = [
    {
      value: automatic,
      label: menu?.system ? t(copy.system, { name: menu.system.name }) : t(copy.fallback),
      detail: menu?.system && 'path' in menu.system ? menu.system.path : undefined
    },
    ...(menu?.options ?? []).map(({ name, path }) => ({ value: path, label: name, detail: path })),
    ...(menu?.unavailable
      ? [
          {
            value: selected,
            label: missingName,
            detail: legacyBrowser ? undefined : selected,
            disabled: true
          }
        ]
      : [])
  ]
  const description =
    kind === 'shell'
      ? t('settings.term.shellHint')
      : selected !== automatic && !menu?.unavailable
        ? t('settings.browserHint')
        : undefined

  return (
    <>
      <PreferenceRow titleKey={copy.titleKey} description={description}>
        <ChoiceSelect
          label={t(copy.titleKey)}
          align="end"
          menuClassName={kind === 'browser' ? 'browser-menu' : 'terminal-shell-menu'}
          active={!loading && !pending.size}
          value={loading ? t('settings.reading') : selected}
          options={options}
          onOpen={refresh}
          onChange={(path) => void select(path)}
          action={{
            label: t(copy.custom),
            icon: <PlusIcon size={15} aria-hidden="true" />,
            onSelect: () => void select(null)
          }}
        />
      </PreferenceRow>
      {menu?.unavailable && (
        <p className="executable-message" role="status">
          {t(copy.missing, { path: legacyBrowser ?? selected })}
        </p>
      )}
      {error && (
        <p className="executable-message" role="alert">
          {t(error)}
        </p>
      )}
    </>
  )
}
