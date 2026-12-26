import { useEffect, useMemo, useRef, useState } from 'react'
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

// Keep only the last list in renderer memory. Recheck access and family names
// on every open before publishing options from a previous visit.
interface FontCatalog {
  families: string[]
  monospace?: Promise<string[]>
}
let recent: FontCatalog | undefined

function catalogFor(families: string[]) {
  if (
    !recent ||
    families.length !== recent.families.length ||
    families.some((name, index) => name !== recent?.families[index])
  )
    recent = { families }
  return recent
}

async function findMonospace(families: string[]) {
  if (!families.length) return []
  const probe = fontProbe()
  const choices: string[] = []
  // Cold font matching is expensive. Let input and paint run between batches.
  const batchSize = 12
  for (let start = 0; start < families.length; start += batchSize) {
    if (start > 0) await globalThis.scheduler?.yield()
    choices.push(...families.slice(start, start + batchSize).filter(probe.monospace))
  }
  return choices
}

function monospaceFonts(catalog: FontCatalog) {
  return (catalog.monospace ??= findMonospace(catalog.families))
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
  const [families, setFamilies] = useState<string[]>()
  const latest = useRef(0)
  useEffect(() => {
    // Only prepare terminal choices if a font picker has already read the list.
    if (terminal && recent) void monospaceFonts(recent)
  }, [terminal])
  async function refresh() {
    if (!('queryLocalFonts' in window)) return
    const request = ++latest.current
    const names = await localFontFamilies()
    if (request !== latest.current) return
    const catalog = catalogFor(names)
    const choices = terminal ? await monospaceFonts(catalog) : catalog.families
    if (request === latest.current) setFamilies(choices)
  }
  const title = t(terminal ? 'settings.term.font' : 'settings.interfaceFont')
  const probe = useMemo(() => (document.fonts ? fontProbe() : undefined), [])
  const menu = useMemo(
    () =>
      terminal ? terminalFontMenu((name) => probe?.installed(name) ?? false, families) : undefined,
    [terminal, probe, families]
  )
  const options = useMemo(() => {
    const names =
      menu?.choices ?? (families ?? []).filter((name) => name !== 'Geist' && name !== 'system')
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
    <PreferenceRow title={title}>
      <ChoiceSelect
        label={title}
        value={value}
        options={options}
        onChange={change}
        align="end"
        menuClassName="pref-font-menu"
        search={{
          label: t('settings.searchFonts'),
          empty: t('settings.noFonts'),
          loading:
            !families && 'queryLocalFonts' in window ? t('settings.loadingFonts') : undefined,
          onOpen: refresh
        }}
      />
    </PreferenceRow>
  )
}
