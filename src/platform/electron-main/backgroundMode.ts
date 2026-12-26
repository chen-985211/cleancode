import { app, type BrowserWindow, Menu, nativeImage, powerSaveBlocker, Tray } from 'electron'
import { getDesktopPreferences, observeDesktopPreferences } from './desktopPreferences'
import type { AgentActivityRuntime } from './agentActivityRuntimeComposition'
import { manageWakeLock } from './wakeLock'

let shuttingDown = false
let tray: Tray | undefined
let mainWindow: BrowserWindow | undefined

function restoreWindow() {
  const window = mainWindow
  if (!window || window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

function ensureTray(icon?: string) {
  if (tray && !tray.isDestroyed()) return true
  if (!icon) return false
  let next: Tray | undefined
  try {
    const image = nativeImage.createFromPath(icon)
    if (image.isEmpty()) return false
    next = new Tray(image.resize({ width: 18, height: 18 }))
    next.setToolTip(app.name)
    next.on('click', restoreWindow)
    next.setContextMenu(
      Menu.buildFromTemplate([{ label: app.name, click: restoreWindow }, { role: 'quit' }])
    )
    tray = next
    return true
  } catch {
    next?.destroy()
    return false
  }
}

export function bindBackgroundClose(window: BrowserWindow, icon?: string) {
  mainWindow = window
  window.once('closed', () => {
    if (mainWindow === window) {
      mainWindow = undefined
      tray?.destroy()
      tray = undefined
    }
  })
  window.on('close', (event) => {
    if (shuttingDown || event.defaultPrevented || !getDesktopPreferences().background) return
    if (!ensureTray(icon)) return
    event.preventDefault()
    window.hide()
  })
  window.on('minimize', () => {
    if (shuttingDown || !getDesktopPreferences().minimizeToTray) return
    if (ensureTray(icon)) window.hide()
  })
}
export function startBackgroundMode(activity: AgentActivityRuntime) {
  const lock = manageWakeLock(powerSaveBlocker)
  const sync = () => {
    const { awake, background, minimizeToTray } = getDesktopPreferences()
    if (!background && !minimizeToTray && tray) {
      if (!mainWindow?.isVisible()) restoreWindow()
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
