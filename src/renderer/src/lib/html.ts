import type { Extension, Range, Text } from '@codemirror/state'
import { StateField, type EditorState } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import { findFrontmatter, maskCode } from './slides'

export interface HtmlPiece {
  from: number
  to: number
  /** Short name shown instead of the code; without one the code stays, only toned down. */
  label?: string
  detail?: string
  closing?: boolean
}
export interface HtmlScan {
  pieces: HtmlPiece[]
  /** Areas between an opening and a closing tag that stand on different lines. */
  areas: { from: number; to: number }[]
}

const TOKEN = new RegExp([
  '<!--[\\s\\S]*?-->',
  '<style\\b[^>]*>([\\s\\S]*?)</style\\s*>',
  '<script\\b[^>]*>[\\s\\S]*?</script\\s*>',
  // Slides are separate documents, so nothing stays open across a ruler.
  '^ {0,3}(-{3,}|\\*{3,}|_{3,})[ \\t]*$',
  '<(/?)([a-z][a-z0-9-]*)((?:\\s+[^\\s"\'<>/=]+(?:\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s"\'<>]+))?)*)\\s*(/?)>'
].join('|'), 'gim')
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i

const shorten = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > 36 ? `${flat.slice(0, 35).trimEnd()}…` : flat
}

const describe = (name: string, attributes: string): { label: string; detail: string } => {
  let label = ''
  const rest: string[] = []
  for (const [whole, key, double, single, bare] of attributes.matchAll(/([^\s"'=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g)) {
    const value = (double ?? single ?? bare ?? '').trim()
    if (key.toLowerCase() === 'class' && value) label = value
    else if (key.toLowerCase() === 'id' && value) label ||= `#${value}`
    else rest.push(key.toLowerCase() === 'style' ? value : whole)
  }
  return { label: shorten(label || name.toLowerCase()), detail: shorten(rest.join(' ')) }
}

/** Finds the HTML in a Markdown text, leaving out code and front matter. */
export const scanHtml = (text: string): HtmlScan => {
  const pieces: HtmlPiece[] = []
  const areas: HtmlScan['areas'] = []
  const start = findFrontmatter(text)?.end ?? 0
  const masked = ' '.repeat(start) + maskCode(text.slice(start))
  let open: { name: string; attributes: string; piece: HtmlPiece }[] = []

  /** True if the line holds nothing but tags. */
  const alone = ({ from, to }: HtmlPiece) => {
    const end = text.indexOf('\n', to)
    const line = text.slice(text.lastIndexOf('\n', from - 1) + 1, end < 0 ? text.length : end)
    return !line.replace(/<[^>]*>/g, '').trim()
  }

  for (const match of masked.matchAll(TOKEN)) {
    const [whole, css, ruler, slash, name, , selfClosing] = match
    const piece: HtmlPiece = { from: match.index, to: match.index + whole.length }
    if (ruler) open = []
    else if (css !== undefined) {
      const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{/g)].map((m) => m[1].trim())
      pieces.push({ ...piece, label: 'CSS', detail: shorten(selectors.join(', ')) })
    } else if (name) {
      pieces.push(piece)
      if (selfClosing || VOID.test(name)) continue
      if (!slash) {
        // From the text itself, because backticks in attributes are masked.
        open.push({ name: name.toLowerCase(), attributes: text.slice(piece.from + 1 + name.length, piece.to - 1), piece })
        continue
      }
      const index = open.findLastIndex((tag) => tag.name === name.toLowerCase())
      if (index < 0) continue
      const [opener] = open.splice(index)
      // Short tags within a sentence, such as <sub>, are easier to read as they are.
      if (opener.attributes.trim() || alone(opener.piece) || alone(piece)) {
        Object.assign(opener.piece, describe(name, opener.attributes))
        Object.assign(piece, { label: opener.piece.label, closing: true })
      }
      if (text.slice(opener.piece.to, piece.from).includes('\n')) areas.push({ from: opener.piece.from, to: piece.from })
    }
  }
  return { pieces, areas }
}

class TagWidget extends WidgetType {
  constructor(readonly piece: HtmlPiece, readonly code: string) {
    super()
  }
  eq(other: TagWidget): boolean {
    return other.code === this.code && other.piece.label === this.piece.label && other.piece.closing === this.piece.closing
  }
  toDOM(): HTMLElement {
    const { label, detail, closing } = this.piece
    const chip = document.createElement('span')
    chip.className = closing ? 'cm-tag-chip cm-tag-end' : 'cm-tag-chip'
    chip.title = this.code
    chip.textContent = closing ? `/${label}` : label!
    if (detail) chip.appendChild(Object.assign(document.createElement('small'), { textContent: detail }))
    return chip
  }
  // A click puts the cursor there, which shows the code.
  ignoreEvent(): boolean {
    return false
  }
}

const quiet = Decoration.mark({ class: 'cm-tag-quiet' })

const nesting = (doc: Text, areas: HtmlScan['areas']): Range<Decoration>[] => {
  const steps = new Map<number, number>()
  const step = (line: number, by: number) => steps.set(line, (steps.get(line) ?? 0) + by)
  for (const { from, to } of areas) {
    step(doc.lineAt(from).number + 1, 1)
    step(doc.lineAt(to).number, -1)
  }
  const ranges: Range<Decoration>[] = []
  const lines = [...steps.keys()].sort((a, b) => a - b)
  let depth = 0
  lines.forEach((first, i) => {
    depth += steps.get(first)!
    if (!depth) return
    const decoration = Decoration.line({ class: 'cm-nested', attributes: { style: `--depth: ${Math.min(depth, 8)}` } })
    for (let line = first; line < lines[i + 1]; line++) ranges.push(decoration.range(doc.line(line).from))
  })
  return ranges
}

const decorate = (state: EditorState, scan: HtmlScan, nested: Range<Decoration>[]): DecorationSet => {
  const { doc } = state
  const active = state.selection.ranges.map((range) => doc.lineAt(range.head))
  const ranges = [...nested]
  for (const piece of scan.pieces) {
    // The line with the cursor shows the full code, so that it can be edited.
    if (active.some((line) => piece.from <= line.to && piece.to >= line.from)) continue
    ranges.push(piece.label
      ? Decoration.replace({ widget: new TagWidget(piece, doc.sliceString(piece.from, piece.to)) }).range(piece.from, piece.to)
      : quiet.range(piece.from, piece.to))
  }
  return Decoration.set(ranges, true)
}

interface Value { scan: HtmlScan; nested: Range<Decoration>[]; decorations: DecorationSet }

const analyse = (state: EditorState): Value => {
  const scan = scanHtml(state.doc.toString())
  const nested = nesting(state.doc, scan.areas)
  return { scan, nested, decorations: decorate(state, scan, nested) }
}

const field = StateField.define<Value>({
  create: analyse,
  update(value, transaction) {
    if (transaction.docChanged) return analyse(transaction.state)
    if (!transaction.selection || !value.scan.pieces.length) return value
    return { ...value, decorations: decorate(transaction.state, value.scan, value.nested) }
  },
  provide: (self) => EditorView.decorations.from(self, (value) => value.decorations)
})

const theme = EditorView.theme({
  '.cm-tag-chip': {
    display: 'inline-block', padding: '0 7px', borderRadius: '5px', lineHeight: '1.45', fontFamily: 'var(--ui)', fontSize: '.82em',
    color: 'var(--accent)', backgroundColor: 'color-mix(in srgb, var(--accent) 11%, transparent)', cursor: 'text'
  },
  '.cm-tag-chip small': { marginLeft: '7px', fontSize: '.95em', color: 'var(--muted)' },
  '.cm-tag-end': { padding: '0 2px', color: 'var(--muted)', backgroundColor: 'transparent' },
  '.cm-tag-quiet, .cm-tag-quiet *': { color: 'var(--muted)' },
  '.cm-line.cm-nested': {
    paddingLeft: 'calc(8px + var(--depth) * 16px)',
    backgroundImage: 'repeating-linear-gradient(to right, transparent 0 5px, var(--border) 5px 6px, transparent 6px 16px)',
    backgroundPosition: '8px 0', backgroundSize: 'calc(var(--depth) * 16px) 100%', backgroundRepeat: 'no-repeat'
  }
})

/** Shows HTML tags as short labels and marks nested areas with guides. The text itself stays as it is. */
export const compactHtml: Extension = [field, theme]
