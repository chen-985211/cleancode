import { useId, useState } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { ElasticSegmentedControl } from '../../../presentation/shared/components/ElasticSegmentedControl'
import { readTodoDropMode, writeTodoDropMode } from './todoDropPreference'

export function TodoSettingsPane() {
  const { t } = useI18n()
  const [mode, setMode] = useState(readTodoDropMode)
  const titleId = useId()
  const descriptionId = useId()
  return (
    <div className="pref-row" data-setting="todo.dropAction">
      <div>
        <strong id={titleId}>{t('todo.dropAction')}</strong>
        {mode === 'send' && <p id={descriptionId}>{t('todo.dropAction.sendDescription')}</p>}
      </div>
      <ElasticSegmentedControl
        labelledBy={titleId}
        describedBy={mode === 'send' ? descriptionId : undefined}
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
    </div>
  )
}
