import type { DragEvent, PointerEvent } from 'react'
import type {
  TodoAgentContent,
  TodoAgentSource,
  TodoAttachmentSelection
} from '../application/ProjectTodos'
import type { TodoSession } from './TodoSession'

const format = 'application/x-cleancode-todo'
type TodoDragSelection = TodoAttachmentSelection | { kind: 'text'; text: string }

// The private format carries only a token. Native text selections keep their usual drag formats.
let active: {
  token: string
  session: TodoSession
  id: string
  selection?: TodoDragSelection
} | null = null

function selectedRange(field: Element) {
  const selection = field.ownerDocument.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (field.contains(range.commonAncestorContainer)) return range
}

export function selectedTodoText(field: Element | null | undefined): string {
  if (!field?.hasAttribute('data-todo-text')) return ''
  if (field instanceof HTMLTextAreaElement)
    return field.value.slice(field.selectionStart, field.selectionEnd)
  return selectedRange(field)?.toString() ?? ''
}

export function todoTextAtPointer(event: PointerEvent): string {
  if (event.pointerType !== 'mouse' || event.button !== 0 || event.shiftKey || event.ctrlKey)
    return ''
  const field =
    event.target instanceof Element &&
    event.target.closest('.todo-title-slot, .todo-note-slot')?.querySelector('[data-todo-text]')
  if (!field) return ''
  const { clientX: x, clientY: y } = event
  if (field instanceof HTMLTextAreaElement) {
    const doc = field.ownerDocument
    if (doc.activeElement !== field || field.selectionStart === field.selectionEnd) return ''
    const caret = doc.caretPositionFromPoint?.(x, y)
    if (
      caret?.offsetNode !== field ||
      caret.offset < field.selectionStart ||
      caret.offset > field.selectionEnd
    )
      return ''
    // Text controls also report their last caret when the pointer is in empty space.
    const rect = caret.getClientRect()
    return rect && y >= rect.top && y <= rect.bottom && Math.abs(x - rect.left) <= rect.height / 2
      ? selectedTodoText(field)
      : ''
  }
  const range = selectedRange(field)
  if (!range) return ''
  return Array.from(range.getClientRects()).some(
    (rect) => x >= rect.left - 2 && x <= rect.right + 2 && y >= rect.top && y <= rect.bottom
  )
    ? range.toString()
    : ''
}

function selectionAt(origin: HTMLElement): TodoDragSelection | undefined {
  const text = selectedTodoText(origin.closest('[data-todo-text]'))
  if (text) return { kind: 'text', text }
  const { todoLink, todoImage } = origin.dataset
  if (todoLink) return { kind: 'link', url: todoLink }
  if (todoImage) return { kind: 'image', id: todoImage }
}

export function beginTodoDrag(
  event: DragEvent<HTMLDivElement>,
  session: TodoSession,
  id: string,
  title: string,
  saved: boolean,
  pickedText: string
) {
  const row = event.currentTarget
  // Native selection drags in read-only text can start on its text node.
  const target = event.target
  const origin = target instanceof Text ? target.parentElement : target
  if (!(origin instanceof HTMLElement) || !row.contains(origin)) return
  const selection: TodoDragSelection | undefined = pickedText
    ? { kind: 'text', text: pickedText }
    : selectionAt(origin)
  if (selection?.kind !== 'text' && !saved) return
  if (!selection && (!row.draggable || origin !== row)) return
  const data = event.dataTransfer
  const token = crypto.randomUUID()
  if (selection?.kind === 'text') {
    // A quick element drag may start after Chromium has collapsed the native selection.
    data.setData('text/plain', selection.text)
  } else {
    // Chromium supplies URL and HTML formats for a native link drag.
    if (selection) data.clearData()
    data.effectAllowed = selection ? 'copy' : 'copyMove'
  }
  data.setData(format, token)
  const doc = row.ownerDocument
  const preview = doc.createElement('div')
  preview.className = 'todo-drag-preview'
  preview.setAttribute('aria-hidden', 'true')
  const thumbnail =
    selection?.kind === 'image' && origin.closest('.todo-thumbnail-trigger')?.querySelector('img')
  if (thumbnail) preview.append(thumbnail.cloneNode())
  else {
    const dot = !selection && row.querySelector('.todo-dot')
    if (dot) preview.append(dot.cloneNode(true))
    const label = doc.createElement('span')
    if (selection?.kind === 'text') label.textContent = selection.text
    else label.textContent = selection?.kind === 'link' ? selection.url : title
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
  return async (prepare: (source: TodoAgentSource) => Promise<TodoAgentContent>) => {
    if (source.selection?.kind === 'text') return { text: source.selection.text, imagePaths: [] }
    const saved = await source.session.savedReference(source.id)
    const content = await prepare(
      source.selection ? { ...saved, selection: source.selection } : saved
    )
    const text = [content.title, content.note, ...content.links]
      .filter((part) => part.trim())
      .join('\n')
    return { text, imagePaths: content.imagePaths }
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
