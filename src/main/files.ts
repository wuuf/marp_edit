import { watch, type FSWatcher } from 'node:fs'
import { chmod, copyFile, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { FileNode, OpenedFile, SaveRequest, SaveResult, StoredTheme } from '../shared/types'
import { extension, IMAGE_EXTENSIONS, MARKDOWN_EXTENSIONS, resolveReference, toPosix } from '../shared/paths'

export const readDocument = async (path: string): Promise<OpenedFile> => {
  const [bytes, info] = await Promise.all([readFile(path), stat(path)])
  let text: string
  let converted = false
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
    converted = true
  }
  const bom = text.startsWith('\uFEFF')
  if (bom) text = text.slice(1)
  const crlf = /\r\n/.test(text)
  return { path: toPosix(path), content: text.replace(/\r\n?/g, '\n'), mtime: info.mtimeMs, crlf, bom, converted }
}

const mtimeOf = (path: string) => stat(path).then((info) => info.mtimeMs, () => null)

export const saveDocument = async (request: SaveRequest): Promise<SaveResult> => {
  const before = await stat(request.path).catch(() => null)
  if (request.expectedMtime !== undefined && before && before.mtimeMs !== request.expectedMtime) {
    return { ok: false, conflict: true }
  }
  const text = (request.bom ? '\uFEFF' : '') + (request.crlf ? request.content.replace(/\n/g, '\r\n') : request.content)
  // Write next to the target and swap, so that a crash never leaves half a file. Follows symlinks.
  const target = before ? await realpath(request.path) : request.path
  const temp = join(dirname(target), `.${basename(target)}.${process.pid}.tmp`)
  try {
    await writeFile(temp, text)
    if (before) await chmod(temp, before.mode).catch(() => {})
    await rename(temp, target)
  } catch {
    await rm(temp, { force: true }).catch(() => {})
    await writeFile(target, text)
  }
  return { ok: true, mtime: (await stat(target)).mtimeMs }
}

export const documentMtime = mtimeOf

const kindOf = (name: string): FileNode['kind'] => {
  const ext = extension(name)
  if (MARKDOWN_EXTENSIONS.includes(ext)) return 'markdown'
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image'
  return ext === 'css' ? 'css' : 'other'
}

const SKIP = new Set(['node_modules', 'out', 'dist', 'release', 'target', '__pycache__'])
const MAX_ENTRIES = 5000

export const readTree = async (root: string): Promise<FileNode[]> => {
  let count = 0
  const walk = async (dir: string, depth: number): Promise<FileNode[]> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    const nodes: FileNode[] = []
    for (const entry of entries) {
      if (entry.name.startsWith('.') || count++ > MAX_ENTRIES) continue
      const path = toPosix(join(dir, entry.name))
      if (entry.isDirectory()) {
        if (SKIP.has(entry.name) || depth > 8) continue
        nodes.push({ name: entry.name, path, kind: 'dir', children: await walk(path, depth + 1) })
      } else {
        nodes.push({ name: entry.name, path, kind: kindOf(entry.name) })
      }
    }
    return nodes.sort(
      (a, b) => Number(b.kind === 'dir') - Number(a.kind === 'dir') || a.name.localeCompare(b.name, 'de', { numeric: true })
    )
  }
  return walk(root, 0)
}

/** Marp themes lying next to a document or in the project's root or `themes` folder. */
export const findThemes = async (dirs: string[]): Promise<StoredTheme[]> => {
  const found = new Map<string, StoredTheme>()
  for (const dir of new Set(dirs.flatMap((d) => [d, join(d, 'themes')]))) {
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      if (!name.endsWith('.css')) continue
      const path = toPosix(join(dir, name))
      const css = await readFile(path, 'utf8').catch(() => '')
      if (/@theme\s+[\w-]+/.test(css)) found.set(path, { path, css })
    }
  }
  return [...found.values()]
}

const cleanName = (name: string): string => {
  const ext = extname(name)
  const stem = basename(name, ext).normalize('NFC').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|-+$/g, '')
  return (stem || 'bild') + ext.toLowerCase()
}

/** Puts an image into `assets/` beside the document and returns its path relative to the document. */
export const importImage = async (docDir: string, name: string, source: string | Uint8Array): Promise<string> => {
  const bytes = typeof source === 'string' ? await readFile(source) : Buffer.from(source)
  const assets = join(docDir, 'assets')
  await mkdir(assets, { recursive: true })
  const wanted = cleanName(name)
  const ext = extname(wanted)
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? wanted : `${basename(wanted, ext)}-${n}${ext}`
    const existing = await readFile(join(assets, candidate)).catch(() => null)
    if (existing?.equals(bytes)) return `assets/${candidate}`
    if (!existing) {
      await writeFile(join(assets, candidate), bytes, { flag: 'wx' })
      return `assets/${candidate}`
    }
  }
}

/** After "save as" into another folder: brings along the images the document refers to by relative path. */
export const copyReferences = async (refs: string[], fromDir: string, toDir: string): Promise<number> => {
  let copied = 0
  for (const ref of new Set(refs)) {
    if (/^([a-z][a-z\d+.-]*:|\/)/i.test(ref)) continue
    const source = resolveReference(ref, fromDir)
    const target = resolveReference(ref, toDir)
    if (!source || !target || !target.startsWith(toDir + '/')) continue
    if ((await mtimeOf(target)) !== null || (await mtimeOf(source)) === null) continue
    await mkdir(dirname(target), { recursive: true })
    await copyFile(source, target)
    copied++
  }
  return copied
}

let watcher: FSWatcher | null = null
export const watchFolder = (root: string | null, onChange: () => void): void => {
  watcher?.close()
  watcher = null
  if (!root) return
  let timer: NodeJS.Timeout | undefined
  try {
    watcher = watch(root, { recursive: true }, (_event, name) => {
      if (name && /(^|[\\/])(\.|node_modules)/.test(name)) return
      clearTimeout(timer)
      timer = setTimeout(onChange, 300)
    })
    watcher.on('error', () => {})
  } catch {
    // Some network drives cannot be watched. The tree still refreshes when the window gets focus.
  }
}
