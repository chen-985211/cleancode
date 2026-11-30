import { rebaseTodoDraft } from '../domain/rebaseTodoDraft'
import type { TodoApi, TodoImage } from '../application/ProjectTodos'
import {
  hasTodoContent,
  applyTodoGroupOrder,
  todoOrderAfterMove,
  updateTodoList,
  type TodoDropSide,
  type TodoGroupOrder,
  type TodoState,
  type TodoDraft,
  type TodoItem
} from '../domain/ProjectTodoList'

export function blankTodo(): TodoDraft {
  return { id: crypto.randomUUID(), text: '', note: '', status: 'todo', links: [], images: [] }
}
type SessionState = {
  items: TodoItem[]
  expandedId: string | null
  showCompleted: boolean
  loading: boolean
  loadFailed: boolean
  saveFailed: boolean
}
export class TodoSession {
  readonly reading: {
    scrollTop: number
    anchor?: { id: string; inset: number }
  } = { scrollTop: 0 }
  private state: SessionState = {
    items: [],
    expandedId: null,
    showCompleted: true,
    loading: true,
    loadFailed: false,
    saveFailed: false
  }
  private readonly listeners = new Set<() => void>()
  private readonly latest = new Map<string, TodoDraft>()
  private readonly bases = new Map<string, TodoDraft>()
  private refreshPending = false
  private readVersion = 0
  private readonly orders = new Map<TodoState, TodoGroupOrder>()
  private inFlight: TodoDraft[] | null = null
  private writing: Promise<void> = Promise.resolve()
  private writeQueued = false
  private readonly unsavedImages = new Map<string, TodoImage>()
  private readonly pendingPastes = new Map<Promise<TodoImage[]>, string>()
  constructor(
    private readonly api: TodoApi,
    readonly projectId: string
  ) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  snapshot = () => this.state
  private publish(patch: Partial<SessionState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((listener) => listener())
  }
  private started = false
  start() {
    if (!this.started) {
      this.started = true
      void this.load()
    }
  }
  refresh = () => {
    this.refreshPending = true
    if (!this.inFlight && !this.latest.size && !this.orders.size) void this.load()
  }
  private async load() {
    const version = ++this.readVersion
    this.refreshPending = false
    try {
      const items = await this.api.listTodos(this.projectId)
      if (version === this.readVersion) this.publish({ items, loading: false, loadFailed: false })
    } catch {
      if (version === this.readVersion) this.publish({ loadFailed: true, loading: false })
    }
  }
  find(id: string) {
    return this.state.items.find((item) => item.id === id)
  }
  async savedReference(id: string) {
    // A drop can immediately follow a clipboard paste or a coalesced autosave.
    await Promise.all(
      [...this.pendingPastes].filter(([, owner]) => owner === id).map(([read]) => read)
    )
    while (this.latest.has(id) && this.inFlight) await this.writing
    if (this.latest.has(id) || !this.find(id)) throw new Error('To-do is not saved.')
    return { projectId: this.projectId, id }
  }
  async pasteImages(id: string, read: Promise<TodoImage[]>, apply: (images: TodoImage[]) => void) {
    this.pendingPastes.set(read, id)
    try {
      const images = await read
      if (this.pendingPastes.has(read)) apply(images)
    } finally {
      this.pendingPastes.delete(read)
    }
  }
  setShowCompleted(showCompleted: boolean) {
    this.publish({ showCompleted })
  }
  setExpanded(id: string | null) {
    if (this.state.expandedId !== id) this.publish({ expandedId: id })
  }
  move(id: string, anchorId: string, side: TodoDropSide) {
    const order = todoOrderAfterMove(this.state.items, id, anchorId, side)
    if (!order) return
    this.orders.set(order.status, order)
    this.scheduleSave(applyTodoGroupOrder(this.state.items, order))
  }
  change(changes: TodoDraft | TodoDraft[], images: TodoImage[] = [], displayed?: TodoDraft) {
    if (this.state.loading || this.state.loadFailed) return
    const drafts = (Array.isArray(changes) ? changes : [changes]).flatMap((draft) => {
      const current = this.find(draft.id)
      if (!hasTodoContent(draft)) return current || this.latest.has(draft.id) ? [draft] : []
      const next =
        current && displayed?.id === draft.id ? rebaseTodoDraft(draft, displayed, current) : draft
      return [
        current?.status === next.status ? next : { ...next, statusEntryId: crypto.randomUUID() }
      ]
    })
    if (!drafts.length) return
    for (const image of images) this.unsavedImages.set(image.id, image)
    const items = updateTodoList(this.state.items, drafts, Date.now())
    const byId = new Map(items.map((item) => [item.id, item]))
    for (const draft of drafts) {
      const item = byId.get(draft.id)
      if (!item) {
        for (const [read, id] of this.pendingPastes)
          if (id === draft.id) this.pendingPastes.delete(read)
      }
      const base =
        this.find(draft.id) ??
        (displayed?.id === draft.id && hasTodoContent(displayed) ? displayed : undefined)
      if (!this.latest.has(draft.id) && base) this.bases.set(draft.id, base)
      this.latest.set(draft.id, {
        ...draft,
        statusOrder: item?.statusOrder,
        ...(item?.statusEntryId && { statusEntryId: item.statusEntryId }),
        ...(item?.status === 'done' && { completedAt: item.completedAt })
      })
    }
    this.scheduleSave(items)
  }
  private scheduleSave(items: TodoItem[]) {
    this.readVersion++
    if (this.api.onTodosChanged) this.refreshPending = true
    this.publish({ items })
    if (this.inFlight) this.writeQueued = true
    else void this.writePending()
  }
  private writePending() {
    this.writing = this.persistPending()
  }
  private async persistPending() {
    const drafts = [...this.latest.values()]
    const orders = [...this.orders.values()]
    drafts.sort((a, b) => (a.statusOrder ?? 0) - (b.statusOrder ?? 0))
    const preceding = this.inFlight?.filter((previous) => this.latest.get(previous.id) !== previous)
    this.inFlight = drafts
    this.writeQueued = false
    const imageIds = new Set(drafts.flatMap((draft) => draft.images))
    const images = [...imageIds].flatMap((id) => this.unsavedImages.get(id) ?? [])
    const content = drafts.length === 1 ? { draft: drafts[0] } : { drafts }
    const bases = drafts.flatMap((draft) => this.bases.get(draft.id) ?? [])
    let saveFailed = false
    try {
      await this.api.saveTodo({
        projectId: this.projectId,
        ...content,
        ...(bases.length && { bases }),
        ...(preceding?.length && { preceding }),
        images,
        ...(orders.length && { orders })
      })
      if (this.inFlight !== drafts) return
      for (const image of images) this.unsavedImages.delete(image.id)
      for (const draft of drafts) {
        if (this.latest.get(draft.id) === draft) {
          this.latest.delete(draft.id)
          this.bases.delete(draft.id)
        } else if (hasTodoContent(draft)) this.bases.set(draft.id, draft)
        else this.bases.delete(draft.id)
      }
      for (const order of orders) {
        if (this.orders.get(order.status) === order) this.orders.delete(order.status)
      }
    } catch {
      if (this.inFlight !== drafts) return
      saveFailed = true
    }
    this.inFlight = null
    if (!this.latest.size) this.unsavedImages.clear()
    if (this.writeQueued && (this.latest.size || this.orders.size)) void this.writePending()
    else {
      this.writeQueued = false
      if (this.state.saveFailed !== saveFailed) this.publish({ saveFailed })
      if (!saveFailed && this.refreshPending) this.refresh()
    }
  }
  flushOnPageHide() {
    // The renderer may leave before the acknowledgement. Hand the full pending
    // batch to the main process's per-project queue while IPC is still available.
    if (this.writeQueued || (this.state.saveFailed && !this.inFlight)) void this.writePending()
  }
  retry() {
    if (this.state.loadFailed) {
      void this.load()
      return
    }
    if (this.state.saveFailed) {
      if (this.inFlight) this.writeQueued = true
      else void this.writePending()
    }
  }
  image(id: string) {
    const data = this.unsavedImages.get(id)?.data
    return data ? Promise.resolve(data) : this.api.readTodoImage({ projectId: this.projectId, id })
  }
}
