import { useState } from 'react'
import { useI18n } from '../../../i18n/useI18n'
import {
  events,
  channels,
  readAlerts,
  saveAlerts
} from '../../../shared/notifications/alertPreferences'
import { PreferenceToggle, PreferenceGroup } from './PreferenceRow'
export function NotificationSettingsPane() {
  const { t } = useI18n()
  const [data, setData] = useState(readAlerts)
  const [failed, setFailed] = useState(false)
  function update(next: Partial<typeof data>) {
    const value = { ...data, ...next }
    setFailed(!saveAlerts(value))
    setData(value)
  }
  return (
    <div className="prefs-pane">
      <header>
        <h2>{t('settings.notify.title')}</h2>
        <p className="pref-page-hint">{t('settings.notify.hint')}</p>
      </header>
      <PreferenceGroup title={t('settings.notify.channels')} className="alerts-grid">
        <div>
          {t('settings.event.title')}
          {channels.map((channel) => (
            <strong key={channel}>{t(`settings.channel.${channel}`)}</strong>
          ))}
        </div>
        {events.map((event) => (
          <div key={event}>
            <span>{t(`settings.event.${event}`)}</span>
            {channels.map((channel, index) => (
              <label key={channel}>
                <input
                  type="checkbox"
                  aria-label={t('settings.channel.label', {
                    event: t(`settings.event.${event}`),
                    channel: t(`settings.channel.${channel}`)
                  })}
                  checked={Boolean(data[event] & (1 << index))}
                  onChange={() => update({ [event]: data[event] ^ (1 << index) })}
                />
              </label>
            ))}
          </div>
        ))}
      </PreferenceGroup>
      <PreferenceGroup title={t('settings.notify.filter')}>
        <PreferenceToggle
          title={t('settings.quiet')}
          description={t('settings.quietHint')}
          checked={data.quiet}
          change={(quiet) => update({ quiet })}
        />
        <PreferenceToggle
          title={t('settings.front')}
          checked={data.front}
          change={(front) => update({ front })}
        />
        <PreferenceToggle
          title={t('settings.other')}
          checked={data.other}
          change={(other) => update({ other })}
        />
      </PreferenceGroup>
      {failed && <p role="alert">{t('settings.saveError')}</p>}
    </div>
  )
}
