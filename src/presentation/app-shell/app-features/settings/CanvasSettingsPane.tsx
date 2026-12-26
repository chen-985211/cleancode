import { ContrastRow } from './InterfacePreferences'
import { TerminalCommandIcon } from '../../../shared/components/TerminalCommandIcon'
import { useI18n } from '../../../i18n/useI18n'
import { ApplicationSettingsSwitch } from '../../../shared/components/ApplicationSettingsSwitch'
import { ElasticSegmentedControl } from '../../../shared/components/ElasticSegmentedControl'
import type { CanvasNodeFocusMode } from './canvasNodeFocusPreference'

export function CanvasSettingsPane({
  zoomOnBlankClick,
  onZoomOnBlankClickChange,
  nodeFocusMode,
  onNodeFocusModeChange,
  followQuickExecutionTarget,
  onFollowQuickExecutionTargetChange,
  reduceVisualNoise,
  onReduceVisualNoiseChange
}: {
  readonly zoomOnBlankClick: boolean
  readonly onZoomOnBlankClickChange: (enabled: boolean) => void
  readonly nodeFocusMode: CanvasNodeFocusMode
  readonly onNodeFocusModeChange: (mode: CanvasNodeFocusMode) => void
  readonly followQuickExecutionTarget: boolean
  readonly onFollowQuickExecutionTargetChange: (followQuickExecutionTarget: boolean) => void
  readonly reduceVisualNoise: boolean
  readonly onReduceVisualNoiseChange: (reduceVisualNoise: boolean) => void
}) {
  const { t } = useI18n()
  const blankClickZoomDescriptionId = 'canvas-settings-blank-click-zoom-description'
  const visualNoiseDescriptionId = 'canvas-settings-visual-noise-description'
  const quickExecutionFollowDescriptionId = 'canvas-settings-quick-execution-follow-description'

  return (
    <div className="canvas-settings-pane">
      <header className="canvas-settings-pane__header">
        <h2>{t('settings.canvas.title')}</h2>
      </header>
      <ContrastRow />
      <section aria-labelledby="canvas-navigation-title">
        <h3 id="canvas-navigation-title" className="settings-group-title">
          {t('settings.canvas.navigation')}
        </h3>
        <div className="settings-group-surface">
          <section
            className="canvas-settings-positioning"
            aria-labelledby="canvas-node-focus-title"
          >
            <div className="canvas-settings-positioning__options">
              <h4 id="canvas-node-focus-title">{t('settings.canvas.nodeFocus')}</h4>
              <ElasticSegmentedControl
                labelledBy="canvas-node-focus-title"
                describedBy="canvas-node-focus-description"
                value={nodeFocusMode}
                onChange={onNodeFocusModeChange}
                options={(['center', 'preserve-view'] as const).map((mode) => ({
                  value: mode,
                  label: t(`settings.canvas.nodeFocus.${mode}`),
                  description: t(`settings.canvas.nodeFocus.${mode}Description`)
                }))}
              />
              <p
                id="canvas-node-focus-description"
                className="canvas-settings-positioning__description"
              >
                {t(`settings.canvas.nodeFocus.${nodeFocusMode}Description`)}
              </p>
            </div>
            <div
              className="canvas-focus-preview"
              role="img"
              aria-label={t(`settings.canvas.nodeFocus.${nodeFocusMode}`)}
              data-mode={nodeFocusMode}
            >
              <div className="canvas-focus-preview__world">
                <div className="canvas-focus-preview__target">
                  <TerminalCommandIcon size={16} aria-hidden="true" />
                </div>
              </div>
            </div>
          </section>
          <div className="canvas-settings-row">
            <span className="canvas-settings-row__copy">
              <strong>{t('settings.canvas.zoomOnBlankClick')}</strong>
              <span id={blankClickZoomDescriptionId}>
                {t('settings.canvas.zoomOnBlankClickDescription')}
              </span>
            </span>
            <ApplicationSettingsSwitch
              checked={zoomOnBlankClick}
              aria-describedby={blankClickZoomDescriptionId}
              label={t('settings.canvas.zoomOnBlankClick')}
              onClick={() => onZoomOnBlankClickChange(!zoomOnBlankClick)}
            />
          </div>
          <div className="canvas-settings-row">
            <span className="canvas-settings-row__copy">
              <strong>{t('settings.canvas.followQuickExecutionTarget')}</strong>
              <span id={quickExecutionFollowDescriptionId}>
                {t('settings.canvas.followQuickExecutionTargetDescription')}
              </span>
            </span>
            <ApplicationSettingsSwitch
              checked={followQuickExecutionTarget}
              aria-describedby={quickExecutionFollowDescriptionId}
              label={t('settings.canvas.followQuickExecutionTarget')}
              onClick={() => onFollowQuickExecutionTargetChange(!followQuickExecutionTarget)}
            />
          </div>
        </div>
      </section>
      <section aria-labelledby="canvas-details-title">
        <h3 id="canvas-details-title" className="settings-group-title">
          {t('settings.canvas.details')}
        </h3>
        <div className="settings-group-surface">
          <div className="canvas-settings-row">
            <span className="canvas-settings-row__copy">
              <strong>{t('settings.canvas.reduceVisualNoise')}</strong>
              <span id={visualNoiseDescriptionId}>
                {t('settings.canvas.reduceVisualNoiseDescription')}
              </span>
            </span>
            <ApplicationSettingsSwitch
              checked={reduceVisualNoise}
              aria-describedby={visualNoiseDescriptionId}
              label={t('settings.canvas.reduceVisualNoise')}
              onClick={() => onReduceVisualNoiseChange(!reduceVisualNoise)}
            />
          </div>
        </div>
      </section>
    </div>
  )
}
