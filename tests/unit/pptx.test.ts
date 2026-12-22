import { expect, it } from 'vitest'
import { addShapes, type Paragraph, type Run } from '../../src/main/pptx-xml'

const run = (text: string, extra: Partial<Run> = {}): Run =>
  ({ text, font: 'Arial', size: 24, color: '112233', alpha: 1, bold: false, italic: false, strike: false, underline: false, spacing: 0, ...extra })
const paragraph = (...runs: Run[]): Paragraph => ({ runs, align: 'l', line: 30, before: 0 })
const box = { x: 0, y: 0, w: 96, h: 96 }
const add = (...items: Parameters<typeof addShapes>[2]) => addShapes('<p:spTree></p:spTree>', '<Relationships></Relationships>', items)

it('escapes text and shares one relationship per link', () => {
  const link = 'https://a.de/?b=1&c=2'
  const { slide, rels } = add({ type: 'text', ...box, paragraphs: [paragraph(run('a < b & $& \u0001c'), run('x', { link }), run('y', { link }))] })
  expect(slide).toContain('<a:t>a &lt; b &amp; $&amp; c</a:t>')
  expect(rels.match(/<Relationship /g)).toHaveLength(1)
  expect(rels).toContain('https://a.de/?b=1&amp;c=2')
  expect(slide).toContain('sz="1800"')
  expect(slide).toContain('<a:ext cx="914400" cy="914400"/>')
})
it('gives every table row a cell per column, also with merged cells', () => {
  const cell = (column: number, colspan = 1, rowspan = 1) =>
    ({ column, colspan, rowspan, borders: { L: null, R: null, T: null, B: null }, padding: [0, 0, 0, 0], paragraphs: [paragraph(run('x'))] })
  const { slide } = add({ type: 'table', ...box, columns: [10, 10, 10], rows: [{ h: 5, cells: [cell(0, 1, 2), cell(1, 2)] }, { h: 5, cells: [cell(1), cell(2)] }] })
  for (const row of slide.match(/<a:tr .*?<\/a:tr>/g)!) expect(row.match(/<a:tc[ >]/g)).toHaveLength(3)
  expect(slide.match(/vMerge/g)).toHaveLength(1)
  expect(slide.match(/hMerge/g)).toHaveLength(1)
})
