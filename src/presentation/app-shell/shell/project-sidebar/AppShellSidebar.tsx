import type { ComponentProps, ReactNode, Ref } from 'react'
import { ProjectSidebar } from '../../../../contexts/project/presentation/components/ProjectSidebar'
import type { WorkbenchSnapshot } from '../../types/workbenchSnapshot'
import { ProjectSidebarToggle } from './ProjectSidebarToggle'
import { ApplicationUpdateControl } from '../../app-features/updates/ApplicationUpdateControl'

interface AppShellSidebarProps extends Omit<
  ComponentProps<typeof ProjectSidebar<WorkbenchSnapshot>>,
  'motionSurfaceRef' | 'footer'
> {
  readonly settings?: ReactNode
  readonly isCollapsed: boolean
  readonly toggleRef: Ref<HTMLButtonElement>
  readonly motion: {
    readonly titlebarRef: Ref<HTMLDivElement>
    readonly sidebarRef: Ref<HTMLDivElement>
    readonly taskAreaRef?: Ref<HTMLDivElement>
  }
  readonly toggleTooltip: string
  readonly onToggle: () => void
}

export function AppShellSidebar({
  settings,
  toggleRef,
  motion,
  toggleTooltip,
  onToggle,
  ...sidebar
}: AppShellSidebarProps) {
  return (
    <div className="project-sidebar-column">
      <ProjectSidebarToggle
        buttonRef={toggleRef}
        isCollapsed={sidebar.isCollapsed}
        motionSurfaceRef={motion.titlebarRef}
        shortcutTooltip={toggleTooltip}
        onToggle={onToggle}
      />
      <ProjectSidebar
        {...sidebar}
        footer={
          <div className="project-sidebar-footer">
            {settings}
            <ApplicationUpdateControl />
          </div>
        }
        motionSurfaceRef={motion.sidebarRef}
      />
    </div>
  )
}
