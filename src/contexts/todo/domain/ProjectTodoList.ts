export const todoStates = ['todo', 'active', 'done'] as const
export type TodoState = (typeof todoStates)[number]
export interface TodoDraft {
  id: string
  text: string
  note: string
  branchName?: string
  links: string[]
  images: string[]
  status: TodoState
  /** Order of entry into this status. Autosave carries it across retries. */
  statusOrder?: number
  /** Stable identity of a desktop status transition while the repository assigns its rank. */
  statusEntryId?: string
  /** Time of the completion carried by this status order, including a delayed save. */
  completedAt?: number | null
}
export interface TodoItem extends TodoDraft {
  createdAt: number
  completedAt: number | null
  revision?: number
  mergedFrom?: string[]
  groupPosition?: number
}
export interface TodoGroupOrder {
  status: TodoState
  entries: Pick<TodoDraft, 'id' | 'statusOrder' | 'statusEntryId'>[]
}
export type TodoDropSide = 'before' | 'after'

export function isTodoId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
}
export function httpLink(text: string): string | null {
  try {
    const url = new URL(text)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}
export function todoRowLabel(row: TodoDraft) {
  return (
    row.text.trim() ||
    row.note.trim().split('\n')[0] ||
    (row.links[0] && new URL(row.links[0]).host) ||
    ''
  )
}
export function hasTodoContent(d: TodoDraft) {
  return Boolean(d.text.trim() || d.note.trim() || d.links.length || d.images.length)
}
export function isTodoDraft(value: unknown): value is TodoDraft {
  if (!value || typeof value !== 'object') return false
  const d = value as Partial<TodoDraft>
  return (
    isTodoId(d.id) &&
    typeof d.text === 'string' &&
    typeof d.note === 'string' &&
    (d.branchName === undefined || typeof d.branchName === 'string') &&
    todoStates.includes(d.status!) &&
    (d.statusOrder === undefined || (Number.isSafeInteger(d.statusOrder) && d.statusOrder > 0)) &&
    (d.statusEntryId === undefined || isTodoId(d.statusEntryId)) &&
    (d.completedAt == null || Number.isFinite(d.completedAt)) &&
    Array.isArray(d.links) &&
    d.links.every((v) => typeof v === 'string' && httpLink(v)) &&
    Array.isArray(d.images) &&
    d.images.every(isTodoId)
  )
}
export function isTodoItem(value: unknown): value is TodoItem {
  if (!isTodoDraft(value) || !hasTodoContent(value)) return false
  const item = value as TodoItem
  return (
    Number.isFinite(item.createdAt) &&
    (item.revision === undefined || (Number.isSafeInteger(item.revision) && item.revision > 0)) &&
    (item.mergedFrom === undefined ||
      (Array.isArray(item.mergedFrom) && item.mergedFrom.every(isTodoId))) &&
    (item.groupPosition === undefined ||
      (Number.isSafeInteger(item.groupPosition) && item.groupPosition >= 0)) &&
    (item.status === 'done' ? Number.isFinite(item.completedAt) : item.completedAt === null)
  )
}

export function todosInStatus(items: TodoItem[], status: TodoState) {
  const rows = items.filter((item) => item.status === status)
  // Unranked items keep their existing display order until they next change status.
  if (status === 'todo') rows.reverse()
  return rows.sort(
    (a, b) =>
      (a.groupPosition ?? -1) - (b.groupPosition ?? -1) ||
      (b.statusOrder ?? 0) - (a.statusOrder ?? 0) ||
      (b.completedAt ?? 0) - (a.completedAt ?? 0)
  )
}

export function isTodoGroupOrder(value: unknown): value is TodoGroupOrder {
  if (!value || typeof value !== 'object') return false
  const { status, entries } = value as Partial<TodoGroupOrder>
  return (
    todoStates.includes(status!) &&
    Array.isArray(entries) &&
    entries.length >= 2 &&
    entries.every(
      (entry) =>
        entry &&
        isTodoId(entry.id) &&
        (entry.statusEntryId === undefined || isTodoId(entry.statusEntryId)) &&
        (entry.statusOrder === undefined ||
          (Number.isSafeInteger(entry.statusOrder) && entry.statusOrder > 0))
    ) &&
    new Set(entries.map((entry) => entry.id)).size === entries.length
  )
}

export function todoOrderAfterMove(
  items: TodoItem[],
  id: string,
  anchorId: string,
  side: TodoDropSide
): TodoGroupOrder | null {
  const item = items.find((row) => row.id === id)
  if (!item || id === anchorId) return null
  const rows = todosInStatus(items, item.status)
  const from = rows.indexOf(item)
  rows.splice(from, 1)
  const anchor = rows.findIndex((row) => row.id === anchorId)
  if (anchor < 0) return null
  const to = anchor + Number(side === 'after')
  if (from === to) return null
  rows.splice(to, 0, item)
  return {
    status: item.status,
    entries: rows.map(({ id, statusOrder, statusEntryId }) => ({
      id,
      statusOrder,
      ...(statusEntryId && { statusEntryId })
    }))
  }
}

export function applyTodoGroupOrder(items: TodoItem[], order: TodoGroupOrder) {
  const rows = todosInStatus(items, order.status)
  const byId = new Map(rows.map((row) => [row.id, row]))
  // A pending order may arrive after a deletion, insertion or a return to the same status.
  // Reorder only the slots still occupied by the original group members.
  const ids = order.entries
    .filter((entry) => {
      const row = byId.get(entry.id)
      return (
        row &&
        (entry.statusEntryId
          ? row.statusEntryId === entry.statusEntryId
          : row.statusOrder === entry.statusOrder)
      )
    })
    .map((entry) => entry.id)
  const members = new Set(ids)
  const positions = new Map<string, number>()
  let next = 0
  rows.forEach((row, index) => positions.set(members.has(row.id) ? ids[next++] : row.id, index))
  if (rows.every((row, i) => positions.get(row.id) === i)) return items
  return items.map((row) =>
    positions.has(row.id) && positions.get(row.id) !== row.groupPosition
      ? { ...row, groupPosition: positions.get(row.id), revision: (row.revision ?? 1) + 1 }
      : row
  )
}

function sameStrings(a: string[], b: string[]) {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function compactStatusOrders(byId: Map<string, TodoItem>) {
  const ranks = [...new Set(Array.from(byId.values(), (item) => item.statusOrder ?? 0))]
  const compact = new Map(ranks.sort((a, b) => a - b).map((rank, i) => [rank, i + 1]))
  for (const item of byId.values()) {
    if (item.statusOrder !== undefined)
      byId.set(item.id, { ...item, statusOrder: compact.get(item.statusOrder) })
  }
  return ranks.length
}

export function updateTodoList(
  items: TodoItem[],
  changes: TodoDraft | TodoDraft[],
  now: number,
  initialRevision = 1
): TodoItem[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  let lastOrder: number | undefined
  for (const draft of Array.isArray(changes) ? changes : [changes]) {
    const old = byId.get(draft.id)
    if (!hasTodoContent(draft)) {
      byId.delete(draft.id)
      if (old?.statusOrder === lastOrder) lastOrder = undefined
      continue
    }
    let statusOrder = old?.statusOrder
    let statusEntryId = old?.statusEntryId
    const newerEntry = (draft.statusOrder ?? 0) > (statusOrder ?? 0)
    // A retried draft can have returned to its stored status after visiting another.
    const entered =
      old?.status !== draft.status ||
      newerEntry ||
      (draft.statusEntryId !== undefined && draft.statusEntryId !== old?.statusEntryId)
    if (entered) {
      statusEntryId = draft.statusEntryId !== old?.statusEntryId ? draft.statusEntryId : undefined
      // A batch must allocate the same rank as applying its changes one at a time.
      lastOrder ??= [...byId.values()].reduce(
        (max, item) => Math.max(max, item.statusOrder ?? 0),
        0
      )
      if (lastOrder === Number.MAX_SAFE_INTEGER) lastOrder = compactStatusOrders(byId)
      lastOrder = Math.max(lastOrder + 1, draft.statusOrder ?? 0)
      statusOrder = lastOrder
    }
    const branchName = draft.branchName ?? old?.branchName
    const item: TodoItem = {
      id: draft.id,
      text: draft.text,
      note: draft.note,
      ...(branchName && { branchName }),
      status: draft.status,
      links: [...new Set(draft.links.map((link) => httpLink(link)!))],
      images: [...new Set(draft.images)],
      createdAt: old?.createdAt ?? now,
      ...(old?.mergedFrom && { mergedFrom: old.mergedFrom }),
      statusOrder,
      ...(statusEntryId && { statusEntryId }),
      ...(!entered && old?.groupPosition !== undefined && { groupPosition: old.groupPosition }),
      completedAt:
        draft.status === 'done' ? ((entered ? draft.completedAt : old?.completedAt) ?? now) : null
    }
    const changed =
      !old ||
      old.text !== item.text ||
      old.note !== item.note ||
      old.branchName !== item.branchName ||
      old.status !== item.status ||
      old.statusOrder !== item.statusOrder ||
      old.completedAt !== item.completedAt ||
      !sameStrings(old.links, item.links) ||
      !sameStrings(old.images, item.images)
    byId.set(
      draft.id,
      changed ? { ...item, revision: old ? (old.revision ?? 1) + 1 : initialRevision } : old
    )
  }
  return [...byId.values()]
}
