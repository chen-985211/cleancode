import { GlobeIcon } from '@phosphor-icons/react/dist/csr/Globe'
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
    invalid: 'settings.term.shellInvalid',
    loadFailed: 'settings.term.shellLoadFailed'
  },
  browser: {
    titleKey: 'settings.browser',
    system: 'settings.browser.systemNamed',
    fallback: 'settings.defaultBrowser',
    custom: 'settings.browser.custom',
    invalid: 'settings.browser.invalid',
    loadFailed: 'settings.browser.loadFailed'
  }
} as const

// Local 64px artwork from https://github.com/alrra/browser-logos/tree/main/src
const browserIcons = [
  [/^safari\b/iu, 'safari'],
  [/^(?:google[ -])?chrome\b/iu, 'chrome'],
  [/^(?:microsoft[ -]?|ms)?edge\b/iu, 'edge'],
  [/^(?:mozilla )?firefox\b/iu, 'firefox']
] as const

function BrowserIcon({ name = '' }: { name?: string }) {
  const icon = browserIcons.find(([pattern]) => pattern.test(name))?.[1]
  if (!icon) return <GlobeIcon className="browser-icon" size={16} aria-hidden="true" />
  return (
    <img
      className="browser-icon"
      src={import.meta.env.BASE_URL + 'browser-icons/' + icon + '.png'}
      width={16}
      height={16}
      alt=""
      draggable={false}
    />
  )
}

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
  const appearance = (option?: { name: string; path?: string } | null) =>
    kind === 'browser' ? { icon: <BrowserIcon name={option?.name} /> } : { detail: option?.path }
  const options = [
    {
      value: automatic,
      label: menu?.system ? t(copy.system, { name: menu.system.name }) : t(copy.fallback),
      ...appearance(menu?.system)
    },
    ...(menu?.options ?? []).map((option) => ({
      value: option.path,
      label: option.name,
      ...appearance(option)
    })),
    ...(menu?.unavailable
      ? [
          {
            value: selected,
            label: missingName,
            ...appearance({ name: missingName, path: selected }),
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
          menuWidth={kind === 'browser' ? 300 : undefined}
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
          {kind === 'browser'
            ? t('settings.browser.missing', { name: missingName })
            : t('settings.term.shellMissing', { path: selected })}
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
