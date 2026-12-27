import { useMemo } from 'react'
import { terminalFontMenu } from '../../../../contexts/run/presentation/terminal-surface/terminalFonts'
import { useI18n } from '../../../i18n/useI18n'
import { ChoiceSelect } from '../../../shared/components/ChoiceSelect'
import { fontProbe } from '../../../shared/fonts/localFonts'
import { useSettingsFonts } from './useSettingsFonts'
import { PreferenceRow } from './PreferenceRow'

interface FontOption {
  value: string
  label: string
  fontFamily?: string
}

export function FontPreference({
  terminal = false,
  value,
  change
}: {
  terminal?: boolean
  value: string
  change: (font: string) => void
}) {
  const { t } = useI18n()
  const { families, terminalMenu, loading, loadFonts } = useSettingsFonts(terminal)
  const titleKey = terminal ? 'settings.term.font' : 'settings.interfaceFont'
  const probe = useMemo(() => (document.fonts ? fontProbe() : undefined), [])
  const menu = useMemo(
    () =>
      terminal
        ? (terminalMenu ?? terminalFontMenu((name) => probe?.installed(name) ?? false))
        : undefined,
    [terminal, probe, terminalMenu]
  )
  const options = useMemo(() => {
    const names = menu?.choices ?? families ?? []
    const entries: FontOption[] = menu
      ? [
          {
            value: 'system',
            label: menu.defaultName
              ? t('settings.term.defaultFont', { name: menu.defaultName })
              : t('settings.term.system')
          }
        ]
      : [
          {
            value: '',
            label: t('settings.term.defaultFont', { name: 'Geist' }),
            fontFamily: 'Geist, sans-serif'
          },
          { value: 'system', label: t('settings.fontSystem'), fontFamily: 'system-ui' }
        ]
    if (value && value !== 'system' && !names.includes(value)) {
      entries.push({
        value,
        label: probe?.installed(value) ? value : t('settings.term.missingFont', { name: value })
      })
    }
    for (const name of names)
      entries.push({ value: name, label: name, fontFamily: JSON.stringify(name) })
    return entries
  }, [menu, families, probe, value, t])
  return (
    <PreferenceRow titleKey={titleKey}>
      <ChoiceSelect
        label={t(titleKey)}
        value={value}
        options={options}
        onChange={change}
        align="end"
        menuClassName="pref-font-menu"
        search={{
          label: t('settings.searchFonts'),
          empty: t('settings.noFonts'),
          loading: loading ? t('settings.loadingFonts') : undefined,
          onOpen: loadFonts
        }}
      />
    </PreferenceRow>
  )
}
