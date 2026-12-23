import mermaid from 'mermaid'
import { expect, it } from 'vitest'
import * as f from '../../src/renderer/src/lib/flowchart'
import { findMermaidBlocks, replaceBlock, replaceText, TEMPLATES } from '../../src/renderer/src/lib/mermaid'
import { render } from '../../src/renderer/src/lib/render'

/** What Mermaid itself sees in a diagram: nodes, lines and groups with their texts, whatever the order. */
const seen = async (code: string) => {
  const { svg } = await mermaid.render('x', code)
  const parts = [...svg.matchAll(/<g class="(node|edge|edgeLabel|cluster)\b[^"]*" data-id="([^"]*)"[^>]*>(.*?)<\/g>/gs)]
  return parts.map(([, kind, id, body]) => [kind, kind === 'cluster' ? '' : id, body.replace(/<[^>]*>/g, '').trim(), /stroke="(#\w+)"/.exec(body)?.[1] ?? '', /stroke-dasharray="[^"]*"|stroke-width="3.5"/.exec(body)?.[0] ?? ''].join(' ')).sort()
}

const CHARTS = [
  'flowchart LR\n A--ja-->B',
  'graph TD;A-->B;B-->C;',
  'flowchart LR\n A---B---->C -.-> D ==> E ~~~ A',
  'flowchart LR\n A x--x B o--o C <--> D --x E --o A',
  'flowchart LR\n A-. text .->B-...->C == "dick, sehr" ==> D',
  'flowchart LR\n A["a (b) #quot;x#quot;"]-->|"ja & nein"| B[a<br>b]',
  'flowchart LR\n A & B --> C & D --> E',
  'flowchart LR\n A[[s]] --> B((c)) --> C(((d))) --> D{{h}} --> E[/p/] --> F[\\q\\] --> G[/t\\] --> H[\\u/] --> I>f] --> J([k]) --> K[(l)] --> L{m} --> M(n)',
  'flowchart LR\n A --> a-b.c --> ü1',
  '%% Kommentar\nflowchart TB\n subgraph eins [Titel eins]\n direction LR\n A --> B\n subgraph Mein Titel\n C\n end\n end\n subgraph "Zwei"\n D\n end\n B --> D\n eins --> D',
  'flowchart TD\n A[Start]:::rot --> B\n classDef rot fill:#ff0000,stroke:#aa0000\n class B rot\n style A stroke:#00ff00\n linkStyle 0 stroke:#0000ff',
  '---\ntitle: Test\n---\nflowchart TD\n  A[Ende] --> endlich[der end Punkt]',
  ...TEMPLATES.filter((t) => f.isFlowchart(t.code)).map((t) => t.code)
]

it('writes flowcharts that Mermaid sees like the original', async () => {
  for (const code of CHARTS) {
    const written = f.writeFlowchart(f.parseFlowchart(code))
    expect(await seen(written), written).toEqual(await seen(code))
    expect(f.writeFlowchart(f.parseFlowchart(written))).toBe(written)
  }
})
it('refuses what it does not understand instead of dropping it', () => {
  for (const line of ['A@{ shape: cloud }', 'A e1@--> B', 'A --> ', 'A[offen', 'subgraph x']) expect(() => f.parseFlowchart(`flowchart LR\n ${line}`), line).toThrow(/Zeile 2|subgraph/)
  expect(f.isFlowchart('sequenceDiagram\n A->>B: x')).toBe(false)
})
it('keeps comments, classes and links', () => {
  const written = f.writeFlowchart(f.parseFlowchart('flowchart LR\n %% wichtig\n classDef x fill:#fff\n A --> B\n click A "https://a.de"'))
  for (const part of ['%% wichtig', 'classDef x fill:#fff', 'click A "https://a.de"']) expect(written).toContain(part)
})
it('edits flowcharts', async () => {
  const chart = f.parseFlowchart('flowchart LR\n A[Eins] --> B[Zwei] --> C\n linkStyle 1 stroke:#f00\n click B "https://a.de"')
  const id = f.addNode(chart, 'Neu "x" <b> #1', 'A')
  expect(id).toBe('D')
  f.connect(chart, id, 'C')
  expect(f.writeFlowchart(chart)).toContain('D["Neu #quot;x#quot; #lt;b#gt; #1"]')
  expect((await seen(f.writeFlowchart(chart))).join()).toContain('Neu')
  f.removeNode(chart, 'B')
  expect(chart.edges.map((e) => e.from + e.to)).toEqual(['AD', 'DC'])
  expect(f.writeFlowchart(chart)).not.toMatch(/linkStyle|click/)
  expect(f.setStyle('fill:#fff,stroke-width:3px', { fill: null, stroke: '#000' })).toBe('stroke-width:3px,stroke:#000')
})
it('dissolves groups into their parent', () => {
  const chart = f.parseFlowchart('flowchart LR\n subgraph a [A]\n subgraph b [B]\n X\n end\n end')
  f.removeGroup(chart, 'b')
  expect(chart.nodes[0].group).toBe('a')
})
it('finds and replaces blocks, also inside lists', () => {
  const text = 'a\n\n```js\n```mermaid\n```\n\n- x\n  ```mermaid\n  flowchart LR\n    A --> B\n  ```\n\n~~~mermaid\n~~~\n'
  const blocks = findMermaidBlocks(text)
  expect(blocks.map((b) => [b.line, b.code])).toEqual([[7, 'flowchart LR\n  A --> B'], [12, '']])
  const swap = (i: number, code: string) => {
    const { from, to, insert } = replaceBlock(blocks[i], code)
    return text.slice(0, from) + insert + text.slice(to)
  }
  expect(swap(0, 'pie\n  "a" : 1')).toContain('  ```mermaid\n  pie\n    "a" : 1\n  ```\n')
  expect(swap(1, 'pie')).toContain('~~~mermaid\npie\n~~~\n')
})
it('changes texts where they were clicked', () => {
  const code = 'sequenceDiagram\n  A->>B: OK\n  B->>A: OK\n  participant A as Kundin'
  expect(replaceText(code, 'OK', 'Gut', 1, 2)).toBe('sequenceDiagram\n  A->>B: OK\n  B->>A: Gut\n  participant A as Kundin')
  expect(replaceText(code, 'Kundin', 'Kunde', 1, 2)).toContain('as Kunde')
  expect(replaceText(code, 'fehlt', 'x', 0, 1)).toBeNull()
})
it('draws diagrams in slides and documents', async () => {
  const slides = await render('---\nmarp: true\n---\n\n# A\n\n---\n<!-- _class: invert -->\n\n```mermaid\nflowchart LR\n A --> B\n```\n\n```mermaid\nquatsch\n```', [])
  expect(slides.html).toHaveLength(2)
  expect(slides.html[1]).toMatch(/<figure class="diagram"[^>]*><img [^>]*src="data:image\/svg\+xml;base64,/)
  expect(slides.html[1]).toContain('Diagramm fehlerhaft')
  expect(slides.diagramLines).toEqual([9, 14])
  const document = await render('# x\n\n```mermaid\npie\n "a" : 1\n```\n\n```js\n1\n```', [])
  expect(document.html[0]).toContain('data:image/svg+xml')
  expect(document.html[0]).toContain('<pre')
  expect(document.diagramLines).toEqual([2])
})
it('offers templates that work', async () => {
  for (const { code } of TEMPLATES) expect((await mermaid.render('x', code)).warnings).toEqual([])
})
