/** Text functions for Mermaid blocks in a Markdown document. */

export interface MermaidBlock {
  /** Zero-based line of the opening fence. */
  line: number
  /** End of the opening line. */
  head: number
  /** The code between the fences. */
  from: number
  to: number
  /** What stands before every line, for example inside a list. */
  indent: string
  code: string
}

export const findMermaidBlocks = (text: string): MermaidBlock[] => {
  const blocks: MermaidBlock[] = []
  let open: { fence: string; indent: string; line: number; from: number; mermaid: boolean } | null = null
  let at = 0
  text.split('\n').forEach((source, line) => {
    const start = at
    at += source.length + 1
    if (!open) {
      const match = /^((?:\s|>|[-*+]\s|\d+[.)]\s)*)(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/.exec(source)
      if (match) open = { fence: match[2], indent: match[1].replace(/[^\s>]/g, ' '), line, from: at, mermaid: match[3].toLowerCase() === 'mermaid' }
      return
    }
    const close = source.replace(/^[\s>]*/, '').trimEnd()
    if (!new RegExp(`^\\${open.fence[0]}{${open.fence.length},}$`).test(close)) return
    if (open.mermaid) {
      const { indent, from } = open
      const to = Math.max(from, start - 1)
      const lines = text.slice(from, to).split('\n').map((entry) => (entry.startsWith(indent) ? entry.slice(indent.length) : entry.trimStart()))
      blocks.push({ line: open.line, head: from - 1, from, to, indent, code: lines.join('\n') })
    }
    open = null
  })
  return blocks
}

export const replaceBlock = (block: MermaidBlock, code: string) => {
  const insert = code.split('\n').map((line) => (line ? block.indent + line : line)).join('\n')
  // An empty block has no line of its own yet.
  return { from: block.from, to: block.to, insert: block.from === block.to && !block.code ? `${insert}\n` : insert }
}

export const TEMPLATES: { name: string; hue: number; code: string }[] = [
  { name: 'Flussdiagramm', hue: 165, code: 'flowchart TD\n  A([Start]) --> B{Alles klar?}\n  B -->|Ja| C[Loslegen]\n  B -->|Nein| D[Nachfragen]\n  D --> B\n  C --> E([Fertig])' },
  { name: 'Ablauf quer', hue: 250, code: 'flowchart LR\n  A[Idee] --> B[Entwurf] --> C[Umsetzung] --> D[Ergebnis]' },
  { name: 'Sequenz', hue: 295, code: 'sequenceDiagram\n  participant K as Kundin\n  participant S as Shop\n  K->>S: Bestellung aufgeben\n  S-->>K: Bestätigung senden\n  S->>K: Paket verschicken' },
  { name: 'Mindmap', hue: 345, code: 'mindmap\n  root((Thema))\n    Ideen\n      Sammeln\n      Bewerten\n    Menschen\n      Team\n      Publikum\n    Ziele' },
  { name: 'Kreisdiagramm', hue: 25, code: 'pie showData\n  title Verteilung\n  "Planung" : 25\n  "Umsetzung" : 55\n  "Test" : 20' },
  { name: 'Zeitplan', hue: 75, code: 'gantt\n  title Projektplan\n  dateFormat YYYY-MM-DD\n  axisFormat %d.%m.\n  section Vorbereitung\n  Konzept: a1, 2026-01-12, 7d\n  Entwurf: a2, after a1, 5d\n  section Umsetzung\n  Bauen: b1, after a2, 14d\n  Testen: after b1, 5d' },
  { name: 'Zeitstrahl', hue: 130, code: 'timeline\n  title Meilensteine\n  Januar : Start\n  März : Prototyp\n  Juni : Veröffentlichung' },
  { name: 'Zustände', hue: 210, code: 'stateDiagram-v2\n  [*] --> Entwurf\n  Entwurf --> Prüfung: einreichen\n  Prüfung --> Entwurf: ablehnen\n  Prüfung --> Fertig: freigeben\n  Fertig --> [*]' },
  { name: 'Klassen', hue: 270, code: 'classDiagram\n  class Tier {\n    +String name\n    +essen()\n  }\n  class Hund {\n    +bellen()\n  }\n  Tier <|-- Hund' }
]

/**
 * Replaces a text that was clicked in the picture. `index` counts equal texts in the picture, of which there are `count`.
 * Returns null if the text does not stand in the code like that.
 */
export const replaceText = (code: string, text: string, next: string, index: number, count: number): string | null => {
  const words = text.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!words[0]) return null
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${words.join('(?:\\s+|<br\\s*/?>)')}(?![\\p{L}\\p{N}_])`, 'gu')
  // Not in the first line, which names the type of the diagram.
  const start = /^\s*(?:pie(?:\s+showData)?|[\w-]+)/.exec(code)?.[0].length ?? 0
  const places = [...code.matchAll(pattern)].filter((match) => match.index >= start)
  if (!places.length) return null
  // As many in the code as in the picture means they belong together one by one. Otherwise it is a name, drawn or used several times.
  const chosen = places.length === count ? [places[index]] : places
  let result = code
  for (const place of chosen.toReversed()) result = result.slice(0, place.index) + next.trim() + result.slice(place.index + place[0].length)
  return result
}
