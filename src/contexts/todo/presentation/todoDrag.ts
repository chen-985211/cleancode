import type { DragEvent } from 'react'
import type { TodoAttachmentSelection } from '../application/ProjectTodos'
import type { TodoSession } from './TodoSession'

const format = 'application/x-cleancode-todo'
// Only an opaque token leaves the drawer. Text, image data and paths stay out of native drag data.
let active: {
  token: string
  session: TodoSession
  id: string
  selection?: TodoAttachmentSelection
} | null = null

export function beginTodoDrag(
  event: DragEvent<HTMLDivElement>,
  session: TodoSession,
  id: string,
  title: string,
  selection?: TodoAttachmentSelection
) {
  const data = event.dataTransfer
  const token = crypto.randomUUID()
  // Chromium supplies URL and HTML formats for a native link drag.
  if (selection) data.clearData()
  data.setData(format, token)
  data.effectAllowed = selection ? 'copy' : 'copyMove'
  const row = event.currentTarget
  const doc = row.ownerDocument
  const preview = doc.createElement('div')
  preview.className = 'todo-drag-preview'
  preview.setAttribute('aria-hidden', 'true')
  const origin = event.target instanceof Element ? event.target : row
  const thumbnail =
    selection?.kind === 'image' && origin.closest('.todo-thumbnail-trigger')?.querySelector('img')
  if (thumbnail) preview.append(thumbnail.cloneNode())
  else {
    const dot = !selection && row.querySelector('.todo-dot')
    if (dot) preview.append(dot.cloneNode(true))
    const label = doc.createElement('span')
    label.textContent = selection?.kind === 'link' ? selection.url : title
    preview.append(label)
  }
  doc.body.append(preview)
  const source = origin.getBoundingClientRect()
  const bounds = preview.getBoundingClientRect()
  const x = Math.max(0, Math.min(event.clientX - source.left, bounds.width - 6))
  const y = Math.max(0, Math.min(event.clientY - source.top, bounds.height - 6))
  preview.style.left = `${event.clientX - x}px`
  preview.style.top = `${event.clientY - y}px`
  data.setDragImage(preview, x, y)
  // Chromium snapshots the attached element after dragstart has returned.
  const frame = requestAnimationFrame(() => preview.remove())
  active = { token, session, id, selection }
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
  return async () => {
    const saved = await source.session.savedReference(source.id)
    return source.selection ? { ...saved, selection: source.selection } : saved
  }
}

export function draggedTodoRow(data: DataTransfer, session: TodoSession, dropping: boolean) {
  const source = active
  if (!source || source.selection || source.session !== session || !data.types.includes(format))
    return null
  if (dropping) {
    if (data.getData(format) !== source.token) return null
    active = null
  }
  return source.id
}
