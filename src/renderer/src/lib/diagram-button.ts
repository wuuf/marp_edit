import { StateField, type EditorState, type Extension } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import { findMermaidBlocks } from './mermaid'

class ButtonWidget extends WidgetType {
  constructor(readonly open: (line: number) => void) {
    super()
  }
  // The position is read on click, so all buttons are alike.
  eq(): boolean {
    return true
  }
  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement('button')
    button.className = 'cm-diagram-button'
    button.type = 'button'
    button.textContent = 'Grafisch bearbeiten'
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', () => this.open(view.state.doc.lineAt(view.posAtDOM(button)).number - 1))
    return button
  }
  ignoreEvent(): boolean {
    return true
  }
}

/** Puts a button behind every line that opens a Mermaid block. */
export const diagramButtons = (open: (line: number) => void): Extension => {
  const button = Decoration.widget({ widget: new ButtonWidget(open), side: 1 })
  const find = (state: EditorState): DecorationSet => Decoration.set(findMermaidBlocks(state.doc.toString()).map((block) => button.range(block.head)))
  return [
    StateField.define<DecorationSet>({
      create: find,
      update: (value, transaction) => (transaction.docChanged ? find(transaction.state) : value),
      provide: (field) => EditorView.decorations.from(field)
    }),
    EditorView.theme({
      '.cm-diagram-button': {
        marginLeft: '12px', padding: '1px 11px', borderRadius: '99px', font: '650 .82em/1.5 var(--ui)', verticalAlign: 'baseline',
        color: 'light-dark(#6d3fc0, #cdb4ff)', backgroundColor: 'light-dark(#eee6ff, #40335f)'
      },
      '.cm-diagram-button:hover': { backgroundColor: 'light-dark(#e0d2ff, #51417a)' }
    })
  ]
}
