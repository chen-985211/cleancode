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

export function matchSearch(query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  return (text: string) => {
    const normalized = text.toLowerCase()
    return terms.every((term) => normalized.includes(term))
  }
}

export interface SearchDestination {
  readonly pane: ApplicationSettingsPane
  readonly item?: MessageKey
}

export function searchSettings(query: string, t: Translate) {
  const matches = matchSearch(query)
  const exact = query.trim().toLowerCase()
  const panes = [...applicationSettingsPaneOrder]
  const exactPane = panes.findIndex((pane) => t(paneTitles[pane]).toLowerCase() === exact)
  if (exactPane > 0) panes.unshift(...panes.splice(exactPane, 1))
  return panes.flatMap((pane) => {
    const category = t(paneTitles[pane])
    const results: (SearchDestination & { label: string })[] = []
    const categoryMatches = matches(category)
    if (categoryMatches) results.push({ pane, label: category })
    for (const item of items[pane]) {
      const label = t(item)
      const keywords = aliases[item]?.map((key) => t(key)) ?? []
      const text = [label, ...keywords].join(' ')
      if (matches(text) || (!categoryMatches && matches(category + ' ' + text)))
        results.push({ pane, item, label })
    }
    return results
  })
}
