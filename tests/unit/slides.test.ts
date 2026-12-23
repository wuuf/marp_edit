import { describe, expect, it } from 'vitest'
import { convert as render } from '../../src/renderer/src/lib/render'
import * as s from '../../src/renderer/src/lib/slides'

const apply = (text: string, edit: s.Edit | null) => (edit ? text.slice(0, edit.from) + edit.insert + text.slice(edit.to) : text)
const lines = (text: string) => render(text, []).lines
const range = (text: string, i: number) => s.slideRanges(text, lines(text))[i]
const titles = (text: string) => render(text, []).html.map((html) => /<h\d[^>]*>(.*?)<\/h\d>/.exec(html)?.[1])

const DECK = '---\nmarp: true\ntheme: gaia\n---\n\n# A\n\n---\n\n# B\n\ntext\n\n---\n\n# C\n'

describe('frontmatter', () => {
  it('reads values with and without quotes', () => {
    const text = '---\nmarp: true\nbackgroundColor: #fff\nheader: "a \\"b\\""\nfooter: \'it\'\'s\'\nclass:\n  - lead\n  - invert\n---\n'
    expect(s.isMarp(text)).toBe(true)
    expect(s.getDirective(text, 'backgroundColor')).toBe('#fff')
    expect(s.getDirective(text, 'header')).toBe('a "b"')
    expect(s.getDirective(text, 'footer')).toBe("it's")
    expect(s.getDirective(text, 'class')).toBe('lead invert')
  })
  it('changes one line and leaves the rest alone', () => {
    const text = '---\n# note\nmarp: true\nstyle: |\n  h1 { color: red }\n\ntheme: gaia\n---\n# A\n'
    expect(apply(text, s.setDirective(text, 'theme', 'uncover'))).toBe(text.replace('gaia', 'uncover'))
    expect(apply(text, s.setDirective(text, 'theme', null))).toBe(text.replace('theme: gaia\n', ''))
    expect(apply(text, s.setDirective(text, 'paginate', true))).toBe(text.replace('gaia\n', 'gaia\npaginate: true\n'))
  })
  it('creates a block where there is none', () => {
    expect(apply('# A', s.setDirective('# A', 'marp', true))).toBe('---\nmarp: true\n---\n\n# A')
    expect(s.isMarp('---\n---\n')).toBe(false)
  })
  it('writes values that Marp reads back unchanged', () => {
    for (const value of ['a: b', '#fff', 'true', 'He said "x"', ' x ', '- a', "url('assets/a b.png')", '5 € & mehr', '[x]']) {
      const text = apply(DECK, s.setDirective(DECK, 'header', value))
      expect(s.getDirective(text, 'header')).toBe(value)
      expect(render(text, []).html).toHaveLength(3)
    }
    const text = apply(DECK, s.setDirective(DECK, 'backgroundImage', "url('assets/a.png')"))
    expect(render(text, []).html[0]).toContain('assets/a.png')
  })
})

describe('slides', () => {
  it('knows the first line of every slide', () => {
    expect(lines(DECK).slice(1)).toEqual([7, 13])
    expect(s.slideAtLine(lines(DECK), 6)).toBe(0)
    expect(s.slideAtLine(lines(DECK), 11)).toBe(1)
  })
  it('ignores rulers inside code', () => {
    expect(lines('---\nmarp: true\n---\n\n```\n---\n```\n\n---\n\nx')).toHaveLength(2)
  })
  it.each([[0, 2, 'BCA'], [2, 0, 'CAB'], [0, 1, 'BAC'], [1, 2, 'ACB']])('moves %i to %i', (from, to, order) => {
    const text = apply(DECK, s.moveSlide(DECK, lines(DECK), from, to))
    expect(titles(text)).toEqual([...order])
    expect(text).toContain('theme: gaia')
    expect(text).not.toMatch(/\n\n\n/)
  })
  it('moves slides that headings started', () => {
    const text = '---\nmarp: true\nheadingDivider: 2\n---\n\n# A\n\n## B\n\nb\n\n## C\n\n---\n\nplain\n'
    expect(lines(text)).toHaveLength(4)
    const moved = apply(text, s.moveSlide(text, lines(text), 2, 0))
    expect(render(moved, []).html).toHaveLength(4)
    expect(titles(moved)).toEqual(['C', 'A', 'B', undefined])
  })
  it('sets, changes and removes directives of one slide', () => {
    let text = apply(DECK, s.setSlideDirective(DECK, range(DECK, 1), 'class', 'lead'))
    expect(text).toContain('---\n\n<!-- _class: lead -->\n# B')
    expect(s.getSlideDirective(text, range(text, 1), 'class')).toBe('lead')
    expect(s.getSlideDirective(text, range(text, 0), 'class')).toBeNull()
    expect(render(text, []).html.map((html) => html.includes('class="lead"'))).toEqual([false, true, false])
    text = apply(text, s.setSlideDirective(text, range(text, 1), 'class', 'lead invert'))
    expect(text).toContain('<!-- _class: lead invert -->')
    text = apply(text, s.setSlideDirective(text, range(text, 1), 'class', null))
    expect(text).toBe(DECK)
  })
  it('sets a directive on a slide without a blank line after the ruler', () => {
    const text = '---\nmarp: true\n---\n# A\n\n---\n# B'
    for (const i of [0, 1]) {
      const next = apply(text, s.setSlideDirective(text, range(text, i), 'color', '#ff0000'))
      const result = render(next, [])
      expect(result.html).toHaveLength(2)
      expect(result.html.map((html) => html.includes('color:#ff0000'))).toEqual([i === 0, i === 1])
    }
  })
  it('keeps other directives in the same comment', () => {
    const text = '---\nmarp: true\n---\n\n<!--\n_class: lead\n_color: red\n-->\n\n# A\n'
    const next = apply(text, s.setSlideDirective(text, range(text, 0), 'class', null))
    expect(s.getSlideDirective(next, range(next, 0), 'color')).toBe('red')
    expect(s.getSlideDirective(next, range(next, 0), 'class')).toBeNull()
  })
})

describe('images and snippets', () => {
  it('finds references outside of code', () => {
    const text = "![](a.png) ![bg left](<b c.png>) `![](no.png)`\n\n```\n![](no.png)\n```\n<img alt=\"x\" src=\"d.svg\">\n<!-- _backgroundImage: \"url('e.jpg')\" -->\n![](data:abc)"
    expect(s.imageReferences(text)).toEqual(['a.png', 'b c.png', 'd.svg', 'e.jpg'])
  })
  it('separates snippets with blank lines and selects the placeholder', () => {
    const { text, from, to } = s.prepareSnippet(s.SNIPPETS.slide, '# A', '')
    expect(text).toBe('\n\n---\n\n## Neue Folie\n')
    expect(text.slice(from, to)).toBe('Neue Folie')
  })
  it('renders the two column snippet as a grid', () => {
    const { text } = s.prepareSnippet(s.SNIPPETS.columns, DECK, '')
    const result = render(DECK + text, [])
    expect(result.html[2]).toContain('<div class="columns">')
    expect(result.css).toContain('grid-template-columns')
  })
})

describe('render', () => {
  it('needs nothing from the network', () => {
    for (const theme of ['default', 'gaia', 'uncover']) for (const math of ['mathjax', 'katex']) {
      const { css, html } = render(`---\nmarp: true\ntheme: ${theme}\nmath: ${math}\n---\n\n$x^2$ 😀 :smile:\n`, [])
      expect(css.match(/(?:url\(|@import)[^;)]*https?:[^;)]*/g)).toBeNull()
      expect(html.join('')).not.toMatch(/src="https?:/)
    }
  })
  it('supports sizes, notes and custom themes', () => {
    const themes = ['/* @theme eigen */ section { width: 1280px; height: 720px; background: #123456; }']
    const result = render('---\nmarp: true\ntheme: eigen\n---\n# A\n<!-- Notiz -->', themes)
    expect(result.css).toContain('#123456')
    expect(result.themes).toContain('eigen')
    expect(result.notes).toEqual(['Notiz'])
    expect(render('---\nmarp: true\nsize: 4:3\n---\n# A', [])).toMatchObject({ width: 960, height: 720 })
    expect(render('---\nmarp: true\n---\n# A', ['kaputt']).error).toBeTruthy()
  })
  it('renders plain documents with tables, tasks and math', () => {
    const result = render('---\ntitle: x\n---\n# A\n\n- [x] fertig\n- [ ] offen\n\n|a|b|\n|-|-|\n|1|2|\n\n$x$ kostet 5$ und 6$\n\n$$\ny\n$$\n', [])
    expect(result.mode).toBe('document')
    expect(result.html[0]).toContain('<h1 data-line="3">')
    expect(result.html[0].match(/type="checkbox"/g)).toHaveLength(2)
    expect(result.html[0]).toContain('<table')
    expect(result.html[0].match(/<math/g)).toHaveLength(2)
  })
})
