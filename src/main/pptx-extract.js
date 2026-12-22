/**
 * Runs inside the finished slide page and describes slide `index` as PowerPoint objects.
 * Loaded as text and executed there, so it is plain JavaScript without imports.
 *
 * Everything it returns as an object gets marked with `data-pptx`, and is hidden in the backdrop picture
 * that holds the rest of the slide (gradients, borders, page numbers and so on).
 */
(index, slideHeight) => {
  const slide = document.querySelectorAll('.slide')[index]
  const top = index * slideHeight
  const items = []
  const COMPLEX = 'img, svg, mjx-container, .katex, video, audio, iframe, canvas, object, input'
  let pictures = 0

  const canvas = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
  const color = (css) => {
    canvas.clearRect(0, 0, 1, 1)
    canvas.fillStyle = '#000'
    canvas.fillStyle = css
    canvas.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data
    return { hex: [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase(), alpha: a / 255 }
  }
  const box = (rect) => ({ x: rect.left, y: rect.top - top, w: rect.width, h: rect.height })
  const mark = (element, kind) => element.setAttribute('data-pptx', kind)

  /** Marp shrinks code and headings with a scaled SVG around them. CSS sizes have to be scaled the same way. */
  const scaleOf = (element) => {
    for (let node = element; node; node = node.assignedSlot ?? node.parentNode ?? node.host) {
      if (node instanceof SVGGraphicsElement) return node.getScreenCTM()?.a ?? 1
    }
    return 1
  }

  // Fonts every PowerPoint has. Calibri is the closest relative of Lato, which the gaia theme uses, only drawn smaller.
  const SYSTEM = { lato: 'Calibri', 'system-ui': 'Arial', '-apple-system': 'Arial', blinkmacsystemfont: 'Arial', 'ui-sans-serif': 'Arial', 'sans-serif': 'Arial', 'segoe ui': 'Arial', serif: 'Times New Roman', 'ui-serif': 'Times New Roman', monospace: 'Consolas', 'ui-monospace': 'Consolas', sfmono: 'Consolas', 'sfmono-regular': 'Consolas', menlo: 'Consolas', 'roboto mono': 'Consolas' }
  const font = (family) => {
    const first = family.split(',')[0].trim().replace(/^["']|["']$/g, '')
    return SYSTEM[first.toLowerCase()] ?? first
  }
  const fontScale = (family) => (font(family) === 'Calibri' ? 1.07 : 1)

  const collect = (nodes, root) => {
    const runs = []
    const visit = (node) => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.tagName === 'BR') return void runs.push({ br: true })
        if (['UL', 'OL', 'STYLE', 'SCRIPT'].includes(node.tagName) || getComputedStyle(node).display === 'none') return
        return node.childNodes.forEach(visit)
      }
      if (node.nodeType !== Node.TEXT_NODE || !node.data) return
      const parent = node.parentElement
      const style = getComputedStyle(parent)
      const scale = scaleOf(node) * fontScale(style.fontFamily)
      const raised = parent.closest('sup, sub')
      const size = parseFloat(style.fontSize) * scale
      const ink = color(style.color)
      // The colour behind inline code moves along with its text.
      const chip = parent !== root && root.contains(parent) ? color(style.backgroundColor) : { alpha: 0 }
      if (chip.alpha > 0) mark(parent, parent.getAttribute('data-pptx') ?? 'chip')
      const decoration = (name) => {
        for (let e = parent; e && e !== root.parentElement; e = e.parentElement) if (getComputedStyle(e).textDecorationLine.includes(name)) return true
        return false
      }
      const format = {
        font: font(style.fontFamily),
        size: raised && root.contains(raised) ? parseFloat(getComputedStyle(raised.parentElement).fontSize) * scale : size,
        color: ink.hex, alpha: ink.alpha,
        bold: Number(style.fontWeight) >= 600, italic: style.fontStyle !== 'normal',
        strike: decoration('line-through'), underline: decoration('underline'),
        highlight: chip.alpha > 0.02 ? blend(chip, parent) : undefined,
        spacing: (parseFloat(style.letterSpacing) || 0) * scale,
        raise: raised && root.contains(raised) ? raised.tagName.toLowerCase() : undefined,
        link: /^(https?|mailto):/i.test(parent.closest('a')?.href ?? '') ? parent.closest('a').href : undefined
      }
      let text = node.data
      if (style.textTransform === 'uppercase') text = text.toUpperCase()
      if (style.textTransform === 'lowercase') text = text.toLowerCase()
      if (style.whiteSpace.startsWith('pre')) {
        text.split('\n').forEach((line, i) => {
          if (i) runs.push({ br: true })
          if (line) runs.push({ text: line.replace(/\t/g, '    '), pre: true, ...format })
        })
      } else runs.push({ text: text.replace(/[\t\n\r ]+/g, ' '), ...format })
    }
    nodes.forEach(visit)
    // Spaces at the edges of a line do not show in the browser, so they must not show in PowerPoint.
    const result = []
    for (const run of runs) {
      const last = result.at(-1)
      if (run.text && !run.pre && (!last || last.br || last.text.endsWith(' '))) run.text = run.text.replace(/^ /, '')
      if (run.br && last?.text && !last.pre) last.text = last.text.replace(/ $/, '')
      if (run.br || run.text) result.push(run)
    }
    if (result.at(-1)?.text && !result.at(-1).pre) result.at(-1).text = result.at(-1).text.replace(/ $/, '')
    while (result.at(-1)?.br || result.at(-1)?.text === '') result.pop()
    return result
  }

  /** PowerPoint highlights cannot be translucent, so the colour is mixed with what lies behind. */
  const blend = (chip, element) => {
    let back = [255, 255, 255]
    for (let e = element.parentElement; e; e = e.parentElement) {
      const c = color(getComputedStyle(e).backgroundColor)
      if (c.alpha > 0.9) {
        back = c.hex.match(/../g).map((h) => parseInt(h, 16))
        break
      }
    }
    return chip.hex.match(/../g).map((h, i) => Math.round(parseInt(h, 16) * chip.alpha + back[i] * (1 - chip.alpha)).toString(16).padStart(2, '0')).join('').toUpperCase()
  }

  /** First and last line of some nodes, measured as full line boxes. */
  const measure = (nodes, element, even = false) => {
    const rects = nodes.flatMap((node) => {
      if (node.nodeType === Node.ELEMENT_NODE && /^(UL|OL)$/.test(node.tagName)) return []
      const range = document.createRange()
      range.selectNodeContents(node)
      return [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
    })
    if (!rects.length) return null
    const style = getComputedStyle(element)
    const text = document.createTreeWalker(nodes[0], NodeFilter.SHOW_TEXT)
    const scale = scaleOf(nodes[0].nodeType === Node.TEXT_NODE ? nodes[0] : (text.nextNode() ?? element))
    const middles = rects.map((r) => (r.top + r.bottom) / 2 - top)
    let line = (parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2) * scale
    if (even) {
      const rows = middles.toSorted((a, b) => a - b).filter((m, i, all) => i === 0 || m - all[i - 1] > line * 0.4)
      const gaps = rows.slice(1).map((m, i) => m - rows[i])
      // The smallest gap, because there may be blank lines in between.
      if (gaps.length) line = Math.min(...gaps)
    }
    const [first, last] = [Math.min(...middles), Math.max(...middles)]
    // PowerPoint puts text lower within a line than a browser does, the more so the larger the line spacing.
    const shift = Math.max(0, line * 0.3 - parseFloat(style.fontSize) * scale * 0.35)
    return {
      line, first: first - line / 2 - shift, last: last + line / 2 - shift, single: last - first < line * 0.6,
      left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right))
    }
  }

  const alignOf = (element) => {
    const { textAlign, direction } = getComputedStyle(element)
    if (textAlign.includes('center')) return 'ctr'
    if (textAlign === 'justify') return 'just'
    return textAlign.includes('right') || (textAlign === 'end') !== (direction === 'rtl' && textAlign === 'start') ? (textAlign === 'end' && direction === 'rtl' ? 'l' : 'r') : 'l'
  }

  const inner = (element) => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    const px = (name) => parseFloat(style[name]) || 0
    const left = px('paddingLeft') + px('borderLeftWidth')
    const right = px('paddingRight') + px('borderRightWidth')
    return { x: rect.left + left, w: rect.width - left - right }
  }

  const addPicture = (element, reach = 0) => {
    const rect = element.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return
    const id = `picture-${pictures++}`
    mark(element, id)
    const pad = 4
    items.push({ type: 'picture', id, x: rect.left - pad - reach, y: rect.top - top - pad, w: rect.width + 2 * pad + reach, h: rect.height + 2 * pad, alt: element.getAttribute('alt') || element.textContent.trim().slice(0, 200) })
  }

  const addImage = (image) => {
    const style = getComputedStyle(image)
    const plain = /^data:image\/(png|jpeg|gif)/.test(image.src) && image.naturalWidth && style.filter === 'none' && style.objectFit === 'fill' &&
      style.borderRadius === '0px' && style.opacity === '1' && style.transform === 'none' && style.clipPath === 'none'
    if (!plain) return addPicture(image)
    mark(image, 'hide')
    items.push({ type: 'image', ...box(image.getBoundingClientRect()), data: image.src, alt: image.alt })
  }

  const addText = (element) => {
    const nodes = [...element.childNodes]
    const runs = collect(nodes, element)
    const size = measure(nodes, element)
    if (!runs.length || !size) return
    mark(element, 'text')
    let { x, w } = inner(element)
    const align = alignOf(element)
    // Fonts differ slightly between browser and PowerPoint. Some spare room keeps single lines on one line.
    const spare = size.single ? Math.max(0, (size.right - size.left) * 1.12 - w) : w * 0.015
    if (align === 'ctr') x -= spare / 2
    if (align === 'r') x -= spare
    items.push({ type: 'text', x, y: size.first, w: w + spare, h: size.last - size.first, paragraphs: [{ runs, align, line: size.line, before: 0 }] })
  }

  const addCode = (element) => {
    const code = element.querySelector('code') ?? element
    const runs = collect([...code.childNodes], element)
    const size = measure([...code.childNodes], code, true)
    if (!runs.length || !size) return
    mark(element, 'hide')
    // Depending on the theme, the box is drawn by the <pre> or by the <code> inside.
    const painted = [element, code].find((e) => color(getComputedStyle(e).backgroundColor).alpha > 0.02) ?? element
    const outer = box(painted.getBoundingClientRect())
    const back = color(getComputedStyle(painted).backgroundColor)
    items.push({
      type: 'text', ...outer, fill: back.alpha > 0.02 ? back : undefined, nowrap: true,
      inset: [size.left - outer.x, Math.max(0, size.first - outer.y)],
      paragraphs: [{ runs, align: 'l', line: size.line, before: 0 }]
    })
  }

  const CHARS = { disc: '•', circle: '◦', square: '▪' }
  const NUMBERS = { decimal: 'arabicPeriod', 'lower-alpha': 'alphaLcPeriod', 'lower-latin': 'alphaLcPeriod', 'upper-alpha': 'alphaUcPeriod', 'upper-latin': 'alphaUcPeriod', 'lower-roman': 'romanLcPeriod', 'upper-roman': 'romanUcPeriod' }
  const bulletOf = (li, list, single) => {
    const type = getComputedStyle(li).listStyleType
    if (type === 'none' || getComputedStyle(li).display !== 'list-item') return undefined
    if (CHARS[type]) return { char: CHARS[type] }
    const start = list.start ?? 1
    return { number: NUMBERS[type] ?? 'arabicPeriod', start: single ? start + [...list.children].indexOf(li) : start }
  }
  const addList = (list, only) => {
    const paragraphs = []
    const origin = inner(only ?? list)
    let left = Infinity, first = null, last = null
    const visit = (li, parent, level) => {
      const blocks = [...li.children].filter((child) => child.tagName === 'P')
      const groups = blocks.length ? blocks.map((p) => [[...p.childNodes], p]) : [[[...li.childNodes], li]]
      groups.forEach(([nodes, element], i) => {
        const runs = collect(nodes, element)
        const size = measure(nodes, element)
        if (!runs.length || !size) return
        const text = inner(element).x
        left = Math.min(left, text)
        paragraphs.push({ runs, align: alignOf(element), line: size.line, before: last === null ? 0 : Math.max(0, size.first - last), level, text, bullet: i === 0 ? bulletOf(li, parent, !!only) : undefined })
        first ??= size.first
        last = size.last
      })
      for (const child of li.children) if (/^(UL|OL)$/.test(child.tagName)) for (const next of child.children) visit(next, child, level + 1)
    }
    for (const li of only ? [only] : list.children) visit(li, list, 0)
    if (!paragraphs.length) return
    mark(only ?? list, 'text')
    const hang = (paragraphs[0].runs.find((run) => run.size)?.size ?? 24) * (paragraphs.some((p) => p.bullet?.number) ? 1.4 : 1)
    const x = left - hang
    for (const paragraph of paragraphs) {
      paragraph.margin = paragraph.text - x
      paragraph.hang = paragraph.bullet ? hang : 0
    }
    items.push({ type: 'text', x, y: first, w: (origin.x + origin.w - x) * 1.015, h: last - first, paragraphs })
  }

  const addTable = (table) => {
    const rows = [...table.rows]
    const outer = box(table.getBoundingClientRect())
    // Column edges come from the cells, which also works with merged cells.
    const edges = [...new Set(rows.flatMap((row) => [...row.cells].flatMap((cell) => {
      const rect = cell.getBoundingClientRect()
      return [Math.round(rect.left), Math.round(rect.right)]
    })))].sort((a, b) => a - b).filter((edge, i, all) => i === 0 || edge - all[i - 1] > 2)
    const at = (x) => edges.reduce((best, edge, i) => (Math.abs(edge - x) < Math.abs(edges[best] - x) ? i : best), 0)
    mark(table, 'hide')
    items.push({
      type: 'table', x: edges[0], y: rows[0].getBoundingClientRect().top - top, w: edges.at(-1) - edges[0], h: outer.h,
      columns: edges.slice(1).map((edge, i) => edge - edges[i]),
      rows: rows.map((row) => ({
        h: row.getBoundingClientRect().height,
        cells: [...row.cells].map((cell) => {
          const style = getComputedStyle(cell)
          const rect = cell.getBoundingClientRect()
          const size = measure([...cell.childNodes], cell)
          let back = color(style.backgroundColor)
          for (let e = cell.parentElement; back.alpha < 0.02 && e !== table.parentElement; e = e.parentElement) back = color(getComputedStyle(e).backgroundColor)
          const border = (side) => {
            const width = parseFloat(style[`border${side}Width`])
            const ink = color(style[`border${side}Color`])
            return width && ink.alpha > 0.02 && !['none', 'hidden'].includes(style[`border${side}Style`]) ? { width, ...ink } : null
          }
          return {
            column: at(rect.left), colspan: Math.max(1, at(rect.right) - at(rect.left)), rowspan: cell.rowSpan,
            fill: back.alpha > 0.02 ? back : undefined,
            borders: { L: border('Left'), R: border('Right'), T: border('Top'), B: border('Bottom') },
            // Less padding on the free sides leaves room for slightly wider fonts.
            padding: ['Left', 'Top', 'Right', 'Bottom'].map((side) => {
              const free = side === 'Left' ? alignOf(cell) !== 'l' : side === 'Right' ? alignOf(cell) !== 'r' : false
              return (parseFloat(style[`padding${side}`]) || 0) * (free ? 0.3 : 1)
            }),
            paragraphs: [{ runs: collect([...cell.childNodes], cell), align: alignOf(cell), line: size?.line ?? parseFloat(style.fontSize) * 1.2, before: 0 }]
          }
        })
      }))
    })
  }

  const isInline = (element) => /^(inline|ruby|contents)/.test(getComputedStyle(element).display) || element.tagName === 'BR'
  const walk = (element) => {
    const style = getComputedStyle(element)
    if (style.display === 'none' || style.visibility === 'hidden' || ['STYLE', 'SCRIPT'].includes(element.tagName)) return
    // Turned or see-through parts have no simple counterpart.
    if (style.transform !== 'none' || style.writingMode !== 'horizontal-tb' || Number(style.opacity) < 1) return addPicture(element)
    if (element.tagName === 'IMG') return addImage(element)
    if (element.matches(COMPLEX)) return addPicture(element)
    if (/^(MARP-)?PRE$/.test(element.tagName)) return element.querySelector(COMPLEX) ? addPicture(element) : addCode(element)
    if (element.tagName === 'TABLE') return element.querySelector(`${COMPLEX}, ul, ol, pre, table`) || !element.rows.length ? addPicture(element) : addTable(element)
    if (/^(UL|OL)$/.test(element.tagName)) {
      const special = `${COMPLEX}, pre, table, blockquote`
      if (!element.querySelector(special)) return addList(element)
      for (const li of element.children) {
        if (li.querySelector(special)) addPicture(li, parseFloat(getComputedStyle(li).fontSize) * 1.6)
        else addList(element, li)
      }
      return
    }
    const children = [...element.children].filter((child) => !['STYLE', 'SCRIPT', 'BR'].includes(child.tagName))
    const hasText = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim())
    if (hasText || (children.length && children.every((child) => isInline(child) && !child.matches(COMPLEX)))) {
      if (!element.textContent.trim()) return
      return children.every(isInline) && !element.querySelector(COMPLEX) ? addText(element) : addPicture(element)
    }
    children.forEach(walk)
  }

  slide.querySelectorAll('section').forEach((section) => {
    if (!['background', 'pseudo'].includes(section.dataset.marpitAdvancedBackground)) [...section.children].forEach(walk)
  })
  return items
}
