import { useState, type RefObject } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import type { DiagramScene } from '../application/diagramLayout'
import { diagramRole, type Role } from '../application/diagramTrace'
import { DiagramReview, type ReviewProps } from './DiagramReview'
import { downloadDiagram } from './exportDiagram'
type Preset = 'classic' | 'blueprint' | 'paper'
export interface Appearance {
  preset: Preset
  only?: Role
}
interface ToolsProps extends ReviewProps {
  play: () => void
  scene: DiagramScene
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
  appearance,
  change,
  close,
  play,
  ...review
}: ToolsProps) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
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
    <div className="diagram-options nowheel">
      <div className="diagram-options-row">
        <strong>{t('canvas.diagram.style')}</strong>
        <button type="button" onClick={close}>
          {t('canvas.diagram.dismiss')}
        </button>
      </div>
      <div className="diagram-options-row">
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
          <div className="diagram-options-row">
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
        <button type="button" onClick={play}>
          {t('canvas.diagram.play')}
        </button>
      </div>
      <DiagramReview {...review} />
      <strong>{t('canvas.diagram.export')}</strong>
      <div className="diagram-options-row">
        <button type="button" aria-disabled={busy} onClick={() => void save('svg')}>
          {t('canvas.diagram.saveSvg')}
        </button>
        <button type="button" aria-disabled={busy} onClick={() => void save('png')}>
          {t('canvas.diagram.savePng')}
        </button>
      </div>
      {failed && <span role="alert">{t('canvas.diagram.failed')}</span>}
    </div>
  )
}
