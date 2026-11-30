import { updateTodoList, type TodoItem, type TodoDraft } from './ProjectTodoList'

/** Replay only the fields edited in the desktop view against the committed row. */
function rebaseTodoDraft(draft: TodoDraft, base: TodoDraft, current: TodoDraft): TodoDraft {
  const statusChanged = draft.status !== base.status || draft.statusOrder !== base.statusOrder
  return {
    ...current,
    text: draft.text === base.text ? current.text : draft.text,
    note:
      draft.note === base.note
        ? current.note
        : current.note === base.note
          ? draft.note
          : appendNotes(current.note, [draft.note]),
    links: rebaseReferences(base.links, draft.links, current.links),
    images: rebaseReferences(base.images, draft.images, current.images),
    ...(statusChanged && {
      status: draft.status,
      statusOrder: draft.statusOrder,
      completedAt: draft.completedAt
    })
  }
}
function appendNotes(note: string, contributions: string[]) {
  const parts = contributions.filter(
    (part) => part.trim() && part !== note && !note.split('\n\n').includes(part)
  )
  return [note, ...new Set(parts)].filter(Boolean).join('\n\n')
}

/** Late edits of absorbed rows contribute new text and attachments to their surviving row. */
export function applyDesktopTodoDrafts(
  items: TodoItem[],
  changes: TodoDraft[],
  bases: TodoDraft[],
  now: number
) {
  const originals = new Map(bases.map((base) => [base.id, base]))
  const current = new Map(items.map((row) => [row.id, row]))
  const owners = new Map(
    items.flatMap((row) => (row.mergedFrom ?? []).map((id) => [id, row.id] as const))
  )
  const edits: TodoDraft[] = []
  const late: TodoDraft[] = []
  for (const draft of changes) {
    const row = current.get(draft.id)
    const base = originals.get(draft.id)
    if (row) edits.push(base ? rebaseTodoDraft(draft, base, row) : draft)
    else if (owners.has(draft.id)) late.push(draft)
    else if (!base) edits.push(draft)
  }
  const result = updateTodoList(items, edits, now)
  if (!late.length) return result
  const keepers = new Map(result.map((row) => [row.id, row]))
  const patches = new Map<string, TodoDraft>()
  for (const draft of late) {
    const id = owners.get(draft.id)!
    const keeper = patches.get(id) ?? keepers.get(id)
    if (!keeper) continue
    const base = originals.get(draft.id)
    const additions = [
      draft.text !== base?.text && draft.text !== keeper.text ? draft.text : '',
      draft.note !== base?.note ? draft.note : ''
    ]
    patches.set(id, {
      ...keeper,
      note: appendNotes(keeper.note, additions),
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
  return updateTodoList(result, [...patches.values()], now)
}

function rebaseReferences(base: string[], edited: string[], current: string[]) {
  const removed = new Set(base.filter((value) => !edited.includes(value)))
  return [
    ...new Set([
      ...current.filter((value) => !removed.has(value)),
      ...edited.filter((value) => !base.includes(value))
    ])
  ]
}
