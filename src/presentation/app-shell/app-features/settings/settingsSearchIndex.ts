import type { MessageKey, Translate } from '../../../i18n/messages'
import { channels, events } from '../../../shared/notifications/alertPreferences'
import { applicationShortcutCommandMessageKeys } from '../shortcuts/applicationShortcutTooltips'
import { applicationShortcutCommands } from '../shortcuts/applicationShortcuts'
import {
  applicationSettingsPaneOrder,
  type ApplicationSettingsPane
} from './applicationSettingsPaneMotion'

export const paneTitles = {
  general: 'settings.general.title',
  appearance: 'settings.interface.title',
  shortcuts: 'settings.shortcuts.title',
  notify: 'settings.notify.title',
  workspace: 'settings.workspace.title',
  terminal: 'settings.terminal.title',
  agents: 'settings.agents.title',
  mcp: 'settings.mcp.title',
  diagnostics: 'settings.diagnostics.title',
  about: 'settings.about.title'
} as const satisfies Record<ApplicationSettingsPane, MessageKey>

// Only index first-party labels. Values and user-provided content never enter the search index.
const items: Record<ApplicationSettingsPane, readonly MessageKey[]> = {
  general: [
    'settings.general.system',
    'settings.language',
    'settings.launchAtLogin',
    'settings.minimizeToTray',
    'settings.background',
    'settings.awake',
    'settings.browser'
  ],
  appearance: [
    'theme.section',
    'settings.interfaceFont',
    'settings.size',
    'settings.canvas.title',
    'settings.contrast',
    'settings.canvas.nodeFocus',
    'settings.canvas.zoomOnBlankClick',
    'settings.canvas.followQuickExecutionTarget',
    'settings.canvas.reduceVisualNoise',
    'todo.dropAction'
  ],
  shortcuts: applicationShortcutCommands.map(
    (command) => applicationShortcutCommandMessageKeys[command]
  ),
  notify: [
    'settings.notify.channels',
    ...events.map((event) => `settings.event.${event}` as const),
    'settings.notify.filter',
    'settings.quiet',
    'settings.front',
    'settings.other'
  ],
  workspace: [
    'settings.creation.location',
    'settings.creation.base',
    'settings.creation.prefix',
    'settings.creation.files',
    'workspaceDefaults.agent',
    'workspaceDefaults.templates'
  ],
  terminal: [
    'settings.term.font',
    'settings.term.size',
    'settings.term.height',
    'settings.term.spacing',
    'settings.term.ligature',
    'settings.term.cursor',
    'settings.term.blink',
    'settings.term.shell',
    'settings.term.copy',
    'settings.term.paste',
    'settings.term.confirm',
    'settings.terminal.scrollback',
    'settings.terminal.workflowBuild'
  ],
  agents: [
    'settings.agents.defaultAgent',
    'settings.agents.permission',
    'settings.agents.installed',
    'settings.agents.status.missing'
  ],
  mcp: [
    'settings.agents.defaultMcp',
    'settings.mcp.canvas',
    'settings.mcp.todo',
    'settings.mcp.collaboration'
  ],
  diagnostics: [
    'settings.diagnostics.copySummary',
    'settings.diagnostics.export',
    'settings.diagnostics.report'
  ],
  about: []
}

const aliases: Partial<Record<MessageKey, readonly MessageKey[]>> = {
  'settings.launchAtLogin': ['settings.search.startup'],
  'settings.background': ['settings.search.background'],
  'theme.section': ['settings.search.theme'],
  'settings.notify.channels': channels.map((channel) => `settings.channel.${channel}` as const),
  'settings.quiet': ['settings.search.quiet'],
  'workspaceDefaults.templates': ['workspaceDefaults.runHint', 'quickExecution.label'],
  'settings.creation.prefix': ['settings.creation.prefixes'],
  'todo.dropAction': ['todo.settings'],
  'settings.term.cursor': ['settings.term.block', 'settings.term.bar', 'settings.term.underline']
}

export function matchNormalizedSearch(query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  return (normalized: string) => terms.every((term) => normalized.includes(term))
}

export interface SearchDestination {
  readonly pane: ApplicationSettingsPane
  readonly item?: MessageKey
}

interface SearchResult extends SearchDestination {
  readonly label: string
  readonly category?: string
}

function buildIndex(t: Translate) {
  return applicationSettingsPaneOrder.map((pane) => {
    const category = t(paneTitles[pane])
    const title = category.toLowerCase()
    const entries = items[pane].map((item) => {
      const label = t(item)
      const keywords = aliases[item]?.map((key) => t(key)) ?? []
      const text = [label, ...keywords].join(' ').toLowerCase()
      return { result: { pane, item, label, category }, text, scoped: title + ' ' + text }
    })
    return { result: { pane, label: category }, title, entries }
  })
}

// The provider owns one translator per language. Keep labels across settings visits,
// without retaining old providers, search terms or user values.
const indexes = new WeakMap<Translate, ReturnType<typeof buildIndex>>()

export function prepareSettingsSearch(t: Translate) {
  let index = indexes.get(t)
  if (!index) {
    index = buildIndex(t)
    indexes.set(t, index)
  }
  return index
}

export function searchSettings(query: string, t: Translate) {
  const matches = matchNormalizedSearch(query)
  const exact = query.trim().toLowerCase()
  const first: SearchResult[] = []
  const rest: SearchResult[] = []
  for (const { result, title, entries } of prepareSettingsSearch(t)) {
    const results = title === exact ? first : rest
    const categoryMatches = matches(title)
    if (categoryMatches) results.push(result)
    for (const entry of entries) {
      if (matches(categoryMatches ? entry.text : entry.scoped)) results.push(entry.result)
    }
  }
  return first.concat(rest)
}
