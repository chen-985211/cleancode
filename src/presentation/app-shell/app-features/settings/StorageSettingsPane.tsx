import { useState, useEffect } from 'react'
import type { WorkspaceUsage, StorageApi } from '../../../../platform/ipc/desktopPreferences'
import { useI18n } from '../../../i18n/useI18n'
import { PreferenceRow, PreferenceSelect, PreferenceGroup } from './PreferenceRow'
import { useDesktopPreferences } from './useDesktopPreferences'
function format(bytes: number) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  const i = Math.min(units.length - 1, Math.floor(Math.log2(Math.max(1, bytes)) / 10))
  return Number((bytes / 1024 ** i).toFixed(2)) + ' ' + units[i]
}
export function StorageSettingsPane() {
  const { t } = useI18n()
  const api = window.cleancode?.storage
  const { data, pending, update, failed } = useDesktopPreferences()
  const [info, setInfo] = useState<Awaited<ReturnType<StorageApi['info']>>>()
  const [usage, setUsage] = useState<readonly WorkspaceUsage[]>()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState<'clear' | 'scan' | null>(null)
  const [error, setError] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    if (api)
      void api
        .info()
        .then((next) => {
          if (active) {
            setInfo(next)
            setError(false)
          }
        })
        .catch(() => {
          if (active) setError(true)
        })
    return () => {
      active = false
    }
  }, [api, attempt])
  async function run(action: 'clear' | 'scan') {
    if (!api || busy) return
    setBusy(action)
    setError(false)
    try {
      if (action === 'scan') setUsage(await api.usage())
      else if (info && confirm) {
        const cache = await api.clear()
        setInfo({ ...info, cache })
        setConfirm(false)
      }
    } catch {
      setError(true)
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="prefs-pane">
      <header>
        <h2>{t('settings.storage.title')}</h2>
      </header>
      {!api ? (
        <small>{t('settings.desktopOnly')}</small>
      ) : (
        <>
          <PreferenceGroup title={t('settings.storage.workspaces')}>
            <PreferenceRow
              title={t('settings.storage.size')}
              description={t('settings.storage.files')}
            >
              <button className="pref-action" disabled={!!busy} onClick={() => void run('scan')}>
                {busy === 'scan' ? t('settings.storage.wait') : t('settings.storage.scan')}
              </button>
            </PreferenceRow>
            {usage?.map(({ name, bytes, partial }, i) => (
              <PreferenceRow
                key={i}
                title={name}
                description={partial ? t('settings.storage.partial') : undefined}
              >
                <span>{format(bytes)}</span>
              </PreferenceRow>
            ))}
            {usage?.length === 0 && (
              <div className="pref-row" role="status">
                {t('settings.storage.empty')}
              </div>
            )}
          </PreferenceGroup>
          {info && (
            <PreferenceGroup title={t('settings.storage.local')}>
              <PreferenceRow title={t('settings.storage.directory')}>
                <code className="pref-data-path">{info.directory}</code>
              </PreferenceRow>
              <PreferenceRow
                title={t('settings.storage.cache')}
                description={confirm ? t('settings.storage.question') : undefined}
              >
                <span role="status">{format(info.cache)}</span>
                {confirm ? (
                  <>
                    <button
                      className="pref-action"
                      disabled={!!busy}
                      onClick={() => setConfirm(false)}
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      className="pref-action"
                      disabled={!!busy}
                      onClick={() => void run('clear')}
                    >
                      {t('settings.storage.confirm')}
                    </button>
                  </>
                ) : (
                  <button
                    className="pref-action"
                    disabled={!!busy}
                    onClick={() => setConfirm(true)}
                  >
                    {t('settings.storage.clear')}
                  </button>
                )}
              </PreferenceRow>
            </PreferenceGroup>
          )}
          {error && (
            <div role="alert">
              {t('settings.storage.failed')}{' '}
              {!info && (
                <button className="pref-action" onClick={() => retry(attempt + 1)}>
                  {t('settings.storage.retry')}
                </button>
              )}
            </div>
          )}
          <PreferenceGroup title={t('settings.storage.logs')} disabled={pending}>
            <PreferenceSelect
              title={t('settings.storage.retention')}
              description={t('settings.storage.retentionNote')}
              value={data.retention}
              choices={[
                ['keep', t('settings.storage.keep')],
                ...(['7', '14', '30'] as const).map(
                  (count) => [count, t('settings.storage.days', { count })] as const
                )
              ]}
              change={(retention) => void update({ retention })}
            />
          </PreferenceGroup>
          {failed && <p role="alert">{t('settings.saveError')}</p>}
        </>
      )}
    </div>
  )
}
