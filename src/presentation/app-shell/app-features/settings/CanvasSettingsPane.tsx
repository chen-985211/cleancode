import { ContrastRow } from './InterfacePreferences'
import { TerminalCommandIcon } from '../../../shared/components/TerminalCommandIcon'
import { useI18n } from '../../../i18n/useI18n'
import { useId } from 'react'
import { PreferenceGroup, PreferenceRow, PreferenceToggle } from './PreferenceRow'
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
  const titleId = useId()
  const descriptionId = useId()
  const modes = (['center', 'preserve-view'] as const).map((mode) => ({
    value: mode,
    label: t(`settings.canvas.nodeFocus.${mode}`),
    description: t(`settings.canvas.nodeFocus.${mode}Description`)
  }))
  return (
    <PreferenceGroup title={t('settings.canvas.title')} className="canvas-settings">
      <div className="canvas-settings-preview">
        <div className="canvas-settings-controls">
          <ContrastRow />
          <PreferenceRow
            title={t('settings.canvas.nodeFocus')}
            titleId={titleId}
            description={t(`settings.canvas.nodeFocus.${nodeFocusMode}Description`)}
            descriptionId={descriptionId}
          >
            <ElasticSegmentedControl
              labelledBy={titleId}
              describedBy={descriptionId}
              value={nodeFocusMode}
              onChange={onNodeFocusModeChange}
              options={modes}
            />
          </PreferenceRow>
        </div>
        <div
          className="canvas-focus-preview"
          role="img"
          aria-label={t('settings.canvas.preview')}
          aria-description={t(`settings.canvas.nodeFocus.${nodeFocusMode}`)}
          data-mode={nodeFocusMode}
        >
          <div className="canvas-focus-preview__world">
            <div className="canvas-focus-preview__target">
              <TerminalCommandIcon size={16} aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>
      <PreferenceToggle
        title={t('settings.canvas.zoomOnBlankClick')}
        description={t('settings.canvas.zoomOnBlankClickDescription')}
        checked={zoomOnBlankClick}
        change={onZoomOnBlankClickChange}
      />
      <PreferenceToggle
        title={t('settings.canvas.followQuickExecutionTarget')}
        description={t('settings.canvas.followQuickExecutionTargetDescription')}
        checked={followQuickExecutionTarget}
        change={onFollowQuickExecutionTargetChange}
      />
      <PreferenceToggle
        title={t('settings.canvas.reduceVisualNoise')}
        description={t('settings.canvas.reduceVisualNoiseDescription')}
        checked={reduceVisualNoise}
        change={onReduceVisualNoiseChange}
      />
    </PreferenceGroup>
  )
}
