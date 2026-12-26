import { useMemo, useRef, useState } from 'react'
import { terminalFontMenu } from '../../../../contexts/run/presentation/terminal-surface/terminalFonts'
import { useI18n } from '../../../i18n/useI18n'
import { ChoiceSelect } from '../../../shared/components/ChoiceSelect'
import { fontProbe, localFontFamilies } from '../../../shared/fonts/localFonts'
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
  const [families, setFamilies] = useState<string[]>([])
  const latest = useRef(0)
  function refresh() {
    // Request access only during a user gesture, never at startup.
    const request = ++latest.current
    void localFontFamilies().then((names) => {
      if (
        request === latest.current &&
        (names.length !== families.length || names.some((name, index) => name !== families[index]))
      )
        setFamilies(names)
    })
  }
  const title = t(terminal ? 'settings.term.font' : 'settings.interfaceFont')
  const options = useMemo(() => {
    const probe = document.fonts || (terminal && families.length) ? fontProbe() : undefined
    const menu = terminal
      ? terminalFontMenu(
          (name) => probe?.installed(name) ?? false,
          families.filter((name) => probe?.monospace(name))
        )
      : undefined
    const names = menu?.choices ?? families.filter((name) => name !== 'Geist' && name !== 'system')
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
  }, [terminal, value, t, families])
  return (
    <PreferenceRow title={title}>
      <ChoiceSelect
        label={title}
        value={value}
        options={options}
        onChange={change}
        align="end"
        menuClassName="pref-choice-menu pref-font-menu"
        search={{ label: t('settings.searchFonts'), empty: t('settings.noFonts'), onOpen: refresh }}
      />
    </PreferenceRow>
  )
}
