import { app } from 'electron'
import { readFileSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Session, Settings, StoredTheme } from '../shared/types'
import { toPosix } from '../shared/paths'

const file = (name: string) => join(app.getPath('userData'), name)

const defaults: Settings = {
  appearance: 'system',
  palette: 'lagune',
  fontSize: 14,
  autoSave: false,
  compactHtml: true,
  workspace: null,
  recent: [],
  sidebar: 'slides',
  preview: true,
  panel: false,
  sidebarWidth: 230,
  previewWidth: 46
}

const readJson = <T>(name: string): T | null => {
  try {
    return JSON.parse(readFileSync(file(name), 'utf8')) as T
  } catch {
    return null
  }
}

// Writes to one file never overlap, and a crash halfway leaves the previous version intact.
const queues = new Map<string, Promise<void>>()
const writeJson = (name: string, value: unknown): Promise<void> => {
  const text = JSON.stringify(value)
  const next = (queues.get(name) ?? Promise.resolve()).catch(() => {}).then(async () => {
    await mkdir(app.getPath('userData'), { recursive: true })
    await writeFile(file(`${name}.tmp`), text)
    await rename(file(`${name}.tmp`), file(name))
  })
  queues.set(name, next)
  return next
}

export let settings: Settings = defaults
export const loadSettings = (): Settings => (settings = { ...defaults, ...readJson<Partial<Settings>>('settings.json') })
export const updateSettings = (patch: Partial<Settings>): Settings => {
  settings = { ...settings, ...patch }
  writeJson('settings.json', settings).catch(console.error)
  return settings
}

interface StoredSession extends Session {
  clean: boolean
}
let lastSession: Session | null = null
export const loadSession = (): { session: Session | null; crashed: boolean } => {
  const stored = readJson<StoredSession>('session.json')
  if (!stored?.tabs?.length) return { session: null, crashed: false }
  lastSession = { tabs: stored.tabs, active: stored.active }
  return { session: lastSession, crashed: !stored.clean && stored.tabs.some((tab) => tab.content !== undefined) }
}
export const saveSession = (session: Session, clean = false): Promise<void> => {
  lastSession = session
  return writeJson('session.json', { ...session, clean })
}
export const markCleanExit = async (): Promise<void> => {
  if (lastSession) await saveSession(lastSession, true)
  await Promise.allSettled(queues.values())
}

const themeDir = () => file('themes')
export const userThemes = async (): Promise<StoredTheme[]> => {
  const names = await readdir(themeDir()).catch(() => [] as string[])
  return Promise.all(
    names.filter((name) => name.endsWith('.css')).map(async (name) => {
      const path = join(themeDir(), name)
      return { path: toPosix(path), css: await readFile(path, 'utf8') }
    })
  )
}
export const addTheme = async (source: string): Promise<string> => {
  const css = await readFile(source, 'utf8')
  const name = /\/\*[\s\S]*?@theme\s+([\w-]+)[\s\S]*?\*\//.exec(css)?.[1]
  if (!name) throw new Error('In der CSS-Datei fehlt der Kommentar „/* @theme name */“.')
  await mkdir(themeDir(), { recursive: true })
  await writeFile(join(themeDir(), basename(source)), css)
  return name
}
