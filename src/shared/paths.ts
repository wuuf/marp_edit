/** Paths are passed around with forward slashes on every platform; Node accepts them on Windows too. */
export const toPosix = (path: string): string => (path.includes('\\') && !path.startsWith('/') ? path.replace(/\\/g, '/') : path)

export const dirname = (path: string): string => {
  const cut = path.lastIndexOf('/')
  return cut <= 0 ? '/' : path.slice(0, cut)
}

export const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

export const relativePath = (fromDir: string, to: string): string => {
  const a = fromDir.split('/').filter(Boolean)
  const b = to.split('/').filter(Boolean)
  if (/^[A-Za-z]:$/.test(b[0] ?? '') && a[0]?.toLowerCase() !== b[0].toLowerCase()) return to
  let same = 0
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++
  return [...a.slice(same).map(() => '..'), ...b.slice(same)].join('/')
}

/** Encodes a relative path so that it is safe inside `![](...)` and `url(...)`. */
export const encodePath = (path: string): string =>
  path.split('/').map((part) => encodeURIComponent(part).replace(/[()']/g, (c) => '%' + c.charCodeAt(0).toString(16))).join('/')

export const LOCAL_ORIGIN = 'marpedit://local'
export const FONT_ORIGIN = 'marpedit://fonts'

export const fileUrl = (path: string): string =>
  LOCAL_ORIGIN + (path.startsWith('/') ? '' : '/') + path.split('/').map((p) => (/^[A-Za-z]:$/.test(p) ? p : encodeURIComponent(p))).join('/')

export const urlToPath = (url: string): string => {
  const path = decodeURIComponent(new URL(url).pathname)
  return /^\/[A-Za-z]:/.test(path) ? path.slice(1) : path
}

/** Resolves an image reference from a document to a file path; null for remote and data URLs. */
export const resolveReference = (ref: string, baseDir: string | null): string | null => {
  if (!baseDir || ref.startsWith('#')) return null
  if (/^[a-z][a-z\d+.-]+:/i.test(ref) && !ref.startsWith(LOCAL_ORIGIN)) return null
  try {
    const url = new URL(ref, fileUrl(baseDir) + '/')
    return url.origin === 'null' || url.href.startsWith(LOCAL_ORIGIN) ? urlToPath(url.href) : null
  } catch {
    return null
  }
}

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'bmp']
export const MARKDOWN_EXTENSIONS = ['md', 'markdown', 'txt']
export const extension = (path: string): string => (/\.([^./]+)$/.exec(path)?.[1] ?? '').toLowerCase()
