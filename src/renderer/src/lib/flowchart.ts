/**
 * Reads and writes Mermaid flowcharts, so that they can be edited as a picture.
 * What the model does not know is either kept as it is (`rest`) or makes parsing fail with a reason.
 * Nothing is ever dropped silently.
 */

export const SHAPES = {
  rect: ['[', ']'], round: ['(', ')'], stadium: ['([', '])'], diamond: ['{', '}'], hexagon: ['{{', '}}'], circle: ['((', '))'],
  cylinder: ['[(', ')]'], subroutine: ['[[', ']]'], parallelogram: ['[/', '/]'], parallelogramAlt: ['[\\', '\\]'],
  trapezoid: ['[/', '\\]'], trapezoidAlt: ['[\\', '/]'], flag: ['>', ']'], doubleCircle: ['(((', ')))']
} as const
export type Shape = keyof typeof SHAPES
export type Direction = 'TB' | 'BT' | 'LR' | 'RL'
export type Line = 'solid' | 'thick' | 'dotted' | 'invisible'
export type Head = '' | 'arrow' | 'circle' | 'cross'

export interface FlowNode {
  id: string
  /** As shown, with real line breaks. The id is shown if there is none. */
  label?: string
  shape?: Shape
  group?: string
  classes: string[]
  style?: string
}
export interface FlowEdge {
  from: string
  to: string
  label: string
  line: Line
  start: Head
  end: Head
  /** Extra length over the shortest form. */
  length: number
  style?: string
}
export interface FlowGroup {
  id: string
  title: string
  parent?: string
  direction?: string
  style?: string
}
export interface Flowchart {
  /** Front matter, directives and comments before the first line. */
  head: string
  keyword: string
  direction: Direction
  nodes: FlowNode[]
  edges: FlowEdge[]
  groups: FlowGroup[]
  /** Statements kept word for word, such as classDef. */
  rest: string[]
}

const HEADER = /^((?:\s*---[ \t]*\n[\s\S]*?\n---[ \t]*\n)?(?:\s*%%(?:\{[\s\S]*?\}%%|[^\n]*)(?:\n|$))*)\s*(graph|flowchart)(?![\w-])[ \t]*(TB|TD|BT|LR|RL)?[ \t]*(?=[\n;]|$)/
export const isFlowchart = (code: string): boolean => HEADER.test(code)

const ID = String.raw`[\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*`
// Longer brackets first, because "[" also begins "[[".
const OPENINGS = (Object.entries(SHAPES) as [Shape, readonly [string, string]][]).sort((a, b) => b[1][0].length - a[1][0].length)
const HEADS: Record<string, Head> = { '<': 'arrow', '>': 'arrow', o: 'circle', x: 'cross' }

const decode = (text: string) =>
  text.replace(/<br\s*\/?>/gi, '\n').replace(/#quot;/g, '"').replace(/#lt;/g, '<').replace(/#gt;/g, '>').replace(/#35;/g, '#')
const encode = (text: string) =>
  text.replace(/#(?=\w+;)/g, '#35;').replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;').replace(/\n/g, '<br>')
/** Quotes are only written where Mermaid needs them. */
const quote = (text: string) => {
  const code = encode(text)
  return /^[\p{L}\p{N}][\p{L}\p{N} ,.!?:+%€'_-]*$/u.test(code) && !/--|\bend\b|\s$/i.test(code) ? code : `"${code}"`
}

export const parseFlowchart = (code: string): Flowchart => {
  const text = code.replace(/\r\n/g, '\n')
  const header = HEADER.exec(text)
  if (!header) throw new Error('Das ist kein Flussdiagramm.')
  const chart: Flowchart = {
    head: header[1], keyword: header[2], direction: header[3] === 'TD' || !header[3] ? 'TB' : (header[3] as Direction), nodes: [], edges: [], groups: [], rest: []
  }
  const nodes = new Map<string, FlowNode>()
  const groups = new Map<string, FlowGroup>()
  const styles: [string, string][] = []
  const lines: [string, string][] = []
  // Everything mentioned inside a subgraph belongs to it, unless an earlier one has it already.
  const stack: { group: FlowGroup; seen: Set<string> }[] = []
  let at = header[0].length

  const take = (pattern: string, flags = 'uy'): RegExpExecArray | null => {
    const regex = new RegExp(pattern, flags)
    regex.lastIndex = at
    const match = regex.exec(text)
    if (match) at = regex.lastIndex
    return match
  }
  const fail = (): never => {
    const start = text.lastIndexOf('\n', at - 1) + 1
    const end = text.indexOf('\n', at)
    throw new Error(`Zeile ${text.slice(0, at).split('\n').length}: „${text.slice(start, end < 0 ? undefined : end).trim()}“`)
  }
  const node = (id: string): FlowNode => {
    let found = nodes.get(id)
    if (!found) nodes.set(id, (found = { id, classes: [] }))
    stack.at(-1)?.seen.add(id)
    return found
  }
  const label = (close: string, quoted: string | undefined): string | null => {
    if (quoted !== undefined) return quoted
    const end = text.indexOf(close, at)
    const line = text.indexOf('\n', at)
    if (end < 0 || (line >= 0 && line < end)) return null
    const value = text.slice(at, end)
    at = end
    return value.trim()
  }

  const readNode = (): string => {
    const id = take(ID)?.[0] ?? fail()
    const entry = node(id)
    for (const [shape, [open, close]] of OPENINGS) {
      if (!text.startsWith(open, at)) continue
      const start = at
      at += open.length
      const quoted = take(String.raw`\s*"([^"]*)"\s*`)?.[1]
      const value = label(close, quoted)
      // "[/" can end in "/]" or "\]", so a failed attempt leaves the other form to try.
      if (value === null || !text.startsWith(close, at) || (quoted === undefined && /["[\](){}]/.test(value))) {
        at = start
        continue
      }
      at += close.length
      Object.assign(entry, { shape, label: decode(value) })
      break
    }
    const name = take(String.raw`:::([\w-]+(?:,[\w-]+)*)`)?.[1]
    if (name) entry.classes.push(...name.split(',').filter((c) => !entry.classes.includes(c)))
    return id
  }
  const readGroup = (): string[] => {
    const ids = [readNode()]
    while (take(String.raw`\s*&\s*`)) ids.push(readNode())
    return ids
  }

  type Link = Pick<FlowEdge, 'label' | 'line' | 'start' | 'end' | 'length'>
  const readLink = (): Link | null => {
    let start = '', body = '', inner = ''
    const whole = take(String.raw`\s*([<xo](?=--|==|-\.))?(--+[->xo]|==+[=>xo]|-\.+-[>xo]?|~~~+)`)
    if (whole) [, start = '', body] = whole
    else {
      const open = take(String.raw`[ \t]*([<xo](?=--|==|-\.))?(--|==|-\.)[ \t]*(?:"([^"\n]*)"|([^\n]*?))[ \t]*(?=--+[->xo]|==+[=>xo]|\.+-[>xo]?)`)
      if (!open) return null
      start = open[1] ?? ''
      inner = open[3] ?? open[4]
      const close = take({ '--': '--+[->xo]', '==': '==+[=>xo]', '-.': String.raw`\.+-[>xo]?` }[open[2]]!)
      if (!close) return fail()
      body = open[2] === '-.' ? `-${close[0]}` : close[0]
    }
    const end = HEADS[body.at(-1)!] ?? ''
    const line: Line = body[0] === '~' ? 'invisible' : body[0] === '=' ? 'thick' : body[1] === '.' ? 'dotted' : 'solid'
    const length = line === 'dotted' ? body.split('.').length - 2 : body.length - 3
    const piped = take(String.raw`[ \t]*\|\s*(?:"([^"]*)"|([^|"\n]*))\s*\|`)
    return { label: decode((piped ? (piped[1] ?? piped[2]) : inner).trim()), line, start: HEADS[start] ?? '', end, length }
  }

  while (true) {
    take(String.raw`[\s;]+`)
    if (at >= text.length) break
    const kept = take(String.raw`(?:%%|(?:classDef|click|linkStyle\s+default|accTitle|accDescr)(?![\w-]))[^\n]*`)
    if (kept) {
      // A block of several lines.
      if (/^accDescr\s*\{[^}]*$/.test(kept[0])) kept[0] += take(String.raw`[^}]*\}`)?.[0] ?? fail()
      chart.rest.push(kept[0].trim().replace(/;$/, ''))
      continue
    }
    const style = take(String.raw`(style|linkStyle|class)[ \t]+(${ID}(?:\s*,\s*${ID})*)[ \t]+([^\n;]+)`)
    if (style) {
      const [, kind, ids, value] = style
      for (const id of ids.split(/\s*,\s*/)) {
        if (kind === 'style') styles.push([id, value.trim()])
        else if (kind === 'linkStyle') lines.push([id, value.trim()])
        else node(id).classes.push(value.trim())
      }
      continue
    }
    const direction = stack.length ? take(String.raw`direction[ \t]+(TB|TD|BT|LR|RL)(?=[ \t]*(?:[\n;]|$))`) : null
    if (direction) {
      stack.at(-1)!.group.direction = direction[1]
      continue
    }
    if (take(String.raw`subgraph(?![\w-])[ \t]*`)) {
      const start = at
      let id = take(ID)?.[0]
      let title = id ? take(String.raw`[ \t]*\[\s*(?:"([^"]*)"|([^\]"\n]*))\s*\]`) : null
      if (!take(String.raw`[ \t]*(?=[\n;]|$)`)) {
        // Without brackets the whole line is the title.
        at = start
        id = undefined
        title = take(String.raw`(?:"([^"\n]*)"|([^\n;"[\]]+))[ \t]*(?=[\n;]|$)`) ?? fail()
      }
      if (!id) {
        let i = 1
        while (nodes.has((id = `gruppe${i}`)) || groups.has(id) || new RegExp(`\\b${id}\\b`).test(text)) i++
      }
      if (groups.has(id)) fail()
      const group: FlowGroup = { id, title: title ? decode((title[1] ?? title[2]).trim()) : id, parent: stack.at(-1)?.group.id }
      groups.set(id, group)
      stack.push({ group, seen: new Set() })
      continue
    }
    if (stack.length && take(String.raw`end(?=[ \t]*(?:[\n;]|$))`)) {
      const { group, seen } = stack.pop()!
      for (const id of seen) nodes.get(id)!.group ??= group.id
      continue
    }

    let from = readGroup()
    for (let link = readLink(); link; link = readLink()) {
      take(String.raw`\s*`)
      const to = readGroup()
      for (const a of from) for (const b of to) chart.edges.push({ from: a, to: b, ...link })
      from = to
    }
    if (!take(String.raw`[ \t]*(?=[\n;]|$)`)) fail()
  }
  if (stack.length) throw new Error('Ein „subgraph“ hat kein „end“.')

  chart.groups = [...groups.values()]
  // Lines can lead to a group; its name is not a node then.
  chart.nodes = [...nodes.values()].filter((entry) => !groups.has(entry.id))
  if (chart.nodes.length + groups.size < nodes.size && [...groups.keys()].some((id) => nodes.get(id)?.classes.length)) throw new Error('Eine Gruppe hat eine „class“.')
  const add = (target: { style?: string } | undefined, value: string) => {
    if (target) target.style = target.style ? `${target.style},${value}` : value
  }
  for (const [id, value] of styles) {
    const target = nodes.has(id) && !groups.has(id) ? nodes.get(id) : groups.get(id)
    if (target) add(target, value)
    else chart.rest.push(`style ${id} ${value}`)
  }
  for (const [index, value] of lines) {
    if (!chart.edges[Number(index)]) throw new Error(`„linkStyle ${index}“ passt zu keiner Linie.`)
    add(chart.edges[Number(index)], value)
  }
  return chart
}

const link = ({ line, start, end, length, label }: FlowEdge): string => {
  const mark = (head: Head, before: boolean) => ({ '': '', arrow: before ? '<' : '>', circle: 'o', cross: 'x' })[head]
  const right = mark(end, false)
  let body: string
  if (line === 'invisible') body = `~~~${'~'.repeat(length)}`
  else if (line === 'dotted') body = `${mark(start, true)}-.${'.'.repeat(length)}-${right}`
  else {
    const dash = line === 'thick' ? '=' : '-'
    body = mark(start, true) + dash.repeat(2 + length) + (right || dash)
  }
  return label ? `${body}|${quote(label)}|` : body
}

export const writeFlowchart = (chart: Flowchart): string => {
  const out: string[] = []
  const written = new Set<string>()
  const groupIds = new Set(chart.groups.map((group) => group.id))
  const byId = new Map(chart.nodes.map((node) => [node.id, node]))
  /** A node with its text where it comes up first, later only its name. */
  const write = (id: string): string => {
    const node = byId.get(id)
    if (!node || written.has(id)) return id
    written.add(id)
    const [open, close] = SHAPES[node.shape ?? 'rect']
    const text = node.label !== undefined || node.shape ? `${open}${quote(node.label ?? id)}${close}` : ''
    return `${id}${text}${node.classes.length ? `:::${node.classes.join(',')}` : ''}`
  }
  const section = (parent: string | undefined, pad: string) => {
    for (const group of chart.groups.filter((entry) => entry.parent === parent)) {
      out.push(`${pad}subgraph ${group.id} [${quote(group.title)}]`)
      if (group.direction) out.push(`${pad}  direction ${group.direction}`)
      for (const node of chart.nodes) if (node.group === group.id) out.push(`${pad}  ${write(node.id)}`)
      section(group.id, `${pad}  `)
      out.push(`${pad}end`)
    }
  }
  section(undefined, '  ')
  const linked = new Set(chart.edges.flatMap((edge) => [edge.from, edge.to]))
  for (const node of chart.nodes) if (!linked.has(node.id) && !written.has(node.id)) out.push(`  ${write(node.id)}`)
  for (const edge of chart.edges) out.push(`  ${write(edge.from)} ${link(edge)} ${write(edge.to)}`)
  out.push(...chart.rest.map((line) => `  ${line}`))
  for (const entry of [...chart.nodes, ...chart.groups.filter((group) => groupIds.has(group.id))]) if (entry.style) out.push(`  style ${entry.id} ${entry.style}`)
  chart.edges.forEach((edge, i) => edge.style && out.push(`  linkStyle ${i} ${edge.style}`))
  return `${chart.head}${chart.keyword} ${chart.direction === 'TB' ? 'TD' : chart.direction}\n${out.join('\n')}`
}

// ---- Changes -------------------------------------------------------------

export const freshId = (chart: Flowchart): string => {
  const used = new Set([...chart.nodes, ...chart.groups].map((entry) => entry.id))
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!used.has(letter)) return letter
  let i = 1
  while (used.has(`N${i}`)) i++
  return `N${i}`
}

export const addNode = (chart: Flowchart, label: string, from?: string): string => {
  const id = freshId(chart)
  const source = chart.nodes.find((node) => node.id === from)
  chart.nodes.push({ id, label, shape: 'rect', classes: [], group: source?.group })
  if (from) connect(chart, from, id)
  return id
}
export const connect = (chart: Flowchart, from: string, to: string): number =>
  chart.edges.push({ from, to, label: '', line: 'solid', start: '', end: 'arrow', length: 0 }) - 1

export const removeNode = (chart: Flowchart, id: string): void => {
  chart.nodes = chart.nodes.filter((node) => node.id !== id)
  chart.edges = chart.edges.filter((edge) => edge.from !== id && edge.to !== id)
  chart.rest = chart.rest.filter((line) => !new RegExp(String.raw`^click\s+${id.replace(/\./g, '\\.')}\s`).test(line))
}
/** Dissolves a group; its content stays. */
export const removeGroup = (chart: Flowchart, id: string): void => {
  const parent = chart.groups.find((group) => group.id === id)?.parent
  chart.groups = chart.groups.filter((group) => group.id !== id)
  for (const node of chart.nodes) if (node.group === id) node.group = parent
  for (const group of chart.groups) if (group.parent === id) group.parent = parent
  chart.edges = chart.edges.filter((edge) => edge.from !== id && edge.to !== id)
}

/** Reads one property of a Mermaid style such as `fill:#fff,stroke:#000`. */
export const getStyle = (style: string | undefined, key: string): string | undefined =>
  style?.split(',').map((part) => part.split(':')).find(([name]) => name.trim() === key)?.[1]?.trim()
export const setStyle = (style: string | undefined, values: Record<string, string | null>): string | undefined => {
  const parts = (style ?? '').split(',').filter((part) => part.trim() && !(part.split(':')[0].trim() in values))
  for (const [key, value] of Object.entries(values)) if (value) parts.push(`${key}:${value}`)
  return parts.join(',') || undefined
}
