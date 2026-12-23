import { Marp } from '@marp-team/marp-core'
import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/common'
import katex from 'katex'
import type { RenderResult } from '../../../shared/types'
import { FONT_ORIGIN } from '../../../shared/paths'
import { insertDiagrams, placeholder } from './diagram'
import { findFrontmatter, isMarp } from './slides'
import documentCss from './document.css?raw'

const face = (family: string, file: string, weight: number, style = 'normal') =>
  [['-ext', 'U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0'], ['', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215']]
    .map(([subset, range]) => `@font-face{font-family:'${family}';font-weight:${weight};font-style:${style};src:url("${FONT_ORIGIN}/${file}-latin${subset}-${weight}-${style}.woff2") format("woff2");unicode-range:${range}}`)
    .join('')
const GAIA_FONTS = [400, 700, 900].flatMap((w) => [face('Lato', 'lato', w), face('Lato', 'lato', w, 'italic')]).join('') +
  [400, 700].map((w) => face('Roboto Mono', 'roboto-mono', w)).join('')

/** The gaia theme loads its fonts from the web. The app ships them instead, so slides also work offline. */
const useBundledFonts = (css: string): string => {
  let used = false
  const rest = css.replace(/@import\s+(?:url\()?["']?https:\/\/fonts\.(?:bunny\.net|googleapis\.com)\/[^;]*Lato[^;]*;/g, () => ((used = true), ''))
  return used ? GAIA_FONTS + rest : css
}

interface Token {
  type: string
  map: [number, number] | null
}

let marp: Marp
let themeKey: string | null = null
let themeError: string | undefined
let lines: number[] = []
let diagrams: number[] = []

type Markdown = InstanceType<typeof MarkdownIt>
type Fence = NonNullable<Markdown['renderer']['rules']['fence']>
/** Draws ```mermaid blocks as diagrams and notes where they stand. */
const useMermaid = (markdown: { renderer: { rules: { fence?: Fence } } }) => {
  const original = markdown.renderer.rules.fence!
  markdown.renderer.rules.fence = (tokens, i, ...rest) => {
    if (!/^mermaid(\s|$)/i.test(tokens[i].info.trim())) return original(tokens, i, ...rest)
    diagrams.push(tokens[i].map?.[0] ?? 0)
    return placeholder(tokens[i].content.trimEnd())
  }
}

const setup = (themes: string[]): void => {
  const key = JSON.stringify(themes)
  if (key === themeKey) return
  themeKey = key
  themeError = undefined
  marp = new Marp({
    script: false,
    // Emoji come from the system font. Marp would otherwise fetch pictures from a CDN.
    emoji: { shortcode: true, unicode: false },
    math: { lib: 'mathjax', katexFontPath: `${FONT_ORIGIN}/` }
  })
  useMermaid(marp.markdown as unknown as Markdown)
  marp.markdown.core.ruler.push('collect_slide_lines', (state: { tokens: Token[] }) => {
    let next = 0
    lines = []
    for (let i = 0; i < state.tokens.length; i++) {
      if (state.tokens[i].type !== 'marpit_slide_open') continue
      const line = state.tokens[i].map?.[0] ?? next
      lines.push(line)
      next = line + 1
    }
  })
  for (const css of themes) {
    try {
      marp.themeSet.add(css)
    } catch (error) {
      themeError = `Ein Theme ist fehlerhaft: ${(error as Error).message}`
    }
  }
}

const md = new MarkdownIt({
  html: true,
  linkify: true,
  highlight: (code, lang) => (hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : '')
})
useMermaid(md)
md.inline.ruler.after('escape', 'math', (state, silent) => {
  const match = /^(?:(\$\$)((?:\\.|[^$\\])+)\$\$|(\$)(?!\s)((?:\\.|[^$\\])+?)(?<!\s)\$(?!\d))/.exec(state.src.slice(state.pos))
  if (!match) return false
  if (!silent) Object.assign(state.push('math', 'math', 0), { content: match[2] ?? match[4], block: !!match[1] })
  state.pos += match[0].length
  return true
})
md.block.ruler.before('fence', 'math_block', (state, start, end, silent) => {
  const text = (line: number) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line])
  if (text(start).trim() !== '$$') return false
  let close = start + 1
  while (close < end && text(close).trim() !== '$$') close++
  if (close >= end) return false
  if (silent) return true
  Object.assign(state.push('math', 'math', 0), { content: state.getLines(start + 1, close, 0, false), block: true, map: [start, close + 1] })
  state.line = close + 1
  return true
}, { alt: ['paragraph'] })
md.renderer.rules.math = (tokens, i) =>
  katex.renderToString(tokens[i].content, { displayMode: tokens[i].block, output: 'mathml', throwOnError: false })
md.core.ruler.after('inline', 'tasks', (state) => {
  state.tokens.forEach((token, i) => {
    const text = token.children?.[0]
    const match = token.type === 'inline' && state.tokens[i - 2]?.type === 'list_item_open' && text && /^\[([ xX])\] /.exec(text.content)
    if (!match || !text) return
    text.content = text.content.slice(4)
    const box = new state.Token('html_inline', '', 0)
    box.content = `<input type="checkbox" disabled${match[1] === ' ' ? '' : ' checked'}>`
    token.children!.unshift(box)
    state.tokens[i - 2].attrJoin('class', 'task')
  })
})
// Source lines on top-level blocks let the preview follow the editor.
md.core.ruler.push('source_lines', (state) => {
  for (const token of state.tokens) if (token.map && token.level === 0 && token.nesting >= 0) token.attrSet('data-line', String(token.map[0]))
})

/** Converts a text at once. Diagrams are still placeholders. */
export const convert = (text: string, themes: string[]): RenderResult => {
  diagrams = []
  if (!isMarp(text)) {
    const matter = findFrontmatter(text)
    // Blank lines in place of the front matter keep line numbers right.
    const body = matter ? '\n'.repeat(text.slice(0, matter.end).split('\n').length - 1) + text.slice(matter.end) : text
    return { mode: 'document', html: [md.render(body)], css: documentCss, notes: [], lines: [0], diagramLines: diagrams, themes: [], width: 794, height: 1123 }
  }
  setup(themes)
  const result = marp.render(text, { htmlAsArray: true })
  const size = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(result.html[0] ?? '')
  return {
    mode: 'slides',
    html: result.html,
    css: useBundledFonts(result.css),
    notes: result.comments.map((comments) => comments.join('\n\n')),
    lines: [...lines],
    diagramLines: diagrams,
    themes: [...marp.themeSet.themes()].map((theme) => theme.name),
    width: Number(size?.[1] ?? 1280),
    height: Number(size?.[2] ?? 720),
    error: themeError
  }
}

export const render = async (text: string, themes: string[]): Promise<RenderResult> => {
  const result = convert(text, themes)
  const height = result.mode === 'slides' ? result.height : null
  return { ...result, html: await Promise.all(result.html.map((part) => insertDiagrams(part, height))) }
}
