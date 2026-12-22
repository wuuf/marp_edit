import { readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import marpBrowserScript from '@marp-team/marp-core/lib/browser.js?raw'
import type { RenderResult } from '../shared/types'
import { extension, FONT_ORIGIN, resolveReference } from '../shared/paths'
import { fontPath } from './protocol'

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
  avif: 'image/avif', bmp: 'image/bmp', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', css: 'text/css'
}

const decode = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const replaceAsync = async (text: string, pattern: RegExp, fn: (m: RegExpMatchArray) => Promise<string>): Promise<string> => {
  const parts: string[] = []
  let last = 0
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(last, match.index), await fn(match))
    last = match.index! + match[0].length
  }
  return parts.join('') + text.slice(last)
}

/** Turns every local image, video and font into a data URL so that the result is a single file. */
export const createEmbedder = (baseDir: string | null) => {
  const cache = new Map<string, Promise<string | null>>()
  const missing = new Set<string>()

  const load = (ref: string): Promise<string | null> => {
    const known = cache.get(ref)
    if (known) return known
    const job = (async () => {
      const font = ref.startsWith(FONT_ORIGIN)
      const path = font ? fontPath(new URL(ref).pathname) : resolveReference(ref, baseDir)
      if (!path) {
        if (!baseDir && !/^([a-z][a-z\d+.-]*:|#)/i.test(ref)) missing.add(ref)
        return null
      }
      const mime = MIME[extension(path)]
      const bytes = mime ? await readFile(path).catch(() => null) : null
      if (!bytes) {
        missing.add(decodeURIComponent(ref))
        return null
      }
      return `data:${mime};base64,${bytes.toString('base64')}`
    })()
    cache.set(ref, job)
    return job
  }

  const css = (text: string) =>
    replaceAsync(text, /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/g, async (m) => {
      const data = await load(m[1] ?? m[2] ?? m[3])
      return data ? `url("${data}")` : m[0]
    })

  const html = async (text: string) => {
    const media = await replaceAsync(text, /<(?:img|video|audio|source)\b[^>]*>/gi, (tag) =>
      replaceAsync(tag[0], /(\s(?:src|poster)=)(?:"([^"]*)"|'([^']*)')/gi, async (m) => {
        const data = await load(decode(m[2] ?? m[3]))
        return data ? `${m[1]}"${data}"` : m[0]
      })
    )
    return replaceAsync(media, /<[a-z][^<>]*\sstyle="[^"]*url\([^"]*"[^<>]*>/gi, (tag) =>
      replaceAsync(tag[0], /\sstyle="([^"]*)"/gi, async (m) => ` style="${escapeHtml(await css(decode(m[1])))}"`)
    )
  }
  return { css, html, missing }
}

/** Keyboard, mouse and touch navigation for exported slides. Plain JavaScript, because it runs in any browser. */
const DECK_SCRIPT = `(() => {
  const slides = [...document.querySelectorAll('.slide')]
  const count = (s) => Math.max(0, ...[...s.querySelectorAll('[data-marpit-fragment]')].map((e) => +e.dataset.marpitFragment))
  let index = Math.min(slides.length, Math.max(1, parseInt(location.hash.slice(1)) || 1)) - 1, step = 0
  const show = () => {
    slides.forEach((s, i) => s.classList.toggle('current', i === index))
    slides[index].querySelectorAll('[data-marpit-fragment]').forEach((e) => { e.style.visibility = +e.dataset.marpitFragment > step ? 'hidden' : '' })
    history.replaceState(null, '', '#' + (index + 1))
  }
  const next = () => { if (step < count(slides[index])) step++; else if (index < slides.length - 1) { index++; step = 0 } show() }
  const prev = () => { if (step > 0) step--; else if (index > 0) { index--; step = count(slides[index]) } show() }
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) next()
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) prev()
    else if (e.key === 'Home') { index = step = 0; show() }
    else if (e.key === 'End') { index = slides.length - 1; step = count(slides[index]); show() }
    else if (e.key === 'f') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
    else return
    e.preventDefault()
  })
  addEventListener('click', (e) => { if (!e.target.closest('a,video,audio,button,input')) e.clientX < innerWidth / 3 ? prev() : next() })
  let x = null
  addEventListener('touchstart', (e) => { x = e.touches[0].clientX }, { passive: true })
  addEventListener('touchend', (e) => { const d = e.changedTouches[0].clientX - x; if (Math.abs(d) > 40) { d < 0 ? next() : prev() } })
  addEventListener('hashchange', () => { index = Math.min(slides.length, Math.max(1, parseInt(location.hash.slice(1)) || 1)) - 1; step = 0; show() })
  show()
})()`

export type PageKind = 'deck' | 'print' | 'notes' | 'document'

const layout = (kind: PageKind, width: number, height: number): string => {
  switch (kind) {
    case 'deck':
      return `html,body{margin:0;height:100%;background:#000;overflow:hidden}
.slide{position:fixed;inset:0;visibility:hidden}.slide.current{visibility:visible}
.slide .marpit,.slide svg[data-marpit-svg]{display:block;width:100%;height:100%}
@media print{@page{size:${width}px ${height}px;margin:0}html,body{height:auto;overflow:visible}
.slide{position:static;visibility:visible;width:${width}px;height:${height}px;break-after:page}.slide [data-marpit-fragment]{visibility:visible!important}}`
    case 'print':
      return `@page{size:${width}px ${height}px;margin:0}html,body{margin:0;background:#fff}
.slide{width:${width}px;height:${height}px;overflow:hidden;break-after:page;break-inside:avoid}.slide:last-child{break-after:auto}
.slide .marpit{display:block}.slide svg[data-marpit-svg]{display:block;width:${width}px!important;height:${height}px!important}`
    case 'notes':
      return `@page{size:A4 portrait;margin:16mm 18mm}html,body{margin:0;background:#fff}
.slide{break-after:page}.slide:last-child{break-after:auto}
.slide .marpit{display:block;border:1px solid #bbb}.slide svg[data-marpit-svg]{display:block;width:100%!important;height:auto!important;aspect-ratio:${width}/${height}}
.notes{margin-top:8mm;font:11.5pt/1.5 system-ui,sans-serif;color:#111;white-space:pre-wrap;overflow-wrap:break-word}
.notes small{display:block;margin-bottom:3mm;color:#666;font-size:9pt}`
    case 'document':
      return '@page{size:A4;margin:20mm}'
  }
}

export const buildPage = async (
  render: RenderResult, kind: PageKind, title: string, baseDir: string | null
): Promise<{ html: string; missing: string[] }> => {
  const embed = createEmbedder(baseDir)
  const nonce = randomBytes(16).toString('base64')
  const css = (await embed.css(render.css)).replace(/<\/style/gi, '<\\/style')
  const parts: string[] = []
  for (const [i, source] of render.html.entries()) {
    const body = await embed.html(source)
    if (kind === 'document') parts.push(`<main class="document">${body}</main>`)
    else {
      const notes = kind === 'notes' ? `<div class="notes"><small>Folie ${i + 1} von ${render.html.length}</small>${escapeHtml(render.notes[i] ?? '')}</div>` : ''
      parts.push(`<div class="slide"><div class="marpit">${body}</div>${notes}</div>`)
    }
  }
  const scripts = kind === 'document' ? '' : `<script nonce="${nonce}">${marpBrowserScript}</script>`
  const deck = kind === 'deck' ? `<script nonce="${nonce}">${DECK_SCRIPT}</script>` : ''
  const html = `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https: http:; media-src data: https: http:; font-src data: https:; style-src 'unsafe-inline' https:; frame-src https:; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>${css}</style><style>${layout(kind, render.width, render.height)}</style></head>
<body>${parts.join('\n')}${scripts}${deck}</body></html>`
  return { html, missing: [...embed.missing] }
}
