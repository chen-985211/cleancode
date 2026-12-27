import { saveLocalPreference } from '../localPreferenceWrites'
import type { Translate } from '../../i18n/messages'
export const events = ['done', 'input', 'approval', 'succeeded', 'failed', 'service'] as const
export const channels = ['app', 'system', 'sound'] as const
type AlertEvent = (typeof events)[number]
const defaults = {
  done: 3,
  input: 3,
  approval: 7,
  succeeded: 1,
  failed: 3,
  service: 3,
  quiet: false,
  front: true,
  other: false
}
const key = 'cleancode.alerts.v1'
let unsaved: typeof defaults | undefined
export function readAlerts() {
  if (unsaved) return unsaved
  const value = { ...defaults }
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '{}')
    for (const event of events)
      if (Number.isInteger(data[event]) && data[event] >= 0 && data[event] <= 7)
        value[event] = data[event]
    for (const mode of ['quiet', 'front', 'other'] as const)
      if (typeof data[mode] === 'boolean') value[mode] = data[mode]
  } catch {
    /* Use defaults. */
  }
  return value
}
let preferences = readAlerts()
export function saveAlerts(data: typeof preferences) {
  preferences = data
  unsaved = data
  saveLocalPreference('notifications', () => {
    localStorage.setItem(key, JSON.stringify(data))
    unsaved = undefined
  })
}
type Scope = { readonly projectId: string; readonly workspaceId: string }
let current: Scope | null = null
export function setNotificationScope(scope: Scope | null) {
  current = scope
}
export function alertChannels(event: AlertEvent, scope: Scope, value = preferences) {
  const bits =
    value.other &&
    scope.projectId === current?.projectId &&
    scope.workspaceId === current.workspaceId
      ? 0
      : value[event]
  return {
    app: Boolean(bits & 1),
    system: !value.quiet && Boolean(bits & 2),
    sound: !value.quiet && Boolean(bits & 4),
    front: value.front
  }
}
export function sendAlert(event: AlertEvent, scope: Scope, t: Translate) {
  const { app, ...desktop } = alertChannels(event, scope)
  if (desktop.system || desktop.sound)
    void window.cleancode?.preferences
      ?.alert?.({ ...desktop, title: t(`settings.event.${event}`) })
      .catch(() => undefined)
  return app
}
