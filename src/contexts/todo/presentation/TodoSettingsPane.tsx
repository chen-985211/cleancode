import { useState } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { ElasticSegmentedControl } from '../../../presentation/shared/components/ElasticSegmentedControl'
import { readTodoDropMode, writeTodoDropMode } from './todoDropPreference'
import './todo-settings.css'

export function TodoSettingsPane() {
  const { t } = useI18n()
  const [mode, setMode] = useState(readTodoDropMode)
  return (
    <div className="todo-settings-pane">
      <header className="todo-settings-pane__header">
        <h2>{t('todo.settings')}</h2>
      </header>
      <section className="todo-settings-drop" aria-labelledby="todo-drop-action">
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
        <p id="todo-drop-description" className="todo-settings-drop__description">
          {t(
            mode === 'send' ? 'todo.dropAction.sendDescription' : 'todo.dropAction.fillDescription'
          )}
        </p>
      </section>
    </div>
  )
}
