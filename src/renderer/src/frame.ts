/**
 * Runs inside a sandboxed frame without access to the app. Documents can contain any HTML,
 * so this page only draws what it is sent and reports clicks back as messages.
 */
import { browser } from '@marp-team/marp-core/browser'
import type { FrameMode, FromFrame, ToFrame } from './lib/frame-protocol'

const BASE_CSS = `
html, body { margin: 0; height: 100%; }
html { scrollbar-width: thin; scrollbar-color: #8889 transparent; }
body { background: var(--back); --line: #0002; overflow-anchor: none; }
.dark body { --line: #fff2; }
.preview .diagram, .document .diagram { cursor: pointer; border-radius: 8px; }
.preview .diagram:hover, .document .diagram:hover { outline: 3px solid var(--mark); outline-offset: 6px; }
body.document-mode { background: #fff; } .dark body.document-mode { background: #1b1d21; }
.slide { position: relative; content-visibility: auto; }
.slide > .marpit, .slide svg[data-marpit-svg] { display: block; width: 100%; height: 100%; }
.preview .slide { width: min(calc(100% - 32px), 1100px); aspect-ratio: var(--ratio); margin: 16px auto; border-radius: 8px; overflow: hidden; box-shadow: 0 0 0 1px var(--line), 0 4px 16px #0002; cursor: pointer; }
.preview .slide.active { box-shadow: 0 0 0 3px var(--mark), 0 6px 20px #0003; }
.thumbs .slide { box-sizing: border-box; margin: 10px 14px 10px 32px; aspect-ratio: var(--ratio); border-radius: 7px; box-shadow: 0 0 0 1px var(--line), 0 2px 6px #0001; cursor: pointer; content-visibility: visible; }
.thumbs .slide > .marpit { border-radius: 7px; overflow: hidden; pointer-events: none; content-visibility: auto; }
.thumbs .slide::before { content: attr(data-number); position: absolute; right: calc(100% + 8px); top: 0; font: 600 11px system-ui, sans-serif; color: var(--label); }
.thumbs .slide.active { box-shadow: 0 0 0 3px var(--mark); }
.thumbs .slide.dragging { opacity: .4; }
.thumbs .slide.before::after, .thumbs .slide.after::after { content: ''; position: absolute; left: 0; right: 0; height: 3px; border-radius: 2px; background: var(--mark); }
.thumbs .slide.before::after { top: -7px; } .thumbs .slide.after::after { bottom: -7px; }
body.single { background: #000; overflow: hidden; }
.single .slide { position: fixed; inset: 0; visibility: hidden; content-visibility: visible; } .single .slide.active { visibility: visible; }
`

const baseTag = document.head.appendChild(document.createElement('base'))
const contentStyle = document.head.appendChild(document.createElement('style'))
document.head.appendChild(document.createElement('style')).textContent = BASE_CSS
const root = document.body
browser(document)

const send = (message: FromFrame) => parent.postMessage(message, '*')

let mode: FrameMode = 'preview'
let shown: string[] = []
let active = 0
/**
 * Only scrolling done by hand moves the editor along. Without this distinction, editor and preview
 * would keep pushing each other around on a slow computer. The time is renewed while the scrolling goes on.
 */
let handUntil = 0
const byHand = () => (handUntil = performance.now() + 400)
for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) addEventListener(type, byHand, { capture: true, passive: true })

const slides = () => root.children as HTMLCollectionOf<HTMLElement>
const indexOf = (target: EventTarget | null) => {
  const slide = (target as Element | null)?.closest?.('.slide')
  return slide ? [...slides()].indexOf(slide as HTMLElement) : -1
}

const drawSlides = (html: string[]): void => {
  while (slides().length > html.length) root.lastElementChild!.remove()
  html.forEach((source, i) => {
    let slide = slides()[i]
    if (!slide) {
      slide = root.appendChild(document.createElement('div'))
      slide.className = 'slide'
      slide.dataset.number = String(i + 1)
      slide.appendChild(document.createElement('div')).className = 'marpit'
    }
    // Only slides that really changed are drawn again.
    if (shown[i] !== source) slide.firstElementChild!.innerHTML = source
  })
}

const setActive = (index: number, scroll: boolean): void => {
  slides()[active]?.classList.remove('active')
  active = index
  const slide = slides()[index]
  slide?.classList.add('active')
  if (!scroll || !slide || mode === 'single') return
  const box = slide.getBoundingClientRect()
  if (mode === 'thumbs' && box.top >= 0 && box.bottom <= innerHeight) return
  if (mode === 'preview' && Math.abs(box.top - 16) < 2) return
  handUntil = 0
  scrollTo({ top: scrollY + box.top - (mode === 'thumbs' ? (innerHeight - box.height) / 2 : 16) })
}

let isDocument: boolean | null = null
addEventListener('message', (event: MessageEvent<ToFrame>) => {
  if (event.source !== parent) return
  const message = event.data
  switch (message.type) {
    case 'content': {
      mode = message.mode
      if (baseTag.href !== message.base) {
        baseTag.href = message.base
        shown = []
      }
      if (contentStyle.textContent !== message.css) contentStyle.textContent = message.css
      if (isDocument !== message.document) {
        root.replaceChildren()
        shown = []
        isDocument = message.document
      }
      root.className = message.document ? 'document-mode' : mode
      root.style.setProperty('--ratio', String(message.ratio))
      if (message.document) {
        if (shown[0] !== message.html[0]) {
          const main = root.firstElementChild ?? root.appendChild(document.createElement('main'))
          main.className = 'document'
          main.innerHTML = message.html[0]
        }
      } else drawSlides(message.html)
      shown = message.html
      break
    }
    case 'active':
      setActive(message.index, message.scroll)
      break
    case 'line': {
      const blocks = [...document.querySelectorAll<HTMLElement>('[data-line]')]
      const before = blocks.filter((block) => Number(block.dataset.line) <= message.line).at(-1)
      const after = blocks.find((block) => Number(block.dataset.line) > message.line)
      if (!before) return scrollTo({ top: 0 })
      const start = before.getBoundingClientRect().top + scrollY
      const next = after ? after.getBoundingClientRect().top + scrollY : root.scrollHeight
      const [a, b] = [Number(before.dataset.line), after ? Number(after.dataset.line) : Number(before.dataset.line) + 1]
      scrollTo({ top: start + (next - start) * Math.min(1, (message.line - a) / (b - a)) - 24 })
      break
    }
    case 'step':
      setActive(message.index, false)
      slides()[message.index]?.querySelectorAll<HTMLElement>('[data-marpit-fragment]').forEach((element) => {
        element.style.visibility = Number(element.dataset.marpitFragment) > message.step ? 'hidden' : ''
      })
      break
    case 'look':
      document.documentElement.classList.toggle('dark', message.dark)
      for (const name of ['back', 'mark', 'label'] as const) document.documentElement.style.setProperty(`--${name}`, message[name])
  }
})

let scheduled = false
addEventListener('scroll', () => {
  if (mode !== 'preview' || isDocument || performance.now() > handUntil) return
  byHand()
  if (scheduled) return
  scheduled = true
  requestAnimationFrame(() => {
    scheduled = false
    if (!handUntil) return
    // From the top edge at the start to the bottom edge at the end, so that every slide gets its turn.
    const room = document.documentElement.scrollHeight - innerHeight
    const line = room > 0 ? (scrollY / room) * innerHeight : 0
    const index = [...slides()].findIndex((slide) => slide.getBoundingClientRect().bottom >= line)
    if (index >= 0 && index !== active) {
      setActive(index, false)
      send({ type: 'visible', index })
    }
  })
})

addEventListener('click', (event) => {
  const link = (event.target as Element).closest('a')
  if (link) {
    event.preventDefault()
    const href = link.getAttribute('href') ?? link.getAttribute('xlink:href')
    if (href?.startsWith('#')) document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView()
    else if (href) send({ type: 'link', href })
    return
  }
  if (mode === 'single') return send({ type: 'click', left: event.clientX < innerWidth / 3 })
  const index = indexOf(event.target)
  if (index >= 0) send({ type: 'select', index })
})
// The first click can scroll the slide, so the second one may land somewhere else.
let pressed: Element | null = null
addEventListener('mousedown', (event) => {
  if (event.detail < 2) pressed = (event.target as Element).closest('.diagram')
})
addEventListener('dblclick', () => {
  if (mode === 'preview' && pressed) send({ type: 'diagram', index: [...document.querySelectorAll('.diagram')].indexOf(pressed) })
})
addEventListener('submit', (event) => event.preventDefault())
addEventListener('keydown', (event) => {
  if (mode !== 'single' || event.metaKey || event.ctrlKey || event.altKey) return
  event.preventDefault()
  send({ type: 'key', key: event.key })
})

// Reordering thumbnails. Pointer events instead of HTML drag and drop, because slides contain draggable images and links.
let drag: { from: number; y: number; moved: boolean; to: number } | null = null
const clearMarks = () => document.querySelectorAll('.before, .after, .dragging').forEach((slide) => slide.classList.remove('before', 'after', 'dragging'))
addEventListener('pointerdown', (event) => {
  const from = indexOf(event.target)
  if (mode === 'thumbs' && !isDocument && event.button === 0 && from >= 0) {
    drag = { from, y: event.clientY, moved: false, to: from }
    root.setPointerCapture(event.pointerId)
  }
})
addEventListener('pointermove', (event) => {
  if (!drag || (!drag.moved && Math.abs(event.clientY - drag.y) < 6)) return
  drag.moved = true
  clearMarks()
  if (event.clientY < 30) scrollBy(0, -12)
  if (event.clientY > innerHeight - 30) scrollBy(0, 12)
  const all = [...slides()]
  let gap = all.findIndex((slide) => {
    const box = slide.getBoundingClientRect()
    return event.clientY < box.top + box.height / 2
  })
  if (gap < 0) gap = all.length
  all[drag.from]?.classList.add('dragging')
  if (gap < all.length) all[gap].classList.add('before')
  else all[gap - 1].classList.add('after')
  drag.to = gap > drag.from ? gap - 1 : gap
})
addEventListener('pointerup', () => {
  const done = drag
  drag = null
  clearMarks()
  if (!done) return
  // The capture redirects the click to the body, so a plain click is reported here.
  if (!done.moved) send({ type: 'select', index: done.from })
  else if (done.to !== done.from) send({ type: 'move', from: done.from, to: done.to })
})
addEventListener('pointercancel', () => {
  drag = null
  clearMarks()
})
addEventListener('dragstart', (event) => event.preventDefault())
// A file dropped here must not replace the page.
addEventListener('dragover', (event) => event.preventDefault())
addEventListener('drop', (event) => event.preventDefault())

send({ type: 'ready' })
