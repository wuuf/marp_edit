import { app, BrowserWindow, dialog, ipcMain, nativeTheme, session as sessions, shell } from 'electron'
import { statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { ExportRequest, SaveRequest, Session, Settings, Startup } from '../shared/types'
import { extension, IMAGE_EXTENSIONS, MARKDOWN_EXTENSIONS, toPosix } from '../shared/paths'
import { copyReferences, documentMtime, findThemes, importImage, readDocument, readTree, saveDocument, watchFolder } from './files'
import { addTheme, loadSession, loadSettings, markCleanExit, saveSession, settings, updateSettings, userThemes } from './store'
import { buildMenu } from './menu'
import { registerPresentation, stopPresentation } from './present'
import { handleScheme, registerScheme } from './protocol'
import { runExport } from './export'
import { disableSpellcheck, hardenWindow, loadPage, openExternal, preload, REPOSITORY } from './windows'

if (process.env.MARP_EDITOR_USER_DATA) app.setPath('userData', process.env.MARP_EDITOR_USER_DATA)
registerScheme()
// No background traffic: Chromium would otherwise look for component updates and dictionaries.
app.commandLine.appendSwitch('disable-component-update')
app.commandLine.appendSwitch('disable-background-networking')

let editor: BrowserWindow | null = null
let ready = false
let closing = false
const waiting: string[] = []

const openPath = (path: string): void => {
  if (editor && ready) {
    editor.webContents.send('open-files', [toPosix(path)])
    if (editor.isMinimized()) editor.restore()
    editor.focus()
  } else {
    waiting.push(toPosix(path))
    if (app.isReady() && !editor) createEditor()
  }
}

const filesFrom = (argv: string[], cwd: string): string[] =>
  argv.slice(1).filter((arg) => !arg.startsWith('-') && MARKDOWN_EXTENSIONS.includes(extension(arg))).map((arg) => resolve(cwd, arg)).filter((path) => {
    try {
      return statSync(path).isFile()
    } catch {
      return false
    }
  })

const createEditor = (): void => {
  ready = closing = false
  const win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 760, minHeight: 480,
    show: false,
    title: app.name,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1d21' : '#ffffff',
    webPreferences: { preload, sandbox: true, spellcheck: false }
  })
  editor = win
  hardenWindow(win)
  win.once('ready-to-show', () => win.show())
  win.on('focus', () => win.webContents.send('focus'))
  win.on('close', (event) => {
    if (closing || !ready) return
    event.preventDefault()
    win.webContents.send('close-request')
  })
  win.on('closed', () => {
    if (editor === win) editor = null
    stopPresentation()
    watchFolder(null, () => {})
  })
  // Unsaved text is in the session file, so a crashed interface can simply be loaded again.
  win.webContents.on('render-process-gone', (_event, details) => {
    ready = false
    if (details.reason !== 'clean-exit' && !win.isDestroyed()) loadPage(win, 'index')
  })
  loadPage(win, 'index')
}

const editorWindow = (): BrowserWindow => {
  if (!editor) throw new Error('Kein Editorfenster')
  return editor
}

const MARKDOWN_FILTER = { name: 'Markdown', extensions: MARKDOWN_EXTENSIONS }

const registerIpc = (): void => {
  const setWorkspace = (path: string | null) => {
    updateSettings({ workspace: path })
    watchFolder(path, () => editor?.webContents.send('workspace-changed'))
  }

  ipcMain.handle('startup', (): Startup => {
    const { session, crashed } = loadSession()
    if (settings.workspace) setWorkspace(settings.workspace)
    ready = true
    return { settings, session, crashed, files: waiting.splice(0), platform: process.platform }
  })
  ipcMain.handle('settings:update', (_event, patch: Partial<Settings>) => {
    if (patch.workspace !== undefined) setWorkspace(patch.workspace)
    updateSettings(patch)
    if (patch.appearance) nativeTheme.themeSource = patch.appearance
    if (patch.appearance || patch.palette || patch.recent || patch.autoSave !== undefined || patch.compactHtml !== undefined) buildMenu(() => editor, openPath)
  })
  ipcMain.handle('session:save', (_event, session: Session) => saveSession(session))
  ipcMain.on('close-confirmed', async () => {
    closing = true
    await markCleanExit()
    editor?.close()
    if (quitting) app.quit()
  })
  ipcMain.on('close-cancelled', () => (quitting = false))

  ipcMain.handle('file:read', (_event, path: string) => readDocument(path))
  ipcMain.handle('file:save', (_event, request: SaveRequest) => saveDocument(request))
  ipcMain.handle('file:mtime', (_event, path: string) => documentMtime(path))
  ipcMain.handle('file:tree', (_event, path: string) => readTree(path))
  ipcMain.handle('file:exists', async (_event, paths: string[]) => Promise.all(paths.map(async (path) => (await documentMtime(path)) !== null)))
  ipcMain.handle('file:import-image', (_event, dir: string, name: string, source: string | Uint8Array) => importImage(dir, name, source))
  ipcMain.handle('file:copy-references', (_event, refs: string[], from: string, to: string) => copyReferences(refs, from, to))
  ipcMain.handle('file:reveal', (_event, path: string) => shell.showItemInFolder(resolve(path)))
  ipcMain.handle('open-external', (_event, url: string) => openExternal(url))

  ipcMain.handle('themes:list', async (_event, dirs: string[]) => [...(await userThemes()), ...(await findThemes(dirs))])
  ipcMain.handle('themes:add', async () => {
    const result = await dialog.showOpenDialog(editorWindow(), { title: 'Marp-Theme auswählen', filters: [{ name: 'CSS', extensions: ['css'] }] })
    return result.canceled ? null : addTheme(result.filePaths[0])
  })

  ipcMain.handle('dialog:open', async () => {
    const result = await dialog.showOpenDialog(editorWindow(), {
      properties: ['openFile', 'multiSelections'], filters: [MARKDOWN_FILTER, { name: 'Alle Dateien', extensions: ['*'] }]
    })
    return result.filePaths.map(toPosix)
  })
  ipcMain.handle('dialog:folder', async () => {
    const result = await dialog.showOpenDialog(editorWindow(), { properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : toPosix(result.filePaths[0])
  })
  ipcMain.handle('dialog:image', async () => {
    const result = await dialog.showOpenDialog(editorWindow(), {
      properties: ['openFile', 'multiSelections'], filters: [{ name: 'Bilder', extensions: IMAGE_EXTENSIONS }]
    })
    return result.filePaths.map(toPosix)
  })
  ipcMain.handle('dialog:save', async (_event, suggested: string) => {
    const result = await dialog.showSaveDialog(editorWindow(), {
      defaultPath: suggested.includes('/') ? suggested : join(settings.workspace ?? app.getPath('documents'), suggested), filters: [MARKDOWN_FILTER]
    })
    return result.canceled || !result.filePath ? null : toPosix(result.filePath)
  })
  ipcMain.handle('dialog:ask', async (_event, message: string, detail: string, buttons: string[]) => {
    const result = await dialog.showMessageBox(editorWindow(), { type: 'warning', message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true })
    return result.response
  })

  ipcMain.handle('export', async (_event, request: ExportRequest) => {
    const images = request.format === 'png' || request.format === 'jpeg'
    const folder = request.baseDir ?? settings.workspace ?? app.getPath('documents')
    let target: string
    if (images) {
      const result = await dialog.showOpenDialog(editorWindow(), {
        title: 'Zielordner für die Bilder', buttonLabel: 'Hier ablegen', defaultPath: folder, properties: ['openDirectory', 'createDirectory']
      })
      if (result.canceled) return null
      target = join(result.filePaths[0], `${request.suggestedName}-Folien`)
    } else {
      const result = await dialog.showSaveDialog(editorWindow(), {
        defaultPath: join(folder, `${request.suggestedName}.${request.format}`), filters: [{ name: request.format.toUpperCase(), extensions: [request.format] }]
      })
      if (result.canceled || !result.filePath) return null
      target = result.filePath
    }
    const missing = await runExport(request, target)
    return { path: toPosix(target), missing }
  })

  registerPresentation(() => editor)
}

let quitting = false
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  waiting.push(...filesFrom(process.argv, process.cwd()).map(toPosix))
  app.on('second-instance', (_event, argv, cwd) => {
    filesFrom(argv, cwd).forEach(openPath)
    if (editor?.isMinimized()) editor.restore()
    editor?.focus()
  })
  // macOS hands over files from the Finder through this event, possibly before the app is ready.
  app.on('open-file', (event, path) => {
    event.preventDefault()
    openPath(path)
  })
  app.on('before-quit', () => (quitting = true))
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  app.on('activate', () => {
    if (!editor) createEditor()
  })
  app.whenReady().then(() => {
    loadSettings()
    nativeTheme.themeSource = settings.appearance
    disableSpellcheck(sessions.defaultSession)
    handleScheme()
    registerIpc()
    const credits = 'Ein Vibe-Coding-Projekt von Michael Graf\nUnter der Apache-2.0-Lizenz'
    const copyright = '© 2026 Michael Graf'
    // Linux has no field for credits.
    app.setAboutPanelOptions({
      applicationName: app.name,
      applicationVersion: app.getVersion(),
      version: '',
      ...(process.platform === 'linux'
        ? { copyright: `${credits}\n${copyright}`, website: REPOSITORY }
        : { credits: `${credits}\n${REPOSITORY.replace('https://', '')}`, copyright })
    })
    buildMenu(() => editor, openPath)
    createEditor()
  })
}
