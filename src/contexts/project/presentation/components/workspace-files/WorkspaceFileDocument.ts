import type {
  WorkspaceFilePreview,
  WorkspaceFileScope,
  WorkspaceFilesApi,
  WorkspaceFileTarget
} from '../../../application/dto/WorkspaceFiles'

interface FileState {
  readonly preview: WorkspaceFilePreview | null
  readonly draft: string | null
  readonly conflict: WorkspaceFilePreview | null
  readonly saving: boolean
  readonly readError: unknown
  readonly saveError: unknown
}

// A draft only needs to know that its disk version is read-only. Reload reads the current media bytes.
function conflictPreview(file: WorkspaceFilePreview): WorkspaceFilePreview {
  return file.kind === 'media' ? { kind: 'binary' } : file
}

const autosaveDelayMs = 3000
let editingPaused = false
const pauseListeners = new Set<() => void>()
export const workspaceFileEditing = {
  isPaused: () => editingPaused,
  setPaused(paused: boolean) {
    if (paused === editingPaused) return
    editingPaused = paused
    for (const notify of pauseListeners) notify()
  },
  subscribe(listener: () => void) {
    pauseListeners.add(listener)
    return () => {
      pauseListeners.delete(listener)
    }
  }
}

export function editorText(text: string) {
  return text.replace(/\r\n?/g, '\n')
}

// Textareas expose LF. Splice only the edited range back into the original text so
// existing CRLF, mixed line endings and the final newline survive ordinary typing.
function applyInput(previous: string, next: string, original: string) {
  const eol = original.match(/\r\n|\r|\n/)?.[0] ?? '\n'
  if (!previous.includes('\r') && eol === '\n') return next
  const old = editorText(previous)
  let start = 0
  while (start < old.length && old[start] === next[start]) start++
  let end = old.length
  let nextEnd = next.length
  while (end > start && nextEnd > start && old[end - 1] === next[nextEnd - 1]) {
    end--
    nextEnd--
  }
  function rawOffset(index: number) {
    let raw = 0
    for (let i = 0; i < index; i++, raw++) {
      if (previous[raw] === '\r' && previous[raw + 1] === '\n') raw++
    }
    return raw
  }
  return (
    previous.slice(0, rawOffset(start)) +
    next.slice(start, nextEnd).replace(/\n/g, eol) +
    previous.slice(rawOffset(end))
  )
}

export class WorkspaceFileDocument {
  private state: FileState = {
    preview: null,
    draft: null,
    conflict: null,
    saving: false,
    readError: null,
    saveError: null
  }
  private readonly listeners = new Set<() => void>()
  private timer?: number
  private saveAfter = 0
  private inFlight?: Promise<boolean>
  private reading?: Promise<void>
  private readAgain = false
  private checkingRestoredDraft = false
  private generation = 0
  private composing = false
  private suspended = false
  private visible = false

  constructor(
    private readonly api: WorkspaceFilesApi,
    readonly target: WorkspaceFileTarget,
    private readonly retainDraft: (dirty: boolean) => void
  ) {}

  getSnapshot = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  get pending() {
    return this.state.draft !== null || this.state.saving
  }

  private update(patch: Partial<FileState>) {
    const wasPending = this.pending
    this.state = { ...this.state, ...patch }
    this.retainDraft(this.pending)
    if (wasPending && !this.pending) this.api.setDraftPending?.(this.target, false)
    for (const listener of this.listeners) listener()
  }

  private cancelTimer() {
    window.clearTimeout(this.timer)
    this.timer = undefined
  }

  private schedule() {
    this.cancelTimer()
    if (
      this.state.draft === null ||
      this.state.conflict ||
      this.state.readError ||
      this.state.saveError ||
      this.composing ||
      this.suspended
    )
      return
    this.timer = window.setTimeout(
      () => {
        void this.save()
      },
      Math.ceil(Math.max(0, this.saveAfter - performance.now()))
    )
  }

  suspend() {
    if (this.suspended) return
    this.generation++
    this.suspended = true
    this.composing = false
    this.cancelTimer()
  }

  activate() {
    this.visible = true
    if (this.suspended) this.resume()
    else if (!this.checkingRestoredDraft) return this.refresh()
    return this.reading ?? Promise.resolve()
  }

  resume() {
    if (!this.suspended) return
    this.suspended = false
    this.checkingRestoredDraft = this.pending
    void this.refresh()
  }

  leavePreview() {
    this.visible = false
    if (this.state.preview?.kind === 'media') this.update({ preview: null })
  }

  refresh(): Promise<void> {
    if (this.suspended) return Promise.resolve()
    this.readAgain = true
    return (this.reading ??= this.readUpdates())
  }

  private async readUpdates() {
    try {
      while (this.readAgain && !this.suspended) {
        if (this.inFlight) {
          await this.inFlight
          continue
        }
        this.readAgain = false
        await this.readCurrent()
      }
    } finally {
      this.reading = undefined
      this.checkingRestoredDraft = false
    }
  }

  private async readCurrent() {
    const generation = this.generation
    try {
      const current = await this.api.read(this.target)
      if (generation !== this.generation || this.suspended) return
      const { preview, draft } = this.state
      if (
        current.kind === 'media' &&
        draft === null &&
        (!this.visible ||
          (preview?.kind === 'media' &&
            preview.revision === current.revision &&
            !this.state.readError))
      )
        return
      if (
        draft !== null &&
        preview?.kind === 'text' &&
        current.kind === 'text' &&
        current.detachedHead !== preview.detachedHead
      ) {
        this.cancelTimer()
        this.update({ conflict: current, readError: null, saveError: null })
      } else if (draft === null || (current.kind === 'text' && current.text === draft)) {
        this.cancelTimer()
        this.update({
          preview: current,
          draft: null,
          conflict: null,
          readError: null,
          saveError: null
        })
      } else if (
        current.kind !== 'text' ||
        preview?.kind !== 'text' ||
        current.revision !== preview.revision
      ) {
        this.cancelTimer()
        this.update({ conflict: conflictPreview(current), readError: null, saveError: null })
      } else {
        this.update({ conflict: null, readError: null })
        if (this.timer === undefined) this.schedule()
      }
    } catch (readError) {
      if (generation === this.generation && !this.suspended) {
        this.cancelTimer()
        this.update({ readError, conflict: null })
      }
    }
  }

  edit(input: string) {
    const { preview, draft, saving, conflict } = this.state
    if (editingPaused || preview?.kind !== 'text') return false
    this.saveAfter = performance.now() + autosaveDelayMs
    const text = applyInput(draft ?? preview.text, input, preview.text)
    if (
      !this.pending &&
      text !== preview.text &&
      this.api.setDraftPending?.(this.target, true) === false
    )
      return false
    if (text === preview.text && !saving) {
      this.update({ preview: conflict ?? preview, draft: null, conflict: null, saveError: null })
    } else {
      this.update({ draft: text, saveError: null })
    }
    this.schedule()
    return true
  }

  setComposing(value: boolean) {
    this.composing = value
    if (!value) this.saveAfter = performance.now() + autosaveDelayMs
    this.schedule()
  }

  reload() {
    if (this.inFlight) return
    this.generation++
    this.cancelTimer()
    this.update({
      preview: this.state.conflict ?? this.state.preview,
      draft: null,
      conflict: null,
      saveError: null
    })
    void this.refresh()
  }

  save(overwrite = false): Promise<boolean> {
    this.cancelTimer()
    if (this.inFlight) return this.inFlight.then((ok) => ok && this.save())
    if (!this.suspended && this.checkingRestoredDraft && this.reading) {
      return this.reading.then(() => !this.state.readError && this.save(overwrite))
    }
    const { preview, draft, conflict } = this.state
    if (draft === null) return Promise.resolve(true)
    const expected = conflict ?? preview
    if (
      this.composing ||
      this.suspended ||
      (conflict && !overwrite) ||
      expected?.kind !== 'text' ||
      preview?.kind !== 'text' ||
      expected.detachedHead !== preview.detachedHead
    )
      return Promise.resolve(false)
    this.generation++
    this.update({ saving: true, saveError: null })
    this.inFlight = this.api
      .save({
        ...this.target,
        text: draft,
        expectedRevision: expected.revision,
        ...(preview.detachedHead ? { detachedHead: preview.detachedHead } : {})
      })
      .then(
        (result) => {
          if (result.kind === 'conflict') {
            this.cancelTimer()
            this.update({
              conflict: conflictPreview(result.current),
              saving: false,
              readError: null
            })
            return false
          }
          this.update({
            preview: { ...preview, text: draft, revision: result.revision },
            draft: this.state.draft === draft ? null : this.state.draft,
            conflict: null,
            saving: false,
            readError: null,
            saveError: null
          })
          if (this.state.draft !== null && this.timer === undefined) this.schedule()
          return true
        },
        (saveError) => {
          this.cancelTimer()
          this.update({ saving: false, saveError })
          return false
        }
      )
      .finally(() => {
        this.inFlight = undefined
      })
    return this.inFlight
  }

  async finish(): Promise<boolean> {
    while (this.pending) if (!(await this.save())) return false
    return true
  }
}

// A forced workspace switch can unmount the panel before saving. Retain only
// pending edits, keyed by their original API, workspace, branch and file.
const drafts = new WeakMap<WorkspaceFilesApi, Map<string, WorkspaceFileDocument>>()
export function pendingWorkspaceFileDocuments(api: WorkspaceFilesApi, scope?: WorkspaceFileScope) {
  const documents = Array.from(drafts.get(api)?.values() ?? [])
  if (!scope) return documents
  return documents.filter(
    ({ target }) =>
      target.projectDirectory === scope.projectDirectory &&
      target.workspaceId === scope.workspaceId &&
      (target.gitBranch ?? null) === (scope.gitBranch ?? null)
  )
}

export function openWorkspaceFileDocument(api: WorkspaceFilesApi, target: WorkspaceFileTarget) {
  const key = JSON.stringify([
    target.projectDirectory,
    target.workspaceId,
    target.gitBranch,
    target.path
  ])
  let pending = drafts.get(api)
  if (!pending) {
    pending = new Map()
    drafts.set(api, pending)
  }
  const existing = pending.get(key)
  if (existing) return existing
  const document = new WorkspaceFileDocument(api, target, (dirty) => {
    if (dirty) pending.set(key, document)
    else if (pending.get(key) === document) pending.delete(key)
  })
  return document
}
