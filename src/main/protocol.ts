import { app, net, protocol } from 'electron'
import { join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { extension, IMAGE_EXTENSIONS, urlToPath } from '../shared/paths'

const MEDIA = new Set([...IMAGE_EXTENSIONS, 'mp4', 'webm', 'mov', 'mp3', 'ogg', 'wav', 'woff', 'woff2', 'ttf', 'otf', 'css'])

export const registerScheme = (): void =>
  protocol.registerSchemesAsPrivileged([
    { scheme: 'marpedit', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
  ])

const inside = (root: string, pathname: string): string | null => {
  const path = normalize(join(root, decodeURIComponent(pathname)))
  return path.startsWith(root + sep) ? path : null
}

export const fontPath = (pathname: string) => inside(join(app.getAppPath(), 'resources', 'fonts'), pathname)

/** marpedit://app = the interface, marpedit://fonts = bundled fonts, marpedit://local = media files of the user's documents. */
export const handleScheme = (): void =>
  protocol.handle('marpedit', async (request) => {
    const url = new URL(request.url)
    let path: string | null = null
    if (url.host === 'app') path = inside(join(import.meta.dirname, '../renderer'), url.pathname)
    else if (url.host === 'fonts') path = fontPath(url.pathname)
    else if (url.host === 'local' && MEDIA.has(extension(url.pathname))) path = urlToPath(request.url)
    if (!path) return new Response(null, { status: 404 })
    try {
      const response = await net.fetch(pathToFileURL(path).href, { headers: request.headers })
      const headers = new Headers(response.headers)
      // The preview frame is sandboxed and has an opaque origin.
      headers.set('Access-Control-Allow-Origin', '*')
      if (url.host === 'local') headers.set('Cache-Control', 'no-cache')
      return new Response(response.body, { status: response.status, headers })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
