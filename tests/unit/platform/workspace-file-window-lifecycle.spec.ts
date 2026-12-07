import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { workspaceFileChannels } from '../../../src/platform/ipc/workspaceFileChannels'
import {
  acknowledgeWorkspaceFileExit,
  guardWorkspaceFileArchive,
  observeWorkspaceFileRead,
  prepareWorkspaceFileWindowsToQuit,
  recordWorkspaceFileDraft,
  trackWorkspaceFileWindow
} from '../../../src/platform/electron-main/workspaceFileWindowLifecycle'

const target = {
  projectDirectory: '/project',
  workspaceId: 'linked',
  gitBranch: 'topic',
  path: 'notes'
}

function trackedWindow() {
  const page = Object.assign(new EventEmitter(), {
    send: vi.fn<(channel: string, payload: unknown) => void>(),
    isDestroyed: () => false,
    getURL: () => 'file:///workbench'
  })
  const window = Object.assign(new EventEmitter(), {
    webContents: page,
    isDestroyed: () => false
  }) as unknown as BrowserWindow
  trackWorkspaceFileWindow(window)
  observeWorkspaceFileRead(window.webContents, target)?.()
  onTestFinished(() => {
    page.emit('destroyed')
  })
  return {
    window,
    requests: () =>
      page.send.mock.calls
        .filter(([channel]) => channel === workspaceFileChannels.prepareExit)
        .map(([, id]) => String(id)),
    reply: (id: string, allow: boolean) =>
      acknowledgeWorkspaceFileExit(window.webContents, id, allow),
    edit: (pending: boolean) => recordWorkspaceFileDraft(window.webContents, target, pending)
  }
}

it('skips clean windows and prevents new drafts throughout runtime shutdown', async () => {
  const clean = trackedWindow(),
    dirty = trackedWindow()
  expect(dirty.edit(true)).toBe(true)
  const preparing = prepareWorkspaceFileWindowsToQuit([clean.window, dirty.window])
  expect(clean.edit(true)).toBe(false)
  expect(clean.requests()).toEqual([])
  expect(dirty.requests()).toHaveLength(1)
  dirty.edit(false)
  dirty.reply(dirty.requests()[0]!, true)
  const release = await preparing
  expect(dirty.edit(true)).toBe(false)
  expect(typeof release).toBe('function')
  if (typeof release === 'function') release()
  expect(clean.edit(true)).toBe(true)
})

it('resumes editing after failed archive and rejects late drafts or reads after successful archive', () => {
  const { window, edit } = trackedWindow()
  const failed = guardWorkspaceFileArchive(target)
  expect(edit(true)).toBe(false)
  failed(false)
  expect(edit(true)).toBe(true)
  expect(() => guardWorkspaceFileArchive(target)).toThrow()
  edit(false)
  const read = observeWorkspaceFileRead(window.webContents, target)
  guardWorkspaceFileArchive(target)(true)
  read?.()
  expect(edit(true)).toBe(false)
})

it('cancels a timed-out exit, restores editing and lets the next request succeed', async () => {
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const dirty = trackedWindow(),
    clean = trackedWindow()
  dirty.edit(true)
  const first = prepareWorkspaceFileWindowsToQuit([dirty.window, clean.window])
  const [expired] = dirty.requests()
  await vi.advanceTimersByTimeAsync(5000)
  expect(await first).toBeNull()
  expect(clean.edit(true)).toBe(true)
  clean.edit(false)
  const next = prepareWorkspaceFileWindowsToQuit([dirty.window, clean.window])
  expect(dirty.requests()).toHaveLength(2)
  const current = dirty.requests()[1]!
  expect(current).not.toBe(expired)
  dirty.reply(expired!, false)
  clean.reply(current, false)
  dirty.edit(false)
  dirty.reply(current, true)
  const retry = await next
  expect(typeof retry).toBe('function')
  if (typeof retry === 'function') retry()
})
