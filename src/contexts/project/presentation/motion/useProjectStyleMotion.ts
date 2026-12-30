import { generateLinearEasing, spring } from 'motion'
import { useLayoutEffect, useRef } from 'react'
import type { ProjectStyle } from '../view-models/useProjectSidebarPreferences'

// Use the tab indicator's no-bounce spring for both axes.
const duration = 350
const curve = spring({ keyframes: [0, 1], duration, bounce: 0 })
const travel = {
  duration,
  easing: generateLinearEasing((t) => curve.next(t * duration).value, duration)
}
const enter = { duration: 220, easing: 'cubic-bezier(.23, 1, .32, 1)' }

export function projectSelection(list: HTMLElement) {
  return (
    list.querySelector<HTMLElement>(
      '.workspace-sessions-disclosure:not([inert]) .sidebar-session[aria-current="true"]'
    ) ?? list.querySelector<HTMLElement>('[aria-current="page"]')
  )
}

// Only the outgoing picker leaves a gap while the list closes ranks. Never
// duplicate the project tree, subscriptions or live controls.
function departingPicker(panel: HTMLElement) {
  const picker = panel.querySelector<HTMLElement>('.project-switch:not([inert])')
  if (!picker) return
  const preview = picker.cloneNode(true) as HTMLElement
  preview.inert = true
  preview.setAttribute('aria-hidden', 'true')
  preview.style.top = picker.offsetTop + 'px'
  preview.querySelectorAll('[id], [data-project-entry]').forEach((el) => {
    el.removeAttribute('id')
    el.removeAttribute('data-project-entry')
  })
  return { preview, top: picker.scrollTop }
}

function captureLayout(panel: HTMLElement, workspace: HTMLElement, next: ProjectStyle) {
  // Tree mode folds even the selected Agent. Anchor a row visible on both sides.
  const anchor =
    (next === 'tree'
      ? workspace.querySelector<HTMLElement>('[aria-current="page"]')
      : projectSelection(workspace)) ?? workspace
  const rect = anchor.getBoundingClientRect()
  const viewport = panel.querySelector('.project-list')!.getBoundingClientRect()
  const visible = rect.bottom > viewport.top && rect.top < viewport.bottom
  return {
    workspace,
    anchor,
    rect,
    visible,
    tree: panel.dataset.style === 'tree',
    leaving: departingPicker(panel)
  }
}

type Layout = ReturnType<typeof captureLayout>

function moveList(panel: HTMLElement, from: Layout) {
  const { workspace, anchor, rect, leaving } = from
  const area = panel.querySelector<HTMLElement>('.project-sidebar__workspace-area')!
  const picker = panel.querySelector<HTMLElement>(
    '.project-switch, .project-card__header[data-current]'
  )
  const list = panel.querySelector<HTMLElement>('.project-list')!
  // Resolve the final scroll position before measuring. Otherwise a late reveal
  // moves the whole spring by the height of all the preceding cards.
  if (panel.dataset.style === 'tree' && from.visible) {
    list.scrollTop += anchor.getBoundingClientRect().top - rect.top
  } else if (from.tree) list.scrollTop = 0
  anchor.scrollIntoView?.({ block: 'nearest' })
  const to = anchor.getBoundingClientRect()
  const dx = rect.left - to.left
  const dy = from.visible ? rect.top - to.top : 0
  const indent = getComputedStyle(workspace).marginLeft

  const animations: Animation[] = []
  if (dy) animations.push(area.animate({ transform: [`translateY(${dy}px)`, 'none'] }, travel))
  if (dx) {
    // Keep the right edge, branch actions and scrollbar in place.
    animations.push(
      workspace.animate({ marginLeft: [parseFloat(indent) + dx + 'px', indent] }, travel)
    )
  }
  if (picker)
    animations.push(
      picker.animate({ opacity: [0, 1], transform: ['translateY(8px) scale(.97)', 'none'] }, enter)
    )
  if (leaving) {
    const { preview, top } = leaving
    panel.append(preview)
    if (top) preview.scrollTop = top
    const exit = preview.animate(
      { opacity: [1, 0], transform: ['none', 'translateY(-4px) scale(.97)'] },
      { ...enter, duration: 140 }
    )
    exit.onfinish = () => preview.remove()
    animations.push(exit)
  }
  return animations
}

export function useProjectStyleMotion(style: ProjectStyle | null, active: string | undefined) {
  const panel = useRef<HTMLDivElement>(null)
  const origin = useRef<Layout | null>(null)

  // Capture only on explicit changes. A second choice before paint keeps the
  // original source, while one made mid-flight starts at the visible position.
  const capture = (next: ProjectStyle) => {
    const node = panel.current
    if (!style || next === style || !node?.animate || origin.current) return
    const workspace = document.getElementById('project-' + active + '-workspaces')
    if (workspace && node.contains(workspace)) origin.current = captureLayout(node, workspace, next)
  }

  useLayoutEffect(() => {
    const node = panel.current
    if (
      !style ||
      !node ||
      !origin.current ||
      origin.current.workspace.id !== 'project-' + active + '-workspaces' ||
      !node.contains(origin.current.anchor)
    ) {
      origin.current = null
      return
    }

    // One observation after layout and before paint avoids forcing tree layout
    // inside the click handler, even for a choice made during a frame.
    node.setAttribute('data-style-enter', '')
    let animations: Animation[] = []
    const finish = () => {
      for (const animation of animations) {
        animation.onfinish = null
        animation.cancel()
      }
      animations = []
      node.querySelector('.project-switch[inert]')?.remove()
      node.removeAttribute('data-style-enter')
    }
    const observer = new ResizeObserver(() => {
      observer.disconnect()
      const from = origin.current
      origin.current = null
      if (from && node.contains(from.anchor)) animations = moveList(node, from)
      if (animations.length) animations[0].onfinish = finish
      else finish()
    })
    observer.observe(node)
    return () => {
      observer.disconnect()
      finish()
    }
  }, [style, active])

  return { panel, capture, origin }
}
