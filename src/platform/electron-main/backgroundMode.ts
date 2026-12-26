import { app, BrowserWindow, Menu, nativeImage, powerSaveBlocker, Tray } from 'electron'
import { getDesktopPreferences, observeDesktopPreferences } from './desktopPreferences'
import type { AgentActivityRuntime } from './agentActivityRuntimeComposition'
import { manageWakeLock } from './wakeLock'

let shuttingDown = false
let tray: Tray | undefined
function restoreWindow() {
  const window = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}
export function bindBackgroundClose(window: BrowserWindow, icon?: string) {
  window.on('close', (event) => {
    if (shuttingDown || event.defaultPrevented || !getDesktopPreferences().background || !icon)
      return
    try {
      if (!tray) {
        const image = nativeImage.createFromPath(icon)
        if (image.isEmpty()) return
        const next = new Tray(image.resize({ width: 18, height: 18 }))
        next.setToolTip(app.name)
        next.on('click', restoreWindow)
        next.setContextMenu(
          Menu.buildFromTemplate([{ label: app.name, click: restoreWindow }, { role: 'quit' }])
        )
        tray = next
      }
      event.preventDefault()
      window.hide()
    } catch {
      if (!window.isDestroyed()) window.show()
    }
  })
}
export function startBackgroundMode(activity: AgentActivityRuntime) {
  const lock = manageWakeLock(powerSaveBlocker)
  const sync = () => {
    const { awake, background } = getDesktopPreferences()
    if (!background && tray) {
      restoreWindow()
      tray.destroy()
      tray = undefined
    }
    const working =
      awake &&
      activity
        .list()
        .some((s) => s.status === 'working' || s.invocations.some((i) => i.status === 'working'))
    lock.set(working)
  }
  const unsubscribe = activity.registry.subscribe(sync)
  const off = observeDesktopPreferences(sync)
  app.on('activate', restoreWindow)
  sync()
  return () => {
    shuttingDown = true
    app.removeListener('activate', restoreWindow)
    off()
    unsubscribe()
    lock.set(false)
    tray?.destroy()
    tray = undefined
  }
}
