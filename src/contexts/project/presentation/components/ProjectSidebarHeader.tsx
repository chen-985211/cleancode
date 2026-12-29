import { useId, useRef, useState, type ReactNode } from 'react'
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check'
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree'
import { LaptopIcon } from '@phosphor-icons/react/dist/csr/Laptop'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import { ElasticSegmentedControl } from '../../../../presentation/shared/components/ElasticSegmentedControl'
import type { ChoiceMenuInitialFocus } from '../../../../presentation/shared/menus/choiceMenuNavigation'
import type { ProjectStyle } from '../view-models/useProjectSidebarPreferences'
import { SidebarPopover } from './SidebarPopover'

type View = 'projects' | 'sessions'

export function ProjectSidebarHeader({
  style,
  view,
  navigation,
  onView,
  onStyle
}: {
  readonly style: ProjectStyle
  readonly view: View
  readonly navigation?: ReactNode
  readonly onView: (view: View) => void
  readonly onStyle: (style: ProjectStyle) => void
}) {
  const { t } = useI18n()
  const trigger = useRef<HTMLButtonElement>(null)
  const [initialFocus, setInitialFocus] = useState<ChoiceMenuInitialFocus | null>(null)
  const open = initialFocus !== null
  const viewsLabel = useId()
  const styles = {
    tabs: t('sidebar.tabs'),
    dropdown: t('sidebar.dropdown'),
    tree: t('sidebar.tree')
  }
  return (
    <>
      <div className="project-sidebar__device">
        <LaptopIcon size={17} aria-hidden="true" />
        <span>{t('sidebar.computer')}</span>
        <TooltipLabel content={t('sidebar.style')}>
          <button
            ref={trigger}
            className="icon-button"
            type="button"
            aria-label={t('sidebar.style')}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setInitialFocus(open ? null : 'container')}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
              event.preventDefault()
              event.stopPropagation()
              setInitialFocus(event.key === 'ArrowDown' ? 'first' : 'last')
            }}
          >
            <DotsThreeIcon size={18} weight="bold" aria-hidden="true" />
          </button>
        </TooltipLabel>
        <SidebarPopover
          anchor={trigger}
          align="end"
          label={t('sidebar.style')}
          open={open}
          initialFocus={initialFocus ?? 'container'}
          onClose={() => setInitialFocus(null)}
        >
          <span className="sidebar-popover__label">{t('sidebar.style')}</span>
          {(['tabs', 'dropdown', 'tree'] as const).map((key) => (
            <button
              type="button"
              key={key}
              role="menuitemradio"
              aria-checked={style === key}
              onClick={() => {
                setInitialFocus(null)
                onStyle(key)
                trigger.current?.focus()
              }}
            >
              <CheckIcon
                size={14}
                aria-hidden="true"
                style={{ visibility: style === key ? 'visible' : 'hidden' }}
              />
              {styles[key]}
            </button>
          ))}
        </SidebarPopover>
      </div>
      {navigation}
      <span className="sr-only" id={viewsLabel}>
        {t('sidebar.views')}
      </span>
      <ElasticSegmentedControl<View>
        value={view}
        labelledBy={viewsLabel}
        onChange={onView}
        options={[
          { value: 'projects', label: t('sidebar.projects') },
          { value: 'sessions', label: t('sidebar.sessions') }
        ]}
      />
    </>
  )
}
