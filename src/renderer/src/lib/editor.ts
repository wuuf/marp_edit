import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { yaml, yamlFrontmatter } from '@codemirror/lang-yaml'
import { bracketMatching, HighlightStyle, indentOnInput, LanguageDescription, LanguageSupport, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { stexMath } from '@codemirror/legacy-modes/mode/stex'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import { drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { parseMixed } from '@lezer/common'
import { styleTags, tags as t } from '@lezer/highlight'
import type { MarkdownConfig } from '@lezer/markdown'
import { compactHtml } from './html'

/** Enough to tell words, texts and arrows apart. */
export const mermaidLanguage = StreamLanguage.define<{ start: boolean }>({
  startState: () => ({ start: true }),
  token(stream, state) {
    if (stream.sol()) state.start = true
    if (stream.eatSpace()) return null
    if (stream.match(/^%%.*/)) return 'comment'
    if (stream.match(/^"[^"]*"?/) || stream.match(/^\|[^|]*\|/)) return 'string'
    if (stream.match(/^[<xo]?(?:--+|==+|-\.+-)[->xo=]*|^[-.]{1,3}>{1,2}|^<\|--|^:::?/)) return 'keyword'
    const word = stream.match(/^[\p{L}\p{N}_-]+/u) as RegExpMatchArray | null
    if (!word) return stream.next(), null
    const first = state.start
    state.start = false
    if (/^(end|direction)$/.test(word[0]) || (first && /^(flowchart|graph|subgraph|sequenceDiagram|participant|actor|note|loop|alt|else|opt|classDiagram|class|classDef|stateDiagram(-v2)?|state|erDiagram|gantt|title|section|dateFormat|axisFormat|pie|mindmap|timeline|journey|gitGraph|style|linkStyle|click)$/i.test(word[0]))) return 'propertyName'
    return /^\d+$/.test(word[0]) ? 'number' : null
  }
})

const stex = StreamLanguage.define(stexMath)

const math: MarkdownConfig = {
  defineNodes: ['InlineMath', 'BlockMath', 'MathMark', 'MathText'],
  props: [styleTags({ MathMark: t.processingInstruction, 'InlineMath BlockMath': t.special(t.string) })],
  parseInline: [{
    name: 'InlineMath',
    before: 'Escape',
    parse(cx, next, pos) {
      if (next !== 36) return -1
      const match = /^(?:(\$\$)((?:\\.|[^$\\])+)\$\$|(\$)(?!\s)((?:\\.|[^$\\])+?)(?<!\s)\$(?!\d))/.exec(cx.slice(pos, cx.end))
      if (!match) return -1
      const size = (match[1] ?? match[3]).length
      const end = pos + match[0].length
      return cx.addElement(cx.elt('InlineMath', pos, end, [
        cx.elt('MathMark', pos, pos + size), cx.elt('MathText', pos + size, end - size), cx.elt('MathMark', end - size, end)
      ]))
    }
  }],
  parseBlock: [{
    name: 'BlockMath',
    before: 'FencedCode',
    parse(cx, line) {
      if (line.text.slice(line.pos).trim() !== '$$') return false
      const start = cx.lineStart + line.pos
      const from = cx.lineStart + line.text.length
      const parts = [cx.elt('MathMark', start, start + 2)]
      let closed = false
      while (cx.nextLine()) {
        if (line.text.trim() === '$$') {
          const mark = cx.lineStart + line.text.indexOf('$$')
          if (cx.lineStart - 1 > from + 1) parts.push(cx.elt('MathText', from + 1, cx.lineStart - 1))
          parts.push(cx.elt('MathMark', mark, mark + 2))
          cx.nextLine()
          closed = true
          break
        }
      }
      cx.addElement(cx.elt('BlockMath', start, closed ? parts.at(-1)!.to : cx.prevLineEnd(), parts))
      return true
    }
  }],
  wrap: parseMixed((node) => (node.name === 'MathText' ? { parser: stex.parser } : null))
}

const language = (name: string, alias: string[], support: () => LanguageSupport) =>
  LanguageDescription.of({ name, alias, support: support() })

const languages = [
  language('python', ['py'], python),
  language('javascript', ['js', 'jsx'], () => javascript({ jsx: true })),
  language('typescript', ['ts', 'tsx'], () => javascript({ jsx: true, typescript: true })),
  language('json', [], javascript),
  language('html', ['xml', 'svg'], html),
  language('css', ['scss'], css),
  language('sql', ['mysql', 'postgresql', 'sqlite'], sql),
  language('yaml', ['yml'], yaml),
  language('mermaid', [], () => new LanguageSupport(mermaidLanguage)),
  language('bash', ['sh', 'shell', 'zsh', 'console'], () => new LanguageSupport(StreamLanguage.define(shell)))
]

export const highlight = HighlightStyle.define([
  { tag: t.heading1, color: 'var(--syn-heading)', fontWeight: '700', fontSize: '1.35em' },
  { tag: t.heading2, color: 'var(--syn-heading)', fontWeight: '700', fontSize: '1.18em' },
  { tag: t.heading, color: 'var(--syn-heading)', fontWeight: '700' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--syn-link)' },
  { tag: [t.processingInstruction, t.contentSeparator, t.meta], color: 'var(--syn-mark)' },
  { tag: [t.monospace, t.string, t.special(t.string)], color: 'var(--syn-string)' },
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.tagName], color: 'var(--syn-keyword)' },
  { tag: [t.propertyName, t.attributeName, t.definition(t.propertyName)], color: 'var(--syn-name)' },
  { tag: [t.number, t.bool, t.null, t.atom, t.attributeValue], color: 'var(--syn-value)' },
  { tag: [t.comment, t.quote], color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.className, t.standard(t.variableName)], color: 'var(--syn-heading)' }
])

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--text)', backgroundColor: 'var(--surface)', fontSize: 'var(--editor-size)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.65' },
  '.cm-content': { padding: '8px 0 40vh', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0 20px 0 8px' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-gutters': { backgroundColor: 'var(--surface)', color: 'var(--faint)', border: '0', paddingLeft: '8px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--line-active)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { background: 'var(--selection)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--selection-soft)' },
  '.cm-panels': { backgroundColor: 'var(--chrome)', color: 'var(--text)', borderColor: 'var(--border)' },
  '.cm-panel.cm-search': { padding: '8px 10px', fontFamily: 'var(--ui)' },
  '.cm-textfield': { backgroundColor: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '8px', color: 'inherit' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '8px', color: 'inherit' },
  '.cm-tooltip': { backgroundColor: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '12px', overflow: 'hidden', boxShadow: 'var(--shadow-high)' }
})

const phrases = EditorState.phrases.of({
  Find: 'Suchen', Replace: 'Ersetzen', next: 'Weiter', previous: 'Zurück', all: 'Alle', 'match case': 'Groß/klein', regexp: 'Regex',
  'by word': 'Ganze Wörter', replace: 'Ersetzen', 'replace all': 'Alle ersetzen', close: 'Schließen', 'current match': 'aktueller Treffer',
  'on line': 'in Zeile', 'replaced $ matches': '$ Treffer ersetzt', 'replaced match on line $': 'Treffer in Zeile $ ersetzt'
})

const htmlView = new Compartment()
/** Switches between short labels and the full code of HTML tags. */
export const showCompactHtml = (on: boolean) => ({ effects: htmlView.reconfigure(on ? compactHtml : []) })

export const createExtensions = (listeners: Extension, compact: boolean): Extension => [
  lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), history(), drawSelection(), dropCursor(),
  indentOnInput(), bracketMatching(), closeBrackets(), autocompletion(), search({ top: true }), highlightSelectionMatches(),
  EditorState.allowMultipleSelections.of(true), EditorView.lineWrapping,
  EditorView.contentAttributes.of({ 'aria-label': 'Markdown-Editor' }),
  yamlFrontmatter({ content: markdown({ base: markdownLanguage, codeLanguages: languages, extensions: [math], addKeymap: false }) }),
  syntaxHighlighting(highlight), theme, phrases, htmlView.of(compact ? compactHtml : []),
  keymap.of([...closeBracketsKeymap, ...markdownKeymap, ...searchKeymap, ...historyKeymap, ...completionKeymap, indentWithTab, ...defaultKeymap.filter((k) => k.key !== 'Mod-Enter')]),
  listeners
]
