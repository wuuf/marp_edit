/** Text of the editable PowerPoint export, written as DrawingML. Lengths are CSS pixels (96 per inch). */

export interface Run {
  text?: string
  br?: boolean
  font: string
  size: number
  color: string
  alpha: number
  bold: boolean
  italic: boolean
  strike: boolean
  underline: boolean
  highlight?: string
  spacing: number
  raise?: 'sup' | 'sub'
  link?: string
}
export interface Paragraph {
  runs: Run[]
  align: 'l' | 'ctr' | 'r' | 'just'
  line: number
  before: number
  level?: number
  margin?: number
  hang?: number
  bullet?: { char?: string; number?: string; start?: number }
}
interface Paint {
  hex: string
  alpha: number
}
interface Box {
  x: number
  y: number
  w: number
  h: number
}
export interface TextItem extends Box {
  type: 'text'
  paragraphs: Paragraph[]
  fill?: Paint
  nowrap?: boolean
  inset?: [number, number]
}
export interface TableCell {
  column: number
  colspan: number
  rowspan: number
  fill?: Paint
  borders: Record<'L' | 'R' | 'T' | 'B', (Paint & { width: number }) | null>
  padding: number[]
  paragraphs: Paragraph[]
}
export interface TableItem extends Box {
  type: 'table'
  columns: number[]
  rows: { h: number; cells: TableCell[] }[]
}
export interface ImageItem extends Box {
  type: 'image'
  data: string
  alt: string
}
export interface PictureItem extends Box {
  type: 'picture'
  id: string
  alt: string
}
export type SlideItem = TextItem | TableItem | ImageItem | PictureItem

const emu = (px: number) => Math.round(px * 9525)
/** Hundredths of a point, the unit of font sizes and spacing. */
const points = (px: number) => Math.round(px * 75)

const escapeXml = (text: string) =>
  text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const solid = ({ hex, alpha }: Paint) =>
  `<a:solidFill><a:srgbClr val="${hex}">${alpha < 0.995 ? `<a:alpha val="${Math.round(alpha * 100000)}"/>` : ''}</a:srgbClr></a:solidFill>`

/** Turns a link address into the id of a relationship of the slide. */
type LinkId = (url: string) => string

const runProperties = (run: Run, tag: string, linkId: LinkId) => {
  const attributes = [
    `lang="de-DE" sz="${Math.max(100, points(run.size))}" b="${run.bold ? 1 : 0}" i="${run.italic ? 1 : 0}"`,
    run.underline ? 'u="sng"' : '', run.strike ? 'strike="sngStrike"' : '',
    run.raise ? `baseline="${run.raise === 'sup' ? 30000 : -25000}"` : '',
    run.spacing ? `spc="${points(run.spacing)}"` : ''
  ].filter(Boolean).join(' ')
  const font = escapeXml(run.font)
  return `<a:${tag} ${attributes}>${solid({ hex: run.color, alpha: run.alpha })}` +
    (run.highlight ? `<a:highlight><a:srgbClr val="${run.highlight}"/></a:highlight>` : '') +
    `<a:latin typeface="${font}"/><a:ea typeface="${font}"/><a:cs typeface="${font}"/>` +
    (run.link ? `<a:hlinkClick r:id="${linkId(run.link)}"><a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst></a:hlinkClick>` : '') +
    `</a:${tag}>`
}

const paragraph = (p: Paragraph, linkId: LinkId): string => {
  const plain = p.runs.filter((run) => !run.br)
  const bullet = p.bullet?.char
    ? `<a:buFont typeface="Arial"/><a:buChar char="${p.bullet.char}"/>`
    : p.bullet?.number ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="${p.bullet.number}" startAt="${p.bullet.start ?? 1}"/>` : '<a:buNone/>'
  let previous: Run | undefined = plain[0]
  const runs = p.runs.map((run) => {
    if (run.br) return `<a:br>${previous ? runProperties({ ...previous, link: undefined }, 'rPr', linkId) : ''}</a:br>`
    previous = run
    return `<a:r>${runProperties(run, 'rPr', linkId)}<a:t>${escapeXml(run.text ?? '')}</a:t></a:r>`
  }).join('')
  return `<a:p><a:pPr algn="${p.align}" lvl="${Math.min(8, p.level ?? 0)}" marL="${emu(p.margin ?? 0)}" indent="${-emu(p.hang ?? 0)}">` +
    `<a:lnSpc><a:spcPts val="${points(p.line)}"/></a:lnSpc><a:spcBef><a:spcPts val="${points(p.before)}"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft>${bullet}</a:pPr>` +
    `${runs}${plain.length ? runProperties({ ...plain.at(-1)!, link: undefined, highlight: undefined }, 'endParaRPr', linkId) : ''}</a:p>`
}

const position = (item: Box, prefix: 'a' | 'p') =>
  `<${prefix}:xfrm><a:off x="${emu(item.x)}" y="${emu(item.y)}"/><a:ext cx="${emu(Math.max(1, item.w))}" cy="${emu(Math.max(1, item.h))}"/></${prefix}:xfrm>`

export const textShape = (item: TextItem, id: number, linkId: LinkId): string => {
  const [left, top] = item.inset ?? [0, 0]
  const name = escapeXml(item.paragraphs[0].runs.map((run) => run.text ?? ' ').join('').slice(0, 40))
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text: ${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${position(item, 'a')}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${item.fill ? solid(item.fill) : '<a:noFill/>'}</p:spPr>` +
    `<p:txBody><a:bodyPr wrap="${item.nowrap ? 'none' : 'square'}" lIns="${emu(left)}" tIns="${emu(top)}" rIns="0" bIns="0" rtlCol="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>` +
    `${item.paragraphs.map((p) => paragraph(p, linkId)).join('')}</p:txBody></p:sp>`
}

export const tableShape = (item: TableItem, id: number, linkId: LinkId): string => {
  /** Rows below that a merged cell still covers, per column. */
  const covered = item.columns.map(() => 0)
  const rows = item.rows.map((row) => {
    let cells = ''
    const byColumn = new Map(row.cells.map((cell) => [cell.column, cell]))
    for (let c = 0; c < item.columns.length; c++) {
      const cell = byColumn.get(c)
      if (!cell) {
        cells += `<a:tc${covered[c] > 0 ? ' vMerge="1"' : ''}><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>`
        if (covered[c] > 0) covered[c]--
        continue
      }
      const [l, t, r, b] = cell.padding
      const line = (side: 'L' | 'R' | 'T' | 'B') => {
        const border = cell.borders[side]
        return border ? `<a:ln${side} w="${emu(border.width)}">${solid(border)}</a:ln${side}>` : `<a:ln${side} w="0"><a:noFill/></a:ln${side}>`
      }
      const spans = (cell.colspan > 1 ? ` gridSpan="${cell.colspan}"` : '') + (cell.rowspan > 1 ? ` rowSpan="${cell.rowspan}"` : '')
      cells += `<a:tc${spans}><a:txBody><a:bodyPr/><a:lstStyle/>${cell.paragraphs.map((p) => paragraph(p, linkId)).join('')}</a:txBody>` +
        `<a:tcPr marL="${emu(l)}" marT="${emu(t)}" marR="${emu(r)}" marB="${emu(b)}" anchor="ctr">${line('L')}${line('R')}${line('T')}${line('B')}${cell.fill ? solid(cell.fill) : '<a:noFill/>'}</a:tcPr></a:tc>`
      for (let n = 0; n < cell.colspan; n++) {
        covered[c + n] = cell.rowspan - 1
        if (n) cells += `<a:tc hMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>`
      }
      c += cell.colspan - 1
    }
    return `<a:tr h="${emu(row.h)}">${cells}</a:tr>`
  }).join('')
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Tabelle ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${position(item, 'p')}` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${item.columns.map((w) => `<a:gridCol w="${emu(w)}"/>`).join('')}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
}

/** Adds text boxes and tables to the XML of one slide. Returns the new slide and its relationships. */
export const addShapes = (slideXml: string, relsXml: string, items: SlideItem[]): { slide: string; rels: string } => {
  const links = new Map<string, string>()
  const linkId: LinkId = (url) => {
    if (!links.has(url)) links.set(url, `rIdLink${links.size + 1}`)
    return links.get(url)!
  }
  // Ids only have to be unique within a slide; the pictures already there have small ones.
  let id = 1000
  const shapes = items.map((item) => (item.type === 'text' ? textShape(item, id++, linkId) : item.type === 'table' ? tableShape(item, id++, linkId) : '')).join('')
  const relations = [...links].map(([url, key]) =>
    `<Relationship Id="${key}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(url)}" TargetMode="External"/>`).join('')
  return { slide: slideXml.replace('</p:spTree>', () => `${shapes}</p:spTree>`), rels: relsXml.replace('</Relationships>', () => `${relations}</Relationships>`) }
}
