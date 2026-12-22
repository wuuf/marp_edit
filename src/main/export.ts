import { BrowserWindow, session } from 'electron'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import PptxGenJS from 'pptxgenjs'
import JSZip from 'jszip'
import type { ExportRequest } from '../shared/types'
import { buildPage, type PageKind } from './page'
import { addShapes, type SlideItem } from './pptx-xml'
import extractSlide from './pptx-extract.js?raw'
import { disableSpellcheck } from './windows'

/** Loads a finished page in an invisible window and hands it over once fonts and images are there. */
const withPage = async <T>(html: string, size: { width: number; height: number }, use: (win: BrowserWindow) => Promise<T>): Promise<T> => {
  const dir = await mkdtemp(join(tmpdir(), 'marp-editor-'))
  const exportSession = session.fromPartition('export')
  disableSpellcheck(exportSession)
  const win = new BrowserWindow({
    show: false,
    useContentSize: true,
    ...size,
    webPreferences: { offscreen: true, sandbox: true, spellcheck: false, session: exportSession }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  try {
    const file = join(dir, 'page.html')
    await writeFile(file, html)
    // Unreachable remote images must not hold up the export forever.
    await Promise.race([win.loadFile(file), new Promise((resolve) => setTimeout(resolve, 20_000))])
    await win.webContents.executeJavaScript(
      `Promise.race([
        Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => {}))]),
        new Promise((r) => setTimeout(r, 10000))
      ]).then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))`
    )
    return await use(win)
  } finally {
    win.destroy()
    await rm(dir, { recursive: true, force: true })
  }
}

type Capture = (clip: { x: number; y: number; width: number; height: number }, format?: 'png' | 'jpeg') => Promise<string>

/** Opens the slides stacked below each other and offers sharp screenshots of any part of them. */
const withSlides = (request: ExportRequest, html: string, use: (capture: Capture, win: BrowserWindow) => Promise<void>): Promise<void> => {
  const { width, height } = request.render
  return withPage(html, { width, height }, async (win) => {
    const cdp = win.webContents.debugger
    cdp.attach('1.3')
    // 1.5 turns the usual 1280 x 720 slide into Full HD.
    await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: false })
    await use(async (clip, format = 'png') => {
      const { data } = await cdp.sendCommand('Page.captureScreenshot', {
        format, ...(format === 'jpeg' ? { quality: 92 } : {}), captureBeyondViewport: true, clip: { ...clip, scale: 1 }
      })
      return data
    }, win)
  })
}

const slideImages = (
  request: ExportRequest, html: string, format: 'png' | 'jpeg', onSlide: (i: number, base64: string) => Promise<void>
): Promise<void> =>
  withSlides(request, html, async (capture) => {
    const { width, height, html: slides } = request.render
    for (let i = 0; i < slides.length; i++) await onSlide(i, await capture({ x: 0, y: i * height, width, height }, format))
  })

const HIDE_CSS = `
/* While one part is photographed, everything else is invisible. */
html.single, html.single body { background: transparent !important; }
html.single * { visibility: hidden !important; }
html.single .photo, html.single .photo * { visibility: visible !important; }
/* Text turns transparent instead of invisible, so that lines and boxes around it stay in the backdrop. */
html.backdrop [data-pptx="text"], html.backdrop [data-pptx="text"] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; }
html.backdrop [data-pptx="chip"] { background: transparent !important; border-color: transparent !important; box-shadow: none !important; }
html.backdrop [data-pptx="hide"], html.backdrop [data-pptx="hide"] *, html.backdrop [data-pptx^="picture"], html.backdrop [data-pptx^="picture"] * { visibility: hidden !important; }`

const pptxOf = (request: ExportRequest): PptxGenJS => {
  const Pptx = ((PptxGenJS as unknown as { default?: typeof PptxGenJS }).default ?? PptxGenJS) as typeof PptxGenJS
  const pptx = new Pptx()
  pptx.defineLayout({ name: 'MARP', width: request.render.width / 96, height: request.render.height / 96 })
  pptx.layout = 'MARP'
  pptx.title = request.title
  return pptx
}
const png = (base64: string) => `data:image/png;base64,${base64}`

/**
 * Text, lists, tables and images become real PowerPoint objects. What has no counterpart there stays a picture:
 * formulas as separate ones, decoration of the theme as the background of the slide.
 */
const editablePptx = async (request: ExportRequest, html: string): Promise<Buffer> => {
  const { width, height, html: slides, notes } = request.render
  const pptx = pptxOf(request)
  const all: SlideItem[][] = []
  await withSlides(request, html, async (capture, win) => {
    const run = <T>(code: string) => win.webContents.executeJavaScript(code) as Promise<T>
    const cdp = win.webContents.debugger
    await run(`document.head.appendChild(document.createElement('style')).textContent = ${JSON.stringify(HIDE_CSS)}; 0`)
    for (let i = 0; i < slides.length; i++) {
      const items = await run<SlideItem[]>(`(${extractSlide.trim()})(${i}, ${height})`)
      const slide = pptx.addSlide()
      const inches = (item: SlideItem) => ({ x: item.x / 96, y: item.y / 96, w: item.w / 96, h: item.h / 96 })
      const pictures = new Map<SlideItem, string>()
      await cdp.sendCommand('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
      for (const item of items) {
        if (item.type !== 'picture') continue
        await run(`document.querySelectorAll('.slide')[${i}].querySelector('[data-pptx="${item.id}"]').classList.add('photo'); document.documentElement.className = 'single'`)
        pictures.set(item, png(await capture({ x: item.x, y: item.y + i * height, width: item.w, height: item.h })))
        await run(`document.querySelector('.photo').classList.remove('photo')`)
      }
      await cdp.sendCommand('Emulation.setDefaultBackgroundColorOverride', {})
      await run(`document.documentElement.className = 'backdrop'`)
      slide.background = { data: png(await capture({ x: 0, y: i * height, width, height })) }
      await run(`document.documentElement.className = ''`)
      for (const item of items) {
        if (item.type === 'image') slide.addImage({ data: item.data, altText: item.alt, ...inches(item) })
        if (item.type === 'picture') slide.addImage({ data: pictures.get(item)!, altText: item.alt, ...inches(item) })
      }
      if (notes[i]) slide.addNotes(notes[i])
      all.push(items)
    }
  })
  const zip = await JSZip.loadAsync((await pptx.write({ outputType: 'nodebuffer' })) as Buffer)
  for (const [i, items] of all.entries()) {
    const path = `ppt/slides/slide${i + 1}.xml`
    const relsPath = `ppt/slides/_rels/slide${i + 1}.xml.rels`
    const { slide, rels } = addShapes(await zip.file(path)!.async('string'), await zip.file(relsPath)!.async('string'), items)
    zip.file(path, slide)
    zip.file(relsPath, rels)
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

const addComments = async (bytes: Uint8Array, notes: string[]): Promise<Uint8Array> => {
  const pdf = await PDFDocument.load(bytes)
  pdf.getPages().forEach((page, i) => {
    if (!notes[i]) return
    const note = pdf.context.obj({
      Type: 'Annot', Subtype: 'Text', Name: 'Note', Open: false, F: 4,
      Rect: [8, page.getHeight() - 28, 28, page.getHeight() - 8]
    })
    note.set(PDFName.of('Contents'), PDFHexString.fromText(notes[i]))
    page.node.addAnnot(pdf.context.register(note))
  })
  return pdf.save()
}

export const runExport = async (request: ExportRequest, target: string): Promise<string[]> => {
  const { render, format, title, baseDir } = request
  const deck = render.mode === 'slides'
  if (!deck && !['pdf', 'html'].includes(format)) throw new Error('Dieses Format gibt es nur für Präsentationen.')
  if (!render.html.length) throw new Error('Das Dokument ist leer.')

  const kind: PageKind =
    !deck ? 'document' : format === 'html' ? 'deck' : format === 'pdf' && request.pdfNotes === 'pages' ? 'notes' : 'print'
  const { html, missing } = await buildPage(render, kind, title, baseDir)

  if (format === 'html') {
    await writeFile(target, html)
  } else if (format === 'pdf') {
    const pdf = await withPage(html, { width: render.width, height: render.height }, (win) =>
      win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, generateDocumentOutline: true, generateTaggedPDF: true })
    )
    await writeFile(target, deck && request.pdfNotes === 'comments' ? await addComments(pdf, render.notes) : pdf)
  } else if (format === 'pptx') {
    if (request.pptxMode === 'editable') {
      await writeFile(target, await editablePptx(request, html))
      return missing
    }
    const pptx = pptxOf(request)
    const [w, h] = [render.width / 96, render.height / 96]
    await slideImages(request, html, 'png', async (i, data) => {
      const slide = pptx.addSlide()
      slide.addImage({ data: png(data), x: 0, y: 0, w, h, altText: `Folie ${i + 1}` })
      if (render.notes[i]) slide.addNotes(render.notes[i])
    })
    await writeFile(target, (await pptx.write({ outputType: 'nodebuffer' })) as Buffer)
  } else {
    await mkdir(target, { recursive: true })
    const digits = Math.max(2, String(render.html.length).length)
    await slideImages(request, html, format, (i, data) =>
      writeFile(join(target, `Folie-${String(i + 1).padStart(digits, '0')}.${format === 'jpeg' ? 'jpg' : 'png'}`), Buffer.from(data, 'base64'))
    )
  }
  return missing
}
