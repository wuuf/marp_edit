import { shell, type BrowserWindow, type Session } from 'electron'
import { join } from 'node:path'

export const preload = join(import.meta.dirname, '../preload/index.cjs')

export const REPOSITORY = 'https://github.com/wuuf/marp_edit'

export const loadPage = (win: BrowserWindow, name: string, query: Record<string, string> = {}): void => {
  const dev = process.env.ELECTRON_RENDERER_URL
  const url = `${dev ?? 'marpedit://app'}/${name}.html?${new URLSearchParams(query)}`
  win.loadURL(url).catch((error) => console.error('Seite konnte nicht geladen werden:', error))
}

export const openExternal = (url: string): void => {
  if (/^(https?|mailto):/i.test(url)) shell.openExternal(url).catch(console.error)
}

/** The app never navigates away from its own pages, whatever a document links to. */
export const hardenWindow = (win: BrowserWindow): void => {
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents, permission, done) => done(permission === 'clipboard-sanitized-write'))
}

/** Chromium loads dictionaries from a Google server on Windows and Linux as soon as a language is set. */
export const disableSpellcheck = (session: Session): void => {
  session.setSpellCheckerEnabled(false)
  if (process.platform !== 'darwin') session.setSpellCheckerLanguages([])
}
