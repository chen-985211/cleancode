import { randomUUID } from 'node:crypto'
import type { BrowserWindow, WebContents } from 'electron'
import type {
  WorkspaceFileScope,
  WorkspaceFileTarget
} from '../../contexts/project/application/dto/WorkspaceFiles'
import { createProjectError } from '../../contexts/project/application/errors/ProjectErrors'
import { workspaceFileChannels } from '../ipc/workspaceFileChannels'

type FlushResult = 'ready' | 'blocked' | 'timeout'
interface FileWindow {
  readonly window: BrowserWindow
  readonly drafts: Map<string, WorkspaceFileTarget>
  closing: boolean
  preparing?: { id: string; promise: Promise<FlushResult>; finish: (result: FlushResult) => void }
  preview?: { scope: string; available: boolean }
}
const windows = new Map<WebContents, FileWindow>()
const archiving = new Set<string>()
const quitReservations = new Set<symbol>()
const scopeKey = (scope: WorkspaceFileScope) =>
  JSON.stringify([scope.projectDirectory, scope.workspaceId])

export function guardWorkspaceFileArchive(scope: WorkspaceFileScope) {
  const key = scopeKey(scope)
  for (const { drafts } of windows.values())
    for (const file of drafts.values())
      if (scopeKey(file) === key)
        throw createProjectError(
          'WORKSPACE_FILE_DRAFT_BLOCKS_ARCHIVE',
          'Workspace file has unsaved changes.',
          { path: file.path }
        )
  archiving.add(key)
  return (archived: boolean) => {
    archiving.delete(key)
    if (archived)
      for (const state of windows.values())
        if (state.preview?.scope === key) state.preview = undefined
  }
}

// One panel per renderer. A read that was in flight when its workspace was
// archived cannot re-enable editing after the archive transaction completes.
export function observeWorkspaceFileRead(sender: WebContents, scope: WorkspaceFileScope) {
  const state = windows.get(sender)
  if (!state) return
  const key = scopeKey(scope)
  const preview = state.preview?.scope === key ? state.preview : { scope: key, available: false }
  state.preview = preview
  return () => {
    preview.available = true
  }
}

export function recordWorkspaceFileDraft(
  sender: WebContents,
  target: WorkspaceFileTarget,
  pending: boolean
) {
  const state = windows.get(sender)
  if (!state) return false
  const key = JSON.stringify([
    target.projectDirectory,
    target.workspaceId,
    target.gitBranch,
    target.path
  ])
  if (!pending) state.drafts.delete(key)
  else {
    if (
      quitReservations.size ||
      archiving.has(scopeKey(target)) ||
      !state.preview?.available ||
      state.preview.scope !== scopeKey(target)
    )
      return false
    state.drafts.set(key, target)
  }
  return true
}

export function trackWorkspaceFileWindow(window: BrowserWindow) {
  const page = window.webContents
  const state: FileWindow = { window, closing: false, drafts: new Map() }
  windows.set(page, state)
  const reset = () => {
    state.drafts.clear()
    state.preparing?.finish('ready')
    state.preview = undefined
  }
  page.on('did-navigate', reset)
  page.on('render-process-gone', reset)
  page.on('did-finish-load', () => {
    if (quitReservations.size) publishEditingState(page)
  })
  page.once('destroyed', () => {
    reset()
    windows.delete(page)
  })
  window.on('close', (event) => {
    state.closing = !event?.defaultPrevented
  })
}

// beforeunload covers native close and reload. Reissue the original intent only
// after the renderer has finished every draft, including those in inactive tabs.
export function finishWorkspaceFileUnload(sender: WebContents, allow: boolean) {
  const state = windows.get(sender)
  if (!state || state.window.isDestroyed()) return
  const { closing } = state
  state.closing = false
  if (!allow) return
  if (closing) state.window.close()
  else sender.reload()
}

function publishEditingState(page: WebContents, timedOut = false) {
  if (page.isDestroyed()) return
  try {
    page.send(workspaceFileChannels.editingState, { paused: quitReservations.size > 0, timedOut })
  } catch {
    // A disappearing frame cannot receive the UI hint. Main still gates all new drafts.
  }
}

function flushWindow(page: WebContents, state: FileWindow) {
  if (state.preparing) return state.preparing.promise
  const id = randomUUID()
  let resolve!: (result: FlushResult) => void
  const promise = new Promise<FlushResult>((deliver) => {
    resolve = deliver
  })
  const finish = (result: FlushResult) => {
    clearTimeout(timer)
    state.preparing = undefined
    resolve(result)
  }
  const timer = setTimeout(() => finish('timeout'), 5000)
  state.preparing = { id, promise, finish }
  try {
    page.send(workspaceFileChannels.prepareExit, id)
  } catch {
    finish('blocked')
  }
  return promise
}

export function acknowledgeWorkspaceFileExit(sender: WebContents, id: string, allow: boolean) {
  const state = windows.get(sender)
  if (state?.preparing?.id === id)
    state.preparing.finish(allow && !state.drafts.size ? 'ready' : 'blocked')
}

// Hold admission through shutdown. A cancelled or superseded operation releases
// only its own reservation, even when a quit and an install overlap.
export async function prepareWorkspaceFileWindowsToQuit(
  openWindows: BrowserWindow[]
): Promise<(() => void) | null> {
  const token = Symbol()
  quitReservations.add(token)
  let timedOut = false
  const release = () => {
    if (quitReservations.delete(token) && !quitReservations.size)
      for (const page of windows.keys()) publishEditingState(page, timedOut)
  }
  let allowed = false
  try {
    if (quitReservations.size === 1) for (const page of windows.keys()) publishEditingState(page)
    const pending: Promise<FlushResult>[] = []
    for (const win of openWindows) {
      if (win.isDestroyed()) continue
      const page = win.webContents
      const state = windows.get(page)
      if (state?.drafts.size && !page.isDestroyed()) pending.push(flushWindow(page, state))
    }
    const results = await Promise.all(pending)
    timedOut = results.includes('timeout')
    allowed = results.every((result) => result === 'ready')
    return allowed ? release : null
  } catch {
    return null
  } finally {
    if (!allowed) release()
  }
}
