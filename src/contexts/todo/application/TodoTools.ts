import { TodoError } from './errors/TodoErrors'
import {
  applyTodoGroupOrder,
  hasTodoContent,
  httpLink,
  todoStates,
  todoRowLabel,
  todosInStatus,
  updateTodoList,
  type TodoDraft,
  type TodoItem,
  type TodoState
} from '../domain/ProjectTodoList'
import type { TodoRepository } from './ProjectTodos'

interface TodoReference {
  id: string
  revision: number
}
interface TodoFields {
  branchName?: string
  text?: string
  note?: string
  links?: string[]
  status?: TodoState
}
export interface InspectTodosInput {
  includeBranchName?: boolean
  id?: string
  status?: TodoState | 'unfinished' | 'all'
  offset?: number
  limit?: number
}
export interface CreateTodosInput {
  items: (TodoFields & { text: string; id?: string })[]
}
export interface UpdateTodosInput {
  items: (TodoFields & TodoReference)[]
}
export interface ReorderTodosInput {
  status: TodoState
  items: TodoReference[]
}
export interface MergeTodosInput {
  items: TodoReference[]
  text?: string
  note?: string
}
interface TodoRowSummary extends TodoReference {
  text: string
  status: TodoState
}
export interface TodoMergePreviewRow {
  id: string
  text: string
  label?: string
  imageCount?: number
}
export interface TodoToolResult {
  type: 'todos'
  items: (TodoRowSummary &
    Partial<
      Pick<
        TodoItem,
        'createdAt' | 'completedAt' | 'note' | 'links' | 'images' | 'mergedFrom' | 'branchName'
      >
    >)[]
  total?: number
  nextOffset?: number
}
function summary(item: TodoItem): TodoRowSummary {
  return { id: item.id, revision: item.revision ?? 1, text: item.text, status: item.status }
}
function invalid(message: string): never {
  throw new TodoError('TODO_INVALID_EDIT', message)
}
/** Keep existing on-disk spellings addressable while treating new UUIDs as case-insensitive. */
function rowLookup(rows: TodoItem[]) {
  const folded = new Map<string, TodoItem | null>()
  for (const row of rows) {
    const key = row.id.toLowerCase()
    folded.set(key, folded.has(key) ? null : row)
  }
  return (id: string) => {
    const match = folded.get(id.toLowerCase())
    if (match === null)
      invalid('Two existing tasks share this UUID. Resolve the duplicate in the desktop list.')
    return match
  }
}
function selected(rows: TodoItem[], refs: TodoReference[], min = 1) {
  if (refs.length < min || new Set(refs.map((ref) => ref.id.toLowerCase())).size !== refs.length)
    invalid('Select distinct TODO rows.')
  const find = rowLookup(rows)
  return refs.map((ref) => {
    const row = find(ref.id)
    if (!row || (row.revision ?? 1) !== ref.revision)
      throw new TodoError(
        'TODO_CHANGED',
        'A selected TODO changed or was removed. Inspect the list again.',
        { id: ref.id }
      )
    return row
  })
}
function validateContent(draft: TodoDraft) {
  if (!hasTodoContent(draft)) invalid('A TODO must retain some content.')
  if (draft.links.some((link) => !httpLink(link))) invalid('TODO links must be HTTP or HTTPS URLs.')
  return draft
}
function mergedTitle(rows: TodoItem[], text?: string) {
  return text?.trim() || rows.find((row) => row.text.trim())?.text || ''
}
function mergeRows(items: TodoItem[], input: MergeTodosInput) {
  const sources = selected(items, input.items, 2)
  const first = sources[0]!
  const text = mergedTitle(sources, input.text)
  const status = sources.some((row) => row.status === 'active')
    ? 'active'
    : sources.some((row) => row.status === 'todo')
      ? 'todo'
      : 'done'
  const notes = [
    input.note,
    ...sources.map((row) =>
      [row.text && row.text !== text ? row.text : '', row.note].filter(Boolean).join('\n')
    )
  ]
  const note = [...new Set(notes.filter((part): part is string => !!part))].join('\n\n')
  const draft = {
    ...first,
    text,
    note,
    status,
    links: sources.flatMap((row) => row.links),
    images: sources.flatMap((row) => row.images)
  } satisfies TodoDraft
  const removed = new Set(sources.slice(1).map((row) => row.id))
  const mergedFrom = [
    ...new Set(
      [
        ...(first.mergedFrom ?? []),
        ...sources.slice(1).flatMap((row) => [row.id, ...(row.mergedFrom ?? [])])
      ].map((id) => id.toLowerCase())
    )
  ]
  return updateTodoList(
    items.filter((row) => !removed.has(row.id)),
    draft,
    Date.now()
  ).map((row) =>
    row.id === first.id ? { ...row, mergedFrom, revision: (first.revision ?? 1) + 1 } : row
  )
}

export class TodoTools {
  constructor(private readonly repository: TodoRepository) {}
  async inspect(
    projectId: string,
    input: InspectTodosInput,
    permission?: AbortSignal
  ): Promise<TodoToolResult> {
    const rows = await this.repository.list(projectId)
    permission?.throwIfAborted()
    if (input.id) {
      const row = rowLookup(rows)(input.id)
      if (!row)
        throw new TodoError('TODO_NOT_FOUND', 'TODO row no longer exists.', {
          id: input.id
        })
      const { note, links, images, createdAt, completedAt, mergedFrom } = row
      return {
        type: 'todos',
        items: [
          {
            ...summary(row),
            ...(input.includeBranchName && { branchName: row.branchName ?? '' }),
            note,
            links,
            images,
            createdAt,
            completedAt,
            ...(mergedFrom && { mergedFrom })
          }
        ]
      }
    }
    const states =
      !input.status || input.status === 'unfinished'
        ? (['todo', 'active'] as const)
        : input.status === 'all'
          ? todoStates
          : [input.status]
    const ordered = states.flatMap((state) => todosInStatus(rows, state))
    const start = input.offset ?? 0
    const end = start + (input.limit ?? 50)
    return {
      type: 'todos',
      total: ordered.length,
      items: ordered.slice(start, end).map(summary),
      ...(end < ordered.length && { nextOffset: end })
    }
  }
  create(projectId: string, input: CreateTodosInput, permission?: AbortSignal) {
    return this.change(projectId, permission, (rows, initialRevision) => {
      const find = rowLookup(rows)
      const drafts = input.items.map((fields) =>
        validateContent({
          note: '',
          links: [],
          images: [],
          status: 'todo',
          ...fields,
          id: fields.id ? (find(fields.id)?.id ?? fields.id.toLowerCase()) : crypto.randomUUID()
        })
      )
      const ids = drafts.map((draft) => draft.id)
      if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length)
        invalid('Each new TODO row needs a distinct ID.')
      const next = updateTodoList(rows, drafts, Date.now(), initialRevision)
      const original = new Map(rows.map((row) => [row.id, row]))
      const absorbed = new Set(
        rows.flatMap((row) => row.mergedFrom ?? []).map((id) => id.toLowerCase())
      )
      const requested = new Set(ids)
      if (
        ids.some((id) => absorbed.has(id.toLowerCase())) ||
        next.some(
          (row) => requested.has(row.id) && original.has(row.id) && original.get(row.id) !== row
        )
      )
        throw new TodoError(
          'TODO_CHANGED',
          'A requested TODO ID already belongs to a different or merged task. Inspect the list before retrying.'
        )
      return { rows: next, ids }
    })
  }
  update(projectId: string, input: UpdateTodosInput, permission?: AbortSignal) {
    return this.change(projectId, permission, (rows) => {
      const originals = selected(rows, input.items)
      const drafts = input.items.map((patch, i) => {
        if (
          [patch.text, patch.note, patch.links, patch.status, patch.branchName].every(
            (value) => value === undefined
          )
        )
          invalid('Supply at least one changed field.')
        return validateContent({ ...originals[i]!, ...patch, id: originals[i]!.id })
      })
      return {
        rows: updateTodoList(rows, drafts, Date.now()),
        ids: drafts.map((draft) => draft.id)
      }
    })
  }
  reorder(projectId: string, input: ReorderTodosInput, permission?: AbortSignal) {
    return this.change(projectId, permission, (rows) => {
      const members = selected(rows, input.items, 2)
      if (members.some((row) => row.status !== input.status))
        invalid('Only rows in the selected status can be reordered together.')
      return {
        rows: applyTodoGroupOrder(rows, { status: input.status, entries: members }),
        ids: members.map((row) => row.id)
      }
    })
  }
  async previewMerge(projectId: string, input: MergeTodosInput) {
    const rows = selected(await this.repository.list(projectId), input.items, 2)
    return {
      text: mergedTitle(rows, input.text),
      rows: rows.map((row): TodoMergePreviewRow => {
        const label = todoRowLabel(row)
        return {
          id: row.id,
          text: row.text,
          ...(!row.text.trim() && (label ? { label } : { imageCount: row.images.length }))
        }
      })
    }
  }
  merge(projectId: string, input: MergeTodosInput, permission?: AbortSignal) {
    return this.change(projectId, permission, (rows) => ({
      rows: mergeRows(rows, input),
      ids: [input.items[0]!.id]
    }))
  }
  private async change(
    projectId: string,
    permission: AbortSignal | undefined,
    apply: (rows: TodoItem[], initialRevision: number) => { rows: TodoItem[]; ids: string[] }
  ): Promise<TodoToolResult> {
    let items: TodoRowSummary[] = []
    await this.repository.change(projectId, [], (before, initialRevision) => {
      permission?.throwIfAborted()
      const after = apply(before, initialRevision)
      const find = rowLookup(after.rows)
      items = after.ids.map((id) => summary(find(id)!))
      return after.rows
    })
    return { type: 'todos', items }
  }
}
