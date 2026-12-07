import type { BrowserWindow, WebContents } from 'electron'

const windows = new WeakMap<WebContents, { window: BrowserWindow; closing: boolean }>()

export function trackWorkspaceFileWindow(window: BrowserWindow) {
  const state = { window, closing: false }
  windows.set(window.webContents, state)
  window.on('close', () => {
    state.closing = true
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

export async function prepareWorkspaceFileWindowsToQuit(openWindows: BrowserWindow[]) {
  const results = await Promise.all(
    openWindows.map(async (win) => {
      const page = win.webContents
      if (!windows.has(page) || page.isDestroyed() || !page.getURL()) return true
      try {
        return (
          (await page.executeJavaScript(
            'window.cleancode?.workspaceFileExit?.prepare() ?? true'
          )) === true
        )
      } catch {
        return win.isDestroyed() || page.isDestroyed()
      }
    })
  )
  return results.every(Boolean)
}
