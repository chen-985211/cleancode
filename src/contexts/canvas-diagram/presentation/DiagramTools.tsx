import { useState, type RefObject } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { WorkbenchIcon } from '../../../presentation/shared/components/WorkbenchIcons'
import { DiagramGlyph, DiagramIconButton } from './DiagramGlyph'
import type { DiagramScene } from '../application/diagramLayout'
import { diagramRole, type Role } from '../application/diagramTrace'
import { DiagramPanel, type DiagramViewport } from './DiagramPanel'
import { useDiagramReview, type ReviewProps } from './DiagramReview'
import { downloadDiagram } from './exportDiagram'
type Preset = 'classic' | 'blueprint' | 'paper'
export interface Appearance {
  preset: Preset
  only?: Role
}
interface ToolsProps extends ReviewProps {
  play: () => void
  scene: DiagramScene
  viewport?: DiagramViewport
  toolsLeft: number
  root: RefObject<HTMLElement | null>
  title: string
  appearance: Appearance
  change: (value: Appearance) => void
  close: () => void
}
export function DiagramTools({
  root,
  title,
  scene,
  viewport,
  toolsLeft,
  appearance,
  change,
  close,
  play,
  ...review
}: ToolsProps) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const { buttons, report, onKeyDown } = useDiagramReview(review)
  const roles = [...new Set(scene.nodes.map((n) => diagramRole(scene, n.item)))]
  async function save(format: 'svg' | 'png') {
    if (!root.current || busy) return
    setBusy(true)
    setFailed(false)
    try {
      await downloadDiagram(root.current, title, format)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <DiagramPanel scene={scene} viewport={viewport} toolsLeft={toolsLeft} report={report}>
      <div className="diagram-options nowheel" onKeyDown={onKeyDown}>
        <div className="diagram-options-row">
          <strong>{t('canvas.diagram.style')}</strong>
          <button
            type="button"
            onClick={close}
            aria-label={t('canvas.diagram.dismiss')}
            title={t('canvas.diagram.dismiss')}
          >
            <WorkbenchIcon role="diagram-close" size={16} />
          </button>
        </div>
        <div
          className="diagram-options-row diagram-options-style"
          role="group"
          aria-label={t('canvas.diagram.style')}
        >
          {(['classic', 'blueprint', 'paper'] as const).map((preset) => (
            <button
              type="button"
              key={preset}
              aria-pressed={appearance.preset === preset}
              onClick={() => change({ ...appearance, preset })}
            >
              {t(`canvas.diagram.${preset}`)}
            </button>
          ))}
        </div>
        {roles.length > 1 && (
          <>
            <strong>{t('canvas.diagram.filter')}</strong>
            <div
              className="diagram-options-row diagram-options-filter"
              role="group"
              aria-label={t('canvas.diagram.filter')}
            >
              {[undefined, ...roles].map((only) => (
                <button
                  type="button"
                  key={only ?? 'all'}
                  aria-pressed={appearance.only === only}
                  onClick={() => change({ ...appearance, only })}
                >
                  {t(`canvas.diagram.${only ?? 'all'}`)}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="diagram-options-row">
          <DiagramIconButton type="button" onClick={play}>
            <DiagramGlyph name="play" size={14} />
            {t('canvas.diagram.play')}
          </DiagramIconButton>
        </div>
        {buttons}
        <strong>{t('canvas.diagram.export')}</strong>
        <div className="diagram-options-row" role="group" aria-label={t('canvas.diagram.export')}>
          <DiagramIconButton type="button" aria-disabled={busy} onClick={() => void save('svg')}>
            <DiagramGlyph name="download" size={14} />
            {t('canvas.diagram.saveSvg')}
          </DiagramIconButton>
          <DiagramIconButton type="button" aria-disabled={busy} onClick={() => void save('png')}>
            <DiagramGlyph name="download" size={14} />
            {t('canvas.diagram.savePng')}
          </DiagramIconButton>
        </div>
        {failed && <span role="alert">{t('canvas.diagram.failed')}</span>}
      </div>
    </DiagramPanel>
  )
}
