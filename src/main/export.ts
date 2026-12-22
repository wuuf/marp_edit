import { BrowserWindow, session } from 'electron'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import PptxGenJS from 'pptxgenjs'
import type { ExportRequest } from '../shared/types'
import { buildPage, type PageKind } from './page'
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

const slideImages = async (
  request: ExportRequest, html: string, format: 'png' | 'jpeg', onSlide: (i: number, base64: string) => Promise<void>
): Promise<void> => {
  const { width, height, html: slides } = request.render
  await withPage(html, { width, height }, async (win) => {
    const cdp = win.webContents.debugger
    cdp.attach('1.3')
    // 1.5 turns the usual 1280 x 720 slide into Full HD.
    await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: false })
    for (let i = 0; i < slides.length; i++) {
      const { data } = await cdp.sendCommand('Page.captureScreenshot', {
        format,
        ...(format === 'jpeg' ? { quality: 92 } : {}),
        captureBeyondViewport: true,
        clip: { x: 0, y: i * height, width, height, scale: 1 }
      })
      await onSlide(i, data)
    }
  })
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
    const Pptx = ((PptxGenJS as unknown as { default?: typeof PptxGenJS }).default ?? PptxGenJS) as typeof PptxGenJS
    const pptx = new Pptx()
    const [w, h] = [render.width / 96, render.height / 96]
    pptx.defineLayout({ name: 'MARP', width: w, height: h })
    pptx.layout = 'MARP'
    pptx.title = title
    await slideImages(request, html, 'png', async (i, data) => {
      const slide = pptx.addSlide()
      slide.addImage({ data: `data:image/png;base64,${data}`, x: 0, y: 0, w, h, altText: `Folie ${i + 1}` })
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
