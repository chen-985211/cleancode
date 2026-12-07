import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'

import {
  createProjectSidebarMotionController,
  defaultProjectSidebarWidth
} from './projectSidebarMotion'
import type { TerminalRenderingWorkloadCoordinator } from '../../context-adapters/run/terminalRenderingWorkloadCoordinator'
import { usePrefersReducedMotion } from '../../../shared/hooks/usePrefersReducedMotion'

export interface ProjectSidebarMotionRefs {
  readonly expandedWidth: number
  readonly centerRef: RefObject<HTMLDivElement | null>
  readonly sidebarRef: RefObject<HTMLDivElement | null>
  readonly spatialRef: RefObject<HTMLDivElement | null>
  readonly statusbarRef: RefObject<HTMLElement | null>
  readonly titlebarRef: RefObject<HTMLDivElement | null>
  readonly taskAreaRef: RefObject<HTMLDivElement | null>
}

export function useProjectSidebarMotion(
  isCollapsed: boolean,
  workloadCoordinator?: Pick<TerminalRenderingWorkloadCoordinator, 'setSidebarMotionActive'>
): ProjectSidebarMotionRefs {
  const sidebarRef = useRef<HTMLDivElement | null>(null)
  const titlebarRef = useRef<HTMLDivElement | null>(null)
  const taskAreaRef = useRef<HTMLDivElement | null>(null)
  const spatialRef = useRef<HTMLDivElement | null>(null)
  const centerRef = useRef<HTMLDivElement | null>(null)
  const statusbarRef = useRef<HTMLElement | null>(null)
  const workloadCoordinatorRef = useRef(workloadCoordinator)
  workloadCoordinatorRef.current = workloadCoordinator
  const controller = useMemo(
    () =>
      createProjectSidebarMotionController({
        onMotionActiveChange: (isActive) =>
          workloadCoordinatorRef.current?.setSidebarMotionActive(isActive)
      }),
    []
  )
  const reducedMotion = usePrefersReducedMotion()
  const [expandedWidth, setExpandedWidth] = useState(defaultProjectSidebarWidth)

  useLayoutEffect(() => {
    // The sliding surface keeps its expanded border box even when its column is collapsed.
    const surface = sidebarRef.current
    if (!surface) return
    const measure = () => {
      const width = surface.getBoundingClientRect().width
      if (width > 0) setExpandedWidth(width)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(surface, { box: 'border-box' })
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    controller.intentChanged(
      {
        center: centerRef.current,
        sidebar: sidebarRef.current,
        spatial: spatialRef.current,
        statusbar: statusbarRef.current,
        minimap: spatialRef.current?.querySelector<HTMLElement>('.canvas-minimap-panel') ?? null,
        titlebar: titlebarRef.current,
        taskArea: taskAreaRef.current
      },
      {
        expandedWidth,
        isCollapsed,
        reducedMotion
      }
    )
  }, [controller, expandedWidth, isCollapsed, reducedMotion])

  useEffect(() => () => controller.dispose(), [controller])

  return {
    expandedWidth,
    centerRef,
    sidebarRef,
    spatialRef,
    statusbarRef,
    titlebarRef,
    taskAreaRef
  }
}
