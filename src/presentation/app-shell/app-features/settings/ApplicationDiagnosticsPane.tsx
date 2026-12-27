import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/csr/ArrowSquareOut'
import { CopyIcon } from '@phosphor-icons/react/dist/csr/Copy'
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/csr/DownloadSimple'
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/csr/ShieldCheck'
import { useSyncExternalStore } from 'react'

import { useI18n } from '../../../i18n/useI18n'
import { formatApplicationDiagnosticsSummary } from './applicationDiagnosticsSummary'

const cleancodeBugReportUrl =
  'https://github.com/chen-985211/cleancode/issues/new?template=bug_report.yml'

type DiagnosticsState =
  | { operation: 'idle' | 'copying' | 'exporting' }
  | { operation: 'copied' | 'copyFailed' | 'exportFailed' }
  | { operation: 'exported'; fileName: string }

// A task outlives the pane. Only progress and the result label belong to the window.
class DiagnosticsTask {
  private state: DiagnosticsState = { operation: 'idle' }
  private readonly listeners = new Set<() => void>()
  readonly snapshot = () => this.state
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  get busy() {
    return this.state.operation === 'copying' || this.state.operation === 'exporting'
  }
  set(state: DiagnosticsState) {
    this.state = state
    for (const listener of this.listeners) listener()
  }
}
const tasks = new WeakMap<NonNullable<Window['cleancode']>, DiagnosticsTask>()
const unavailable = new DiagnosticsTask()

function taskFor(api: Window['cleancode']) {
  if (!api) return unavailable
  let task = tasks.get(api)
  if (!task) {
    task = new DiagnosticsTask()
    tasks.set(api, task)
  }
  return task
}

export function ApplicationDiagnosticsPane() {
  const { t } = useI18n()
  const diagnosticsApi = window.cleancode
  const task = taskFor(diagnosticsApi)
  const state = useSyncExternalStore(task.subscribe, task.snapshot)
  const { operation } = state
  const failed = operation === 'copyFailed' || operation === 'exportFailed'
  const feedback =
    state.operation === 'exported'
      ? t('settings.diagnostics.exported', { fileName: state.fileName })
      : operation === 'copied' || operation === 'copyFailed' || operation === 'exportFailed'
        ? t(`settings.diagnostics.${operation}`)
        : null
  const isAvailable =
    typeof diagnosticsApi?.getApplicationDiagnosticsSummary === 'function' &&
    typeof diagnosticsApi.exportApplicationDiagnostics === 'function'
  const isBusy = task.busy

  const copySummary = async (): Promise<void> => {
    if (!isAvailable || task.busy) return
    task.set({ operation: 'copying' })
    try {
      const summary = await diagnosticsApi.getApplicationDiagnosticsSummary()
      if (typeof window.navigator.clipboard?.writeText !== 'function') {
        throw new Error('Clipboard API unavailable')
      }
      await window.navigator.clipboard.writeText(formatApplicationDiagnosticsSummary(summary, t))
      task.set({ operation: 'copied' })
    } catch {
      task.set({ operation: 'copyFailed' })
    }
  }

  const exportDiagnostics = async (): Promise<void> => {
    if (!isAvailable || task.busy) return
    task.set({ operation: 'exporting' })
    try {
      const result = await diagnosticsApi.exportApplicationDiagnostics({
        buttonLabel: t('settings.diagnostics.dialogButton'),
        dialogTitle: t('settings.diagnostics.dialogTitle')
      })
      task.set(
        result.status === 'saved'
          ? { operation: 'exported', fileName: result.fileName }
          : { operation: 'idle' }
      )
    } catch {
      task.set({ operation: 'exportFailed' })
    }
  }

  return (
    <div className="application-diagnostics-pane" aria-busy={isBusy}>
      <header className="application-diagnostics-pane__header">
        <p>{t('settings.diagnostics.description')}</p>
      </header>
      <div className="application-diagnostics-pane__privacy">
        <ShieldCheckIcon size={18} weight="fill" aria-hidden="true" />
        <span>{t('settings.diagnostics.privacy')}</span>
      </div>
      <div className="application-diagnostics-actions">
        <section
          className="application-diagnostics-action"
          data-setting="settings.diagnostics.copySummary"
        >
          <div>
            <h3>{t('settings.diagnostics.copySummary')}</h3>
            <p>{t('settings.diagnostics.copyDescription')}</p>
          </div>
          <button
            className="application-diagnostics-action__control settings-action"
            type="button"
            disabled={!isAvailable || isBusy}
            onClick={() => void copySummary()}
          >
            <CopyIcon size={16} weight="bold" aria-hidden="true" />
            {operation === 'copying'
              ? t('settings.diagnostics.copying')
              : t('settings.diagnostics.copySummary')}
          </button>
        </section>
        <section
          className="application-diagnostics-action"
          data-setting="settings.diagnostics.export"
        >
          <div>
            <h3>{t('settings.diagnostics.export')}</h3>
            <p>{t('settings.diagnostics.exportDescription')}</p>
          </div>
          <button
            className="application-diagnostics-action__control settings-action"
            type="button"
            disabled={!isAvailable || isBusy}
            onClick={() => void exportDiagnostics()}
          >
            <DownloadSimpleIcon size={16} weight="bold" aria-hidden="true" />
            {operation === 'exporting'
              ? t('settings.diagnostics.exporting')
              : t('settings.diagnostics.export')}
          </button>
        </section>
        <section
          className="application-diagnostics-action"
          data-setting="settings.diagnostics.report"
        >
          <div>
            <h3>{t('settings.diagnostics.report')}</h3>
            <p>{t('settings.diagnostics.reportDescription')}</p>
          </div>
          <a
            className="application-diagnostics-action__control settings-action"
            href={cleancodeBugReportUrl}
            rel="noreferrer"
            target="_blank"
          >
            <ArrowSquareOutIcon size={16} weight="bold" aria-hidden="true" />
            {t('settings.diagnostics.openGitHub')}
          </a>
        </section>
      </div>
      {!isAvailable ? (
        <p className="application-diagnostics-pane__feedback" role="status">
          {t('settings.diagnostics.unavailable')}
        </p>
      ) : feedback ? (
        <p
          className={`application-diagnostics-pane__feedback application-diagnostics-pane__feedback--${failed ? 'error' : 'success'}`}
          role={failed ? 'alert' : 'status'}
        >
          {feedback}
        </p>
      ) : null}
    </div>
  )
}
