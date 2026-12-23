import mermaid, { MermaidError } from 'mermaid'

/** Mermaid needs no page to draw, so it runs in the render worker like everything else. */
export interface Drawing {
  svg: string
  width: number
  height: number
}
export type DrawResult = Drawing | { error: string }

const cache = new Map<string, Promise<DrawResult>>()

const draw = async (code: string, dark: boolean): Promise<DrawResult> => {
  if (!code.trim()) return { error: 'Das Diagramm ist noch leer.' }
  try {
    return await mermaid.render('diagram', code, { config: { theme: dark ? 'dark' : 'default' } })
  } catch (error) {
    const text = error instanceof MermaidError ? error.shortMessage : error instanceof Error ? error.message.split('\n')[0] : String(error)
    return { error: error instanceof MermaidError && error.line ? `Zeile ${error.line}: ${text}` : text }
  }
}

export const drawDiagram = (code: string, dark: boolean): Promise<DrawResult> => {
  const key = `${dark}\n${code}`
  const known = cache.get(key)
  if (known) return known
  if (cache.size > 150) cache.clear()
  const job = draw(code, dark)
  cache.set(key, job)
  return job
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const unescape = (text: string) => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#10;/g, '\n').replace(/&amp;/g, '&')

/** Stands in the output of Markdown until the picture is ready. */
export const placeholder = (code: string): string => `<figure data-mermaid="${escape(code).replace(/\n/g, '&#10;')}"></figure>\n`

const base64 = (text: string) => {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** Puts pictures in place of the diagrams. As images they cannot mix with the styles of a theme. */
export const insertDiagrams = async (html: string, slideHeight: number | null): Promise<string> => {
  const pattern = /<figure data-mermaid="([^"]*)"><\/figure>/g
  const found = [...html.matchAll(pattern)]
  if (!found.length) return html
  // Slides with inverted colours are dark.
  const dark = slideHeight !== null && /<section[^>]*\sclass="[^"]*\binvert\b/.test(html)
  const pictures = await Promise.all(found.map(async (match) => {
    const result = await drawDiagram(unescape(match[1]), dark)
    if ('error' in result) {
      return `<figure class="diagram" style="margin:.5em 0;padding:.6em .9em;border:2px dashed #d64550;border-radius:.5em;color:#b3261e;background:#fff3f2;font:.7em/1.4 system-ui,sans-serif;text-align:left">Diagramm fehlerhaft. ${escape(result.error)}</figure>`
    }
    const scale = slideHeight ? (slideHeight / 720) * 1.6 : 1
    const [width, height] = [Math.round(result.width * scale), Math.round(result.height * scale)]
    const svg = result.svg.replace(/^<svg([^>]*?)\swidth="[^"]*"/, `<svg$1 width="${width}" height="${height}"`).replace(/max-width:[^;"]*;?/, '')
    const limit = slideHeight ? `;max-height:${Math.round(slideHeight * 0.64)}px` : ''
    return `<figure class="diagram" style="margin:.5em 0;text-align:center"><img alt="Diagramm" width="${width}" height="${height}" style="display:inline-block;width:auto;height:auto;max-width:100%${limit}" src="data:image/svg+xml;base64,${base64(svg)}"></figure>`
  }))
  let i = 0
  return html.replace(pattern, () => pictures[i++])
}
