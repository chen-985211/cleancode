import { memo, useId, useRef, type ReactNode } from 'react'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import { ElasticSegmentedControl } from '../../../../presentation/shared/components/ElasticSegmentedControl'
import type { ChoiceMenuInitialFocus } from '../../../../presentation/shared/menus/choiceMenuNavigation'
import { useSidebarPopup } from '../view-models/useSidebarPopoverPosition'
import type { ProjectStyle } from '../view-models/useProjectSidebarPreferences'
import { ProjectSidebarIcon } from './ProjectSidebarIcon'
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
  const {
    popup: initialFocus,
    point,
    setPopup: setInitialFocus
  } = useSidebarPopup<ChoiceMenuInitialFocus>()
  const open = initialFocus !== null
  const styles = {
    tabs: t('sidebar.tabs'),
    dropdown: t('sidebar.dropdown'),
    tree: t('sidebar.tree')
  }
  return (
    <>
      <div className="project-sidebar__device">
        <span>{t(navigator.platform.startsWith('Mac') ? 'sidebar.mac' : 'sidebar.computer')}</span>
        <TooltipLabel content={t('sidebar.style')}>
          <button
            ref={trigger}
            className="icon-button"
            type="button"
            aria-label={t('sidebar.style')}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={(event) => setInitialFocus(open ? null : 'container', event)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
              event.preventDefault()
              event.stopPropagation()
              setInitialFocus(event.key === 'ArrowDown' ? 'first' : 'last')
            }}
          >
            <ProjectSidebarIcon name="more" size={18} />
          </button>
        </TooltipLabel>
        <SidebarPopover
          anchor={trigger}
          point={point}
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
              <ProjectSidebarIcon
                name="check"
                size={14}
                style={{ visibility: style === key ? 'visible' : 'hidden' }}
              />
              {styles[key]}
            </button>
          ))}
        </SidebarPopover>
      </div>
      {navigation}
      <SidebarViews view={view} onView={onView} />
    </>
  )
}

// A project or Agent change should not force the segmented control to measure its layout.
const SidebarViews = memo(function SidebarViews({
  view,
  onView
}: {
  readonly view: View
  readonly onView: (view: View) => void
}) {
  const { t } = useI18n()
  const viewsLabel = useId()
  return (
    <>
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
})
