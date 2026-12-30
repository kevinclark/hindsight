/**
 * Hindsight desktop app: the same page as hindsight.html in a window, plus the team's log library (src/hub/).
 * This file owns the window, the single-instance lock and the page's way into the library (hub-ipc.ts).
 */
import { app, BrowserWindow, powerSaveBlocker, screen, shell } from 'electron'
import { join } from 'node:path'
import { registerHub } from './hub-ipc.ts'

// A test or demo run keeps its settings, library and caches in a folder of its own (before the lock, which is per data folder).
if (process.env.HINDSIGHT_USER_DATA) app.setPath('userData', process.env.HINDSIGHT_USER_DATA)

// One Hindsight per machine: two would append to the same manifest (src/hub/catalog.ts, one writer per file).
const first = app.requestSingleInstanceLock()
if (!first) app.quit()

let window: BrowserWindow | null = null

/** The pit display opens full screen on a monitor Hindsight is not on; with one screen, in a window. */
function pitWindow(): Electron.BrowserWindowConstructorOptions {
  const here = screen.getDisplayMatching(window!.getBounds()).id
  const other = screen.getAllDisplays().find((d) => d.id !== here)
  return { title: 'Pit display', backgroundColor: '#000000', autoHideMenuBar: true, ...(other ? { ...other.bounds, fullscreen: true } : { width: 1280, height: 748 }) }
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1400, height: 900, title: 'Hindsight',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  // The page is local; every link out opens in the user's browser.
  // The one window of the page's own is the pit display (src/ui/PitTool.svelte), a blank page it draws into.
  window.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (frameName === 'hindsight-pit' && /^(about:blank)?$/.test(url)) return { action: 'allow', overrideBrowserWindowOptions: pitWindow() }
    if (/^https:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('did-create-window', (pit) => {
    const awake = powerSaveBlocker.start('prevent-display-sleep')
    const close = () => { if (!pit.isDestroyed()) pit.close() }
    window?.once('closed', close)
    pit.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    pit.on('closed', () => { powerSaveBlocker.stop(awake); window?.off('closed', close) })
  })
  // One line each to stdout, to tell a navigation from a crashed renderer when the page reloads without being asked.
  window.webContents.on('did-start-navigation', ({ url, isSameDocument, isMainFrame }) => { if (!isSameDocument && isMainFrame) console.log(`did-start-navigation url=${url}`) })
  window.webContents.on('render-process-gone', (_e, details) => console.log(`render-process-gone reason=${details.reason}`))
  window.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault() })
  void window.loadFile(join(__dirname, '..', 'dist', 'index.html'))
  window.on('closed', () => { window = null })
}

app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus() } })
if (first) void app.whenReady().then(() => {
  registerHub(() => window)
  createWindow()
})
app.on('window-all-closed', () => app.quit())
