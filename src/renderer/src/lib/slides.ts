/** Pure text functions for Marp documents. All of them return edits instead of new texts, so undo stays intact. */

export interface Edit {
  from: number
  to: number
  insert: string
}
export interface Frontmatter {
  /** Start of the first line inside the block. */
  from: number
  /** Start of the closing `---` line. */
  to: number
  /** First position after the block. */
  end: number
}

export const findFrontmatter = (text: string): Frontmatter | null => {
  const match = /^---[ \t]*\n([\s\S]*?)(?<=\n)---[ \t]*(?:\n|$)/.exec(text)
  if (!match) return null
  const from = text.indexOf('\n') + 1
  return { from, to: from + match[1].length, end: match[0].length }
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Finds `key: value` including indented continuation lines. */
const findKey = (block: string, key: string) => {
  const match = new RegExp(`(^|\\n)([ \\t]*)${escapeRegex(key)}[ \\t]*:([^\\n]*)((?:\\n(?:[ \\t]+|-[ \\t])[^\\n]*)*)`).exec(block)
  if (!match) return null
  const from = match.index + match[1].length
  return { from, to: match.index + match[0].length, value: match[3].trim(), rest: match[4], indent: match[2] }
}

const parseValue = (value: string, rest: string): string => {
  if (/^[|>][-+\d]*$/.test(value)) return rest.split('\n').slice(1).map((line) => line.trim()).join('\n')
  if (!value && rest) return rest.split('\n').slice(1).map((line) => line.replace(/^\s*-\s*/, '').trim()).join(' ')
  if (/^"/.test(value)) {
    try {
      return JSON.parse(value) as string
    } catch {
      return value.replace(/^"|"$/g, '')
    }
  }
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'")
  const list = /^\[(.*)\]$/.exec(value)
  if (list) return list[1].split(',').map((part) => part.trim().replace(/^["']|["']$/g, '')).join(' ')
  return value.replace(/\s+#\s.*$/, '')
}

export type DirectiveValue = string | boolean

export const formatValue = (value: DirectiveValue): string => {
  if (typeof value === 'boolean') return String(value)
  const plain = /^[\p{L}_][\p{L}\p{N}_ .,/()-]*$/u.test(value) || value === '16:9' || value === '4:3'
  const keyword = /^(true|false|null|yes|no|on|off|~)$/i.test(value)
  return plain && !keyword && value === value.trim() ? value : JSON.stringify(value)
}

export const getDirective = (text: string, key: string): string | null => {
  const matter = findFrontmatter(text)
  if (!matter) return null
  const found = findKey(text.slice(matter.from, matter.to), key)
  return found ? parseValue(found.value, found.rest) : null
}

export const isMarp = (text: string): boolean => getDirective(text, 'marp') === 'true'

/** Sets a global directive; null removes it. */
export const setDirective = (text: string, key: string, value: DirectiveValue | null): Edit | null => {
  const matter = findFrontmatter(text)
  if (!matter) return value === null ? null : { from: 0, to: 0, insert: `---\n${key}: ${formatValue(value)}\n---\n\n` }
  const found = findKey(text.slice(matter.from, matter.to), key)
  if (found) {
    const from = matter.from + found.from
    const to = matter.from + found.to
    return value === null ? { from, to: to + 1, insert: '' } : { from, to, insert: `${key}: ${formatValue(value)}` }
  }
  return value === null ? null : { from: matter.to, to: matter.to, insert: `${key}: ${formatValue(value)}\n` }
}

/** Blanks out code, so that directives and image links shown as examples are left alone. Keeps all offsets. */
export const maskCode = (text: string): string =>
  text
    .replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[`~]*[ \t]*$|$(?![\s\S]))/gm, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(`+)(?!`)[^\n]*?[^`\n]\1(?!`)/g, (m) => ' '.repeat(m.length))

const RULER = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/

export interface SlideRange {
  /** Start of the slide including its `---` line. */
  from: number
  /** Start of the content. */
  body: number
  to: number
  /** The slide begins with a ruler; otherwise it is the first one or was started by a heading. */
  ruler: boolean
}

export const slideRanges = (text: string, startLines: number[]): SlideRange[] => {
  const offsets = [0]
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) offsets.push(i + 1)
  const start = findFrontmatter(text)?.end ?? 0
  const at = (line: number) => (line < offsets.length ? offsets[line] : text.length)
  return startLines.map((line, i) => {
    const from = i === 0 ? start : at(line)
    const to = i + 1 < startLines.length ? at(startLines[i + 1]) : text.length
    const first = text.slice(from, text.indexOf('\n', from) < 0 ? text.length : text.indexOf('\n', from))
    const ruler = i > 0 && RULER.test(first)
    return { from, body: ruler ? Math.min(from + first.length + 1, to) : from, to, ruler }
  })
}

export const slideAtLine = (startLines: number[], line: number): number => {
  let index = 0
  while (index + 1 < startLines.length && startLines[index + 1] <= line) index++
  return index
}

const startsWithDivider = (text: string, content: string): boolean => {
  const level = /^(#{1,6})\s/.exec(content)?.[1].length
  const setting = getDirective(text, 'headingDivider')
  if (!level || !setting) return false
  const levels = setting.split(/\s+/).map(Number)
  return levels.length === 1 ? level <= levels[0] : levels.includes(level)
}

export const moveSlide = (text: string, startLines: number[], from: number, to: number): Edit | null => {
  const ranges = slideRanges(text, startLines)
  if (from === to || !ranges[from] || !ranges[to]) return null
  const slides = ranges.map((range, i) => {
    const content = text.slice(range.body, range.to).replace(/^(?:[ \t]*\n)+|\s+$/g, '')
    // A heading that starts a slide by itself must not get a ruler as well, or an empty slide appears.
    return { text: content, ruler: range.ruler || (i === 0 && !startsWithDivider(text, content)) }
  })
  slides.splice(to, 0, ...slides.splice(from, 1))
  const lead = /^(?:[ \t]*\n)*/.exec(text.slice(ranges[0].from))![0]
  const insert = lead + slides.map((slide, i) => (i === 0 ? '' : slide.ruler ? '\n\n---\n\n' : '\n\n') + slide.text).join('') + '\n'
  return { from: ranges[0].from, to: text.length, insert }
}

const COMMENT = /<!--([\s\S]*?)-->/g

/** Reads a directive that applies to a single slide, for example `_class`. */
export const getSlideDirective = (text: string, range: SlideRange, key: string): string | null => {
  let result: string | null = null
  for (const match of maskCode(text).slice(range.body, range.to).matchAll(COMMENT)) {
    const from = range.body + match.index + 4
    const found = findKey(text.slice(from, from + match[1].length), `_${key}`)
    if (found) result = parseValue(found.value, found.rest)
  }
  return result
}

export const setSlideDirective = (text: string, range: SlideRange, key: string, value: DirectiveValue | null): Edit | null => {
  const matches = [...maskCode(text).slice(range.body, range.to).matchAll(COMMENT)].reverse()
  for (const match of matches) {
    const start = range.body + match.index
    const inner = text.slice(start + 4, start + 4 + match[1].length)
    const found = findKey(inner, `_${key}`)
    if (!found) continue
    if (value !== null) {
      const tail = found.to === inner.length ? ' ' : ''
      return { from: start + 4 + found.from + found.indent.length, to: start + 4 + found.to, insert: `_${key}: ${formatValue(value)}${tail}` }
    }
    const left = inner.slice(0, found.from) + inner.slice(found.to).replace(/^\n/, '')
    const end = start + match[0].length
    if (left.trim()) return { from: start + 4, to: end - 3, insert: left }
    return { from: start, to: text[end] === '\n' ? end + 1 : end, insert: '' }
  }
  if (value === null) return null
  const lead = /^(?:[ \t]*\n)*/.exec(text.slice(range.body, range.to))![0]
  const at = range.body + lead.length
  const gap = at === range.body && range.body > 0 ? (text[at - 1] === '\n' ? '\n' : '\n\n') : ''
  return { from: at, to: at, insert: `${gap}<!-- _${key}: ${formatValue(value)} -->\n` }
}

/** Every image a document refers to, in order of appearance. */
export const imageReferences = (text: string): string[] => {
  const source = maskCode(text)
  const refs = new Set<string>()
  const patterns = [
    /!\[[^\]]*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))/g,
    /<(?:img|video|audio|source)\b[^>]*?\s(?:src|poster)=(?:"([^"]+)"|'([^']+)')/gi,
    /url\(\s*(?:\\?["']([^"'\\\n]+)\\?["']|([^"')\s\\]+))\s*\)/g
  ]
  for (const pattern of patterns) for (const m of source.matchAll(pattern)) refs.add(m[1] ?? m[2])
  return [...refs].filter((ref) => !/^(data:|#)/i.test(ref))
}

export const STARTER = `---
marp: true
theme: default
paginate: true
---

<!-- _class: lead -->

# Titel der Präsentation

Dein Name

---

## Zweite Folie

- Ein Punkt
- Noch ein Punkt

<!-- Sprechernotizen stehen in Kommentaren wie diesem. -->

---

## Dritte Folie

Eine Zeile mit \`---\` beginnt eine neue Folie.
`

const COLUMNS = `<style scoped>
.columns { display: grid; grid-template-columns: 1fr 1fr; gap: 2rem; }
</style>

<div class="columns">
<div>

\${Linke Spalte}

</div>
<div>

\${Rechte Spalte}

</div>
</div>
`

/** `\${...}` marks a placeholder; the first one is selected after inserting. */
export const SNIPPETS = {
  slide: '---\n\n## ${Neue Folie}\n',
  title: '---\n\n<!-- _class: lead -->\n\n# ${Titel}\n\nUntertitel\n',
  columns: COLUMNS,
  note: '<!-- ${Notiz} -->\n',
  table: '| ${Spalte 1} | Spalte 2 |\n| --- | --- |\n| Wert | Wert |\n',
  code: '```python\n${print("Hallo")}\n```\n',
  math: '$$\n${E = mc^2}\n$$\n'
} as const
export type SnippetName = keyof typeof SNIPPETS

/** Turns a snippet into text plus selection, separated by blank lines from its surroundings. */
export const prepareSnippet = (snippet: string, before: string, after: string) => {
  const lead = !before.trim() ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const trail = !after.trim() || after.startsWith('\n') ? '' : '\n'
  const match = /\$\{([^}]*)\}/.exec(snippet)
  const text = lead + snippet.replace(/\$\{([^}]*)\}/g, '$1') + trail
  const from = lead.length + (match ? match.index : snippet.length)
  return { text, from, to: from + (match ? match[1].length : 0) }
}
