import { useState } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { ElasticSegmentedControl } from '../../../presentation/shared/components/ElasticSegmentedControl'
import { readTodoDropMode, writeTodoDropMode } from './todoDropPreference'

export function TodoSettingsPane() {
  const { t } = useI18n()
  const [mode, setMode] = useState(readTodoDropMode)
  return (
    <div className="canvas-settings-pane">
      <header className="canvas-settings-pane__header">
        <h2>{t('todo.settings')}</h2>
      </header>
      <section className="canvas-settings-positioning" aria-labelledby="todo-drop-action">
        <h3 id="todo-drop-action">{t('todo.dropAction')}</h3>
        <ElasticSegmentedControl
          labelledBy="todo-drop-action"
          describedBy="todo-drop-description"
          value={mode}
          options={(['fill', 'send'] as const).map((value) => ({
            value,
            label: t(`todo.dropAction.${value}`)
          }))}
          onChange={(value) => {
            writeTodoDropMode(value)
            setMode(value)
          }}
        />
        <p id="todo-drop-description" className="canvas-settings-positioning__description">
          {t(
            mode === 'send' ? 'todo.dropAction.sendDescription' : 'todo.dropAction.fillDescription'
          )}
        </p>
      </section>
    </div>
  )
}
