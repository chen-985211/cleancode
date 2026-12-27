import { GlobeIcon } from '@phosphor-icons/react/dist/csr/Globe'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/csr/TerminalWindow'
import { useExecutablePreference } from './useDesktopPreferences'
import type {
  BrowserOption,
  DesktopPreferencesApi
} from '../../../../platform/ipc/desktopPreferences'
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

// Local 64px artwork from https://github.com/alrra/browser-logos/tree/main/src
const browserBrands = [
  [/^safari\b/iu, 'safari'],
  [/^(?:google[ -])?chrome\b/iu, 'chrome'],
  [/^(?:microsoft[ -]?|ms)?edge\b/iu, 'edge'],
  [/^(?:mozilla )?firefox\b/iu, 'firefox']
] as const

const commonShells = [
  [/^zsh(?:\.exe)?$/iu, 'zsh'],
  [/^bash(?:\.exe)?$/iu, 'bash'],
  [/^fish(?:\.exe)?$/iu, 'fish'],
  [/^(?:pwsh|powershell)(?:\.exe)?$/iu, 'powershell']
] as const

function browserIdentity(name: string) {
  const label = name.trim().replace(/\s*(?:浏览器|瀏覽器|browser)$/iu, '')
  // Icons can match a prefix, but Chrome Canary and Chrome are separate installations.
  for (const [pattern, brand] of browserBrands) {
    if (pattern.exec(label)?.[0] === label) return { key: brand, label }
  }
  return { key: name.trim().toLowerCase(), label: name }
}

function listedBrowsers(
  options: readonly BrowserOption[],
  systemKey: string | undefined,
  selected: string
) {
  if (!systemKey) return options
  return options.filter(
    ({ name, path }) => path === selected || browserIdentity(name).key !== systemKey
  )
}

function listedShells(
  options: readonly { name: string; path: string }[],
  systemName: string | undefined,
  selected: string
) {
  const saved = options.find((option) => option.path === selected)
  const visible = []
  for (const [pattern] of commonShells) {
    if (systemName && pattern.test(systemName)) continue
    const match =
      saved && pattern.test(saved.name) ? saved : options.find(({ name }) => pattern.test(name))
    if (match) visible.push(match)
  }
  // A fixed path remains distinct from following the system, even when both point to the same shell.
  if (saved && !visible.includes(saved)) visible.push(saved)
  return visible
}

function ExecutableIcon({ kind, name = '' }: { kind: keyof typeof labels; name?: string }) {
  const icons = kind === 'browser' ? browserBrands : commonShells
  const icon = icons.find(([pattern]) => pattern.test(name))?.[1]
  if (!icon) {
    const Fallback = kind === 'browser' ? GlobeIcon : TerminalWindowIcon
    return <Fallback className="executable-icon" size={16} aria-hidden="true" />
  }
  const asset = kind === 'browser' ? `browser-icons/${icon}.png` : `shell-icons/${icon}.svg`
  return (
    <img
      className="executable-icon"
      data-shell={kind === 'shell' ? icon : undefined}
      src={import.meta.env.BASE_URL + asset}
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
  const occurrences = new Map<string, number>()
  function option(name: string, value: string, disabled = false) {
    const index = (occurrences.get(name) ?? 0) + 1
    occurrences.set(name, index)
    return {
      value,
      label:
        kind === 'shell' && index > 1 ? t('settings.term.shellNumbered', { name, index }) : name,
      icon: <ExecutableIcon kind={kind} name={name} />,
      disabled
    }
  }
  const available = menu?.options ?? []
  const systemName = menu?.system?.name
  const systemBrowser = kind === 'browser' && systemName ? browserIdentity(systemName) : undefined
  const systemLabel = systemBrowser?.label ?? systemName
  const listed =
    kind === 'shell'
      ? listedShells(available, systemName, selected)
      : listedBrowsers(available, systemBrowser?.key, selected)
  const installed = listed.map(({ name, path }) => option(name, path))
  const missing = menu?.unavailable ? option(missingName, selected, true) : undefined
  const options = [
    {
      value: automatic,
      label: systemLabel ? t(copy.system, { name: systemLabel }) : t(copy.fallback),
      icon: <ExecutableIcon kind={kind} name={systemLabel} />
    },
    ...installed,
    ...(missing ? [missing] : [])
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
          menuWidth="content"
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
      {missing && (
        <p className="executable-message" role="status">
          {t(copy.missing, { name: missing.label })}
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
