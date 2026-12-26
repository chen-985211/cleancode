import {
  readAlerts,
  setNotificationScope,
  events,
  alertChannels
} from '../../../src/presentation/shared/notifications/alertPreferences'
it.each(events)('gates %s by channel, focus and project + workspace', (event) => {
  const scope = { projectId: 'one', workspaceId: 'a' }
  setNotificationScope(scope)
  const value = { ...readAlerts(), [event]: 7, other: true }
  expect(alertChannels(event, scope, value)).toMatchObject({
    app: false,
    system: false,
    sound: false
  })
  expect(alertChannels(event, { ...scope, projectId: 'two' }, value)).toMatchObject({
    app: true,
    system: true,
    sound: true
  })
  expect(
    alertChannels(event, { ...scope, workspaceId: 'b' }, { ...value, quiet: true })
  ).toMatchObject({ app: true, system: false, sound: false })
  setNotificationScope(null)
})
