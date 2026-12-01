import { hasTodoContent, updateTodoList, type TodoItem, type TodoDraft } from './ProjectTodoList'

/** Replay only fields edited since the row was displayed. */
export function rebaseTodoDraft(draft: TodoDraft, base: TodoDraft, current: TodoDraft): TodoDraft {
  const statusChanged = draft.status !== base.status || draft.statusOrder !== base.statusOrder
  return {
    ...current,
    text: draft.text === base.text ? current.text : draft.text,
    branchName:
      (draft.branchName ?? '') === (base.branchName ?? '') ? current.branchName : draft.branchName,
    note: rebaseNote(base.note, draft.note, current.note),
    links: rebaseReferences(base.links, draft.links, current.links),
    images: rebaseReferences(base.images, draft.images, current.images),
    ...(statusChanged && {
      status: draft.status,
      statusOrder: draft.statusOrder,
      statusEntryId: draft.statusEntryId,
      completedAt: draft.completedAt
    })
  }
}

function rebaseNote(base: string, edited: string, current: string) {
  if (edited === base || edited === current) return current
  if (base === current) return edited
  // Replace the previous local paragraphs in place, including when the Agent added text after them.
  const separator = '\n\n'
  const start = base
    ? (separator + current + separator).lastIndexOf(separator + base + separator)
    : -1
  if (start >= 0) {
    const before = current.slice(0, Math.max(0, start - separator.length))
    const after = current.slice(start + base.length + separator.length)
    return [before, edited, after].filter(Boolean).join(separator)
  }
  return appendNotes(current, [edited])
}

function appendNotes(note: string, contributions: string[]) {
  const parts = contributions.filter(
    (part) => part.trim() && part !== note && !note.split('\n\n').includes(part)
  )
  return [note, ...new Set(parts)].filter(Boolean).join('\n\n')
}

function sameReferences(a: string[], b: string[]) {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function rebaseReferences(base: string[], edited: string[], current: string[]) {
  if (sameReferences(edited, base)) return current
  if (sameReferences(current, base)) return edited
  const original = new Set(base)
  const retained = new Set(current)
  const result = edited.filter((value) => !original.has(value) || retained.has(value))
  // Keep concurrent insertions beside their next surviving neighbor in the committed order.
  const additions: string[] = []
  const before = new Map<string, string[]>()
  const surviving = new Set(result)
  for (const value of current) {
    if (surviving.has(value) && additions.length) before.set(value, additions.splice(0))
    else if (!original.has(value) && !surviving.has(value)) additions.push(value)
  }
  return [...result.flatMap((value) => [...(before.get(value) ?? []), value]), ...additions]
}

/** On unload the preceding autosave can already be committed without an acknowledgement. */
function handoffBase(original: TodoDraft | undefined, pending: TodoDraft, final: TodoDraft) {
  const base = original ?? {
    ...pending,
    branchName: undefined,
    text: '',
    note: '',
    links: [],
    images: [],
    statusOrder: undefined
  }
  const statusChanged = final.status !== pending.status || final.statusOrder !== pending.statusOrder
  return {
    ...base,
    text: final.text !== pending.text ? pending.text : base.text,
    branchName:
      (final.branchName ?? '') !== (pending.branchName ?? '')
        ? pending.branchName
        : base.branchName,
    note: final.note !== pending.note ? pending.note : base.note,
    links: sameReferences(final.links, pending.links) ? base.links : pending.links,
    images: sameReferences(final.images, pending.images) ? base.images : pending.images,
    ...(statusChanged && { status: pending.status, statusOrder: pending.statusOrder })
  }
}

/** Late edits of absorbed rows contribute new text and attachments to their surviving row. */
export function applyDesktopTodoDrafts(
  items: TodoItem[],
  changes: TodoDraft[],
  bases: TodoDraft[],
  now: number,
  initialRevision = 1,
  preceding: TodoDraft[] = []
) {
  const originals = new Map(bases.map((base) => [base.id, base]))
  const pending = new Map(preceding.map((draft) => [draft.id, draft]))
  const current = new Map(items.map((row) => [row.id, row]))
  const owners = new Map(
    items.flatMap((row) => (row.mergedFrom ?? []).map((id) => [id.toLowerCase(), row.id] as const))
  )
  const edits: TodoDraft[] = []
  const late: { draft: TodoDraft; base?: TodoDraft; owner: string }[] = []
  for (const draft of changes) {
    const row = current.get(draft.id)
    const original = originals.get(draft.id)
    const previous = pending.get(draft.id)
    const base = previous ? handoffBase(original, previous, draft) : original
    if (!hasTodoContent(draft)) {
      if (row) edits.push(draft)
      continue
    }
    if (row) {
      edits.push(base ? rebaseTodoDraft(draft, base, row) : draft)
      continue
    }
    const owner = owners.get(draft.id.toLowerCase())
    if (owner) late.push({ draft, base, owner })
    else if (!original || (previous && !hasTodoContent(previous))) edits.push(draft)
  }
  const result = updateTodoList(items, edits, now, initialRevision)
  if (!late.length) return result
  const keepers = new Map(result.map((row) => [row.id, row]))
  const patches = new Map<string, TodoDraft>()
  for (const { draft, base, owner } of late) {
    const keeper = patches.get(owner) ?? keepers.get(owner)
    if (!keeper) continue
    patches.set(owner, {
      ...keeper,
      note: appendNotes(keeper.note, [
        draft.text !== base?.text && draft.text !== keeper.text ? draft.text : '',
        draft.note !== base?.note ? draft.note : ''
      ]),
      links: [
        ...new Set([...keeper.links, ...draft.links.filter((link) => !base?.links.includes(link))])
      ],
      images: [
        ...new Set([
          ...keeper.images,
          ...draft.images.filter((image) => !base?.images.includes(image))
        ])
      ]
    })
  }
  return updateTodoList(result, [...patches.values()], now, initialRevision)
}
