import type { DragEvent } from 'react'
import type { TodoSession } from './TodoSession'

const format = 'application/x-cleancode-todo'
// Only an opaque token leaves the drawer. Text, image data and paths stay out of native drag data.
let active: { token: string; session: TodoSession; id: string } | null = null

export function beginTodoDrag(
  event: DragEvent<HTMLDivElement>,
  session: TodoSession,
  id: string,
  title: string
) {
  const data = event.dataTransfer
  const token = crypto.randomUUID()
  data.setData(format, token)
  data.effectAllowed = 'copy'
  const row = event.currentTarget
  const doc = row.ownerDocument
  const preview = doc.createElement('div')
  preview.className = 'todo-drag-preview'
  preview.setAttribute('aria-hidden', 'true')
  const dot = row.querySelector('.todo-dot')
  if (dot) preview.append(dot.cloneNode(true))
  const label = doc.createElement('span')
  label.textContent = title
  preview.append(label)
  doc.body.append(preview)
  const source = row.getBoundingClientRect()
  const bounds = preview.getBoundingClientRect()
  const x = Math.max(0, Math.min(event.clientX - source.left, bounds.width - 6))
  const y = Math.max(0, Math.min(event.clientY - source.top, bounds.height - 6))
  preview.style.left = `${event.clientX - x}px`
  preview.style.top = `${event.clientY - y}px`
  data.setDragImage(preview, x, y)
  // Chromium snapshots the attached element after dragstart has returned.
  const frame = requestAnimationFrame(() => preview.remove())
  active = { token, session, id }
  return () => {
    cancelAnimationFrame(frame)
    preview.remove()
    if (active?.token === token) active = null
  }
}

export function isProjectTodoDrag(data: DataTransfer, projectId: string | undefined) {
  return !!active && active.session.projectId === projectId && data.types.includes(format)
}

export function takeTodoDrag(data: DataTransfer, projectId: string | undefined) {
  const source = active
  if (!source || !isProjectTodoDrag(data, projectId) || source.token !== data.getData(format))
    return null
  active = null
  return () => source.session.savedReference(source.id)
}
