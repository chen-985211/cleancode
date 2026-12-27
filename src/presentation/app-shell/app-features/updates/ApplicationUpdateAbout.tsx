import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowsClockwise'
import type { ApplicationUpdateSnapshot } from '../../../../platform/ipc/applicationUpdateChannels'
import type { Translate } from '../../../i18n/messages'
import { useI18n } from '../../../i18n/useI18n'
import { TooltipLabel } from '../../../shared/components/Tooltip'
import { unavailableUpdate, useApplicationUpdate } from './useApplicationUpdate'

export function ApplicationUpdateAbout() {
  const { snapshot, actionFailed, manualCheck, check } = useApplicationUpdate()
  const { t } = useI18n()
  const label = t('update.check')
  const canCheck =
    manualCheck !== 'checking' &&
    (snapshot.status === 'idle' ||
      snapshot.error === 'check' ||
      (actionFailed && snapshot === unavailableUpdate))
  const detail = actionFailed
    ? t('update.checkError')
    : manualCheck === 'checking'
      ? t('update.checking')
      : updateStatusHint(snapshot, t)
  return (
    <>
      <TooltipLabel
        side="right"
        content={
          detail ? (
            <>
              {label}
              <br />
              {detail}
            </>
          ) : (
            label
          )
        }
      >
        <button
          type="button"
          className="icon-button icon-button--small application-update-about"
          aria-label={label}
          aria-disabled={!canCheck || undefined}
          aria-busy={manualCheck === 'checking' || undefined}
          onClick={canCheck ? check : undefined}
        >
          <ArrowsClockwiseIcon size={16} weight="bold" aria-hidden="true" />
        </button>
      </TooltipLabel>
      {manualCheck === 'current' && (
        <span role="status" className="about-settings-current">
          {t('update.current')}
        </span>
      )}
    </>
  )
}

function updateStatusHint(snapshot: ApplicationUpdateSnapshot, t: Translate) {
  switch (snapshot.status) {
    case 'idle':
      return
    case 'unavailable':
      return t('update.unavailable')
    case 'checking':
      return t('update.checking')
    case 'available':
      return t('update.availableVersion', { version: snapshot.version ?? '' })
    case 'downloading':
    case 'verifying':
      return t('update.progressLabel', { percent: Math.floor(snapshot.percent ?? 0) })
    case 'ready':
      return t('update.readyVersion', { version: snapshot.version ?? '' })
    case 'installing':
      return t('update.installing')
    case 'error':
      return t(snapshot.error === 'install' ? 'update.installError' : 'update.checkError')
  }
}
