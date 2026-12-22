import { expect, it } from 'vitest'
import { scanHtml } from '../../src/renderer/src/lib/html'

const labels = (text: string) => scanHtml(text).pieces.map((p) => (p.label ? `${p.closing ? '/' : ''}${p.label}${p.detail ? ` (${p.detail})` : ''}` : text.slice(p.from, p.to)))

it('names tags by class, id or tag', () => {
  expect(labels('<div class="columns">\n<div>\n\nText\n\n</div>\n<section id="a" style="color: red">\n</section>\n</div>'))
    .toEqual(['columns', 'div', '/div', '#a (color: red)', '/#a', '/columns'])
})
it('keeps short tags within text, void and unmatched tags', () => {
  expect(labels('H<sub>2</sub>O<br>\n<img src="a.png">\n</div>\n<div class="x">')).toEqual(['<sub>', '</sub>', '<br>', '<img src="a.png">', '</div>', '<div class="x">'])
  expect(labels('Ein <span style="color:red">Wort</span>')).toEqual(['span (color:red)', '/span'])
})
it('does not match across slides', () => {
  expect(labels('<div>\n\n---\n\n</div>')).toEqual(['<div>', '</div>'])
})
it('sums up style blocks', () => {
  expect(labels('<style scoped>\n.a { color: red; }\n.b > c { top: 0 }\n</style>')).toEqual(['CSS (.a, .b > c)'])
})
it('ignores code, comments, links and front matter', () => {
  expect(labels('---\nheader: <div class="a">x</div>\n---\n`<div>`\n\n```html\n<div class="x">\n</div>\n```\n<!-- <div>\n</div> -->\n<https://a.de> a < b > c')).toEqual([])
})
it('finds nested areas', () => {
  expect(scanHtml('<div>\n<p>a</p>\n<div>\nb\n</div>\n</div>').areas).toHaveLength(2)
})
