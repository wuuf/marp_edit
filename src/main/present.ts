import { BrowserWindow, ipcMain, powerSaveBlocker, screen } from 'electron'
import type { DeckState } from '../shared/types'
import { hardenWindow, loadPage, preload } from './windows'

let state: DeckState | null = null
let audience: BrowserWindow | null = null
let presenter: BrowserWindow | null = null
let blocker: number | null = null

const windows = () => [audience, presenter].filter((win): win is BrowserWindow => !!win && !win.isDestroyed())
const broadcast = (channel: string, payload: unknown) => windows().forEach((win) => win.webContents.send(channel, payload))

const stop = (): void => {
  const open = windows()
  audience = presenter = state = null
  if (blocker !== null) powerSaveBlocker.stop(blocker)
  blocker = null
  open.forEach((win) => win.destroy())
}

const openWindow = (role: 'audience' | 'presenter', options: Electron.BrowserWindowConstructorOptions): BrowserWindow => {
  const win = new BrowserWindow({
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    ...options,
    webPreferences: { preload, sandbox: true, spellcheck: false }
  })
  hardenWindow(win)
  win.on('closed', () => {
    // Closing either window with its own close button ends the presentation.
    if (state && (win === audience || win === presenter)) stop()
  })
  loadPage(win, 'present', { role })
  return win
}

const openPresenter = (editor: BrowserWindow): void => {
  if (presenter || !state) return
  const home = screen.getDisplayMatching(editor.getBounds()).workArea
  const width = Math.min(1200, home.width - 40)
  const height = Math.min(780, home.height - 40)
  presenter = openWindow('presenter', {
    title: 'Referentenansicht', width, height,
    x: Math.round(home.x + (home.width - width) / 2), y: Math.round(home.y + (home.height - height) / 2)
  })
  state.presenter = true
}

export const registerPresentation = (getEditor: () => BrowserWindow | null): void => {
  ipcMain.handle('present:start', (_event, next: DeckState) => {
    const editor = getEditor()
    if (!editor) return
    stop()
    state = { ...next, startedAt: Date.now() }
    const home = screen.getDisplayMatching(editor.getBounds())
    const other = screen.getAllDisplays().find((display) => display.id !== home.id)
    const display = other ?? home
    // With a single screen the presenter view needs the space, so the slides open in a normal window.
    const windowed = next.presenter && !other
    audience = openWindow('audience', windowed
      ? { title: 'Präsentation', width: 960, height: 540, x: home.workArea.x + 20, y: home.workArea.y + 20 }
      : { title: 'Präsentation', ...display.bounds, fullscreen: true, frame: false })
    if (next.presenter) openPresenter(editor)
    blocker = powerSaveBlocker.start('prevent-display-sleep')
  })
  ipcMain.handle('present:state', () => state)
  ipcMain.on('present:update', (_event, patch: Pick<DeckState, 'render' | 'title' | 'baseDir'>) => {
    if (!state || !patch.render.html.length) return
    state = { ...state, ...patch, index: Math.min(state.index, patch.render.html.length - 1) }
    broadcast('present:state', state)
  })
  ipcMain.on('present:goto', (_event, index: number, step: number) => {
    if (!state) return
    state = { ...state, index, step }
    broadcast('present:position', { index, step })
  })
  ipcMain.on('present:blank', (_event, blank: boolean) => broadcast('present:blank', blank))
  ipcMain.on('present:open-presenter', () => {
    const editor = getEditor()
    if (editor) openPresenter(editor)
  })
  ipcMain.on('present:stop', stop)
}

export const stopPresentation = stop
