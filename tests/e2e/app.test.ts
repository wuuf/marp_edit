/** Drives the real application. Needs `npm run build` first; on Linux without a display run it through xvfb-run. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { _electron, type ElectronApplication, type FrameLocator, type Page } from 'playwright-core'
import { toPosix } from '../../src/shared/paths'
import { afterAll, beforeAll, expect, it } from 'vitest'

const root = join(import.meta.dirname, '../..')
const work = mkdtempSync(join(tmpdir(), 'marp-e2e-'))
const project = join(work, 'Projekt ä')
const shots = process.env.SHOTS
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8Dwn4EIwDiqkL4KAcT9GO0U4BxoAAAAAElFTkSuQmCC', 'base64')

let app: ElectronApplication
let page: Page
let preview: FrameLocator

const launch = async (...args: string[]) => {
  app = await _electron.launch({
    // Set MARP_EDITOR_APP to test a packaged app instead of the build in out/.
    ...(process.env.MARP_EDITOR_APP ? { executablePath: process.env.MARP_EDITOR_APP } : {}),
    args: [...(process.env.MARP_EDITOR_APP ? [] : [root]), ...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...args],
    env: { ...process.env, NODE_OPTIONS: '', MARP_EDITOR_USER_DATA: join(work, 'data') } as Record<string, string>
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => console.error('PAGE ERROR', error))
  page.on('console', (entry) => ['error', 'warning'].includes(entry.type()) && console.error('CONSOLE', entry.text()))
  await page.locator('.cm-content').waitFor()
  preview = page.frameLocator('iframe[title="Vorschau"]')
}
const shot = async (name: string, target = page) => {
  if (shots) await target.screenshot({ path: join(shots, `${name}.png`) })
}
const text = () => page.evaluate(() => (document.querySelector('.cm-content') as unknown as { cmTile: { view: { state: { doc: string } } } }).cmTile.view.state.doc.toString())
const setText = async (value: string) => {
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.locator('.cm-content').fill(value)
}
const menu = (command: string) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html'))!.webContents.send('menu', name), command)
const answer = (kind: 'save' | 'open' | 'ask', value: string | number) =>
  app.evaluate(({ dialog }, [k, v]) => {
    if (k === 'save') dialog.showSaveDialog = (async () => ({ canceled: false, filePath: v })) as never
    if (k === 'open') dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [v] })) as never
    if (k === 'ask') dialog.showMessageBox = (async () => ({ response: v })) as never
  }, [kind, value] as const)
const until = async (check: () => unknown, what = 'condition') => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Timeout: ${what}`)
}
const exportAs = async (label: string, target: string, choice?: string) => {
  await answer('save', target)
  await answer('open', target)
  await menu('export')
  await page.getByRole('radio', { name: label }).check()
  if (choice) await page.locator('dialog select').selectOption(choice)
  await page.getByRole('button', { name: 'Exportieren …' }).click()
  await until(async () => {
    const toasts = await page.locator('.toasts').innerText()
    if (toasts.includes('fehlgeschlagen')) throw new Error(`${label}: ${toasts}`)
    return !(await page.locator('dialog[open]').count())
  }, `Export ${label}`)
}

beforeAll(async () => {
  mkdirSync(join(project, 'themes'), { recursive: true })
  writeFileSync(join(project, 'bild 1.png'), PNG)
  writeFileSync(join(project, 'themes', 'schule.css'), "/* @theme schule */\n@import 'default';\nsection { background: rgb(1, 2, 3); }")
  writeFileSync(join(project, 'notiz.md'), '# Notiz\r\n\r\n- [ ] Aufgabe\r\n')
  await launch()
})
afterAll(async () => {
  await app?.evaluate(({ app }) => app.exit()).catch(() => {})
  await app?.close().catch(() => {})
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch (error) {
    // Windows may keep files of a finished app locked for a while. A leftover temp folder is no test failure.
    console.warn('Temporärer Ordner bleibt liegen:', error)
  }
})

it('starts with a three-slide presentation', async () => {
  await until(async () => (await preview.locator('.slide').count()) === 3, 'preview')
  await until(async () => (await page.frameLocator('iframe[title="Folienübersicht"]').locator('.slide').count()) === 3, 'thumbnails')
  await shot('start')
})

it('offers the about box and a link to GitHub', async () => {
  const labels = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.flatMap((item) => item.submenu?.items.map((entry) => entry.label) ?? []))
  expect(labels).toEqual(expect.arrayContaining(['Über Marp Editor', 'Marp Editor auf GitHub']))
  await app.evaluate(({ Menu, shell }) => {
    shell.openExternal = (async (url: string) => void ((globalThis as unknown as { opened: string }).opened = url)) as never
    Menu.getApplicationMenu()!.items.flatMap((item) => item.submenu?.items ?? []).find((entry) => entry.label === 'Marp Editor auf GitHub')!.click()
  })
  expect(await app.evaluate(() => (globalThis as unknown as { opened: string }).opened)).toBe('https://github.com/wuuf/marp_edit')
})

it('saves, also with images copied to assets', async () => {
  await answer('save', join(project, 'vortrag'))
  await menu('save')
  await until(() => existsSync(join(project, 'vortrag.md')), 'saved file')
  await answer('open', join(project, 'bild 1.png'))
  await page.locator('.cm-content').press('ControlOrMeta+End')
  await menu('image')
  await until(async () => (await text()).includes('![](assets/bild-1.png)'), 'image link')
  expect(readFileSync(join(project, 'assets/bild-1.png')).equals(PNG)).toBe(true)
  await until(() => preview.locator('.slide img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth === 10).catch(() => false), 'image in preview')
})

it('accepts dropped images', async () => {
  await page.evaluate((bytes) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], 'neu.png', { type: 'image/png' }))
    const target = document.querySelector('.cm-content')!
    const box = target.getBoundingClientRect()
    target.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true, clientX: box.left + 60, clientY: box.top + 200 }))
  }, [...PNG, 0])
  await until(async () => (await text()).includes('![](assets/neu.png)'), 'dropped image')
  expect(existsSync(join(project, 'assets/neu.png'))).toBe(true)
  await page.locator('.cm-content').press('ControlOrMeta+z')
  expect(await text()).not.toContain('neu.png')
})

const DECK = `---
marp: true
theme: gaia
paginate: true
---

# Eins

<!-- Notiz „Ü“ eins -->

![bg right](assets/bild-1.png)

---

# Zwei

* a
* b

$$ E = mc^2 $$

---

# Drei

\`\`\`python
def f(x): return "ok"
\`\`\`

![](https://127.0.0.1:9/x.png)
`

it('follows cursor, clicks and scrolling', async () => {
  await setText(DECK)
  await until(async () => (await preview.locator('h1').allInnerTexts()).join() === 'Eins,Zwei,Drei', 'rendered deck')
  await page.locator('.cm-content').press('ControlOrMeta+End')
  await until(async () => (await preview.locator('.slide.active h1').innerText()) === 'Drei', 'active slide')
  await until(() => preview.locator('.slide.active').evaluate((s) => s.getBoundingClientRect().top < innerHeight), 'scrolled')
  await page.frameLocator('iframe[title="Folienübersicht"]').locator('.slide').nth(1).click()
  await until(async () => (await preview.locator('.slide.active h1').innerText()) === 'Zwei', 'thumbnail click')
  await until(async () => (await page.locator('.cm-activeLine').innerText()) === '# Zwei', 'cursor on slide')
  await shot('deck')
  // Scrolling by hand moves the other side along.
  await preview.locator('.slide.active').hover()
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -300)
  await until(async () => (await preview.locator('.slide.active h1').innerText()) === 'Eins', 'preview scrolled')
  await until(async () => (await page.locator('.status').innerText()).includes('Folie 1 von 3'), 'status after scrolling')
})

it('sets directives in the panel', async () => {
  await menu('toggle-panel')
  await page.getByLabel('Theme', { exact: true }).selectOption('schule')
  await until(async () => (await text()).includes('theme: schule'), 'theme')
  await until(async () => (await preview.locator('section').first().evaluate((e) => getComputedStyle(e).backgroundColor)) === 'rgb(1, 2, 3)', 'custom theme')
  await page.getByLabel('Theme', { exact: true }).selectOption('gaia')
  await page.getByLabel('Fußzeile').fill('Kurs: 10b')
  await page.getByLabel('Fußzeile').press('Tab')
  await until(async () => (await preview.locator('footer').first().innerText().catch(() => '')) === 'Kurs: 10b', 'footer')
  await page.getByRole('radio', { name: 'Nur Folie 2' }).click()
  await page.getByLabel('Titelfolie (lead)').check()
  await until(async () => /---\n\n<!-- _class: lead -->\n# Zwei/.test(await text()), 'slide class')
  await shot('panel')
  await menu('toggle-panel')
})

it('reorders slides by dragging', async () => {
  const slides = page.frameLocator('iframe[title="Folienübersicht"]').locator('.slide')
  const [a, b] = [(await slides.nth(0).boundingBox())!, (await slides.nth(2).boundingBox())!]
  await page.mouse.move(a.x + 50, a.y + 30)
  await page.mouse.down()
  await page.mouse.move(b.x + 50, b.y + b.height - 5, { steps: 8 })
  await page.mouse.up()
  await until(async () => (await preview.locator('h1').allInnerTexts()).join() === 'Zwei,Drei,Eins', 'new order')
  await page.locator('.cm-content').press('ControlOrMeta+z')
  await until(async () => (await preview.locator('h1').allInnerTexts()).join() === 'Eins,Zwei,Drei', 'undo')
})

it('exports every format', async () => {
  const pdf = join(work, 'a.pdf')
  await exportAs('PDF', pdf, 'comments')
  const doc = await PDFDocument.load(readFileSync(pdf))
  expect(doc.getPageCount()).toBe(3)
  expect(doc.getPage(0).getSize().width / doc.getPage(0).getSize().height).toBeCloseTo(16 / 9, 2)
  const note = doc.getPage(0).node.Annots()!.lookup(0, PDFDict)
  expect(note.lookup(PDFName.of('Contents'))!.toString()).toMatch(/^<FEFF/i)

  await exportAs('PDF', join(work, 'handout.pdf'), 'pages')
  expect((await PDFDocument.load(readFileSync(join(work, 'handout.pdf')))).getPageCount()).toBe(3)

  await exportAs('PowerPoint', join(work, 'bilder.pptx'), 'images')
  const pictures = await JSZip.loadAsync(readFileSync(join(work, 'bilder.pptx')))
  expect(pictures.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(3)
  expect(pictures.file(/^ppt\/media\/.+\.png$/)).toHaveLength(3)
  expect(await pictures.file('ppt/notesSlides/notesSlide1.xml')!.async('string')).toContain('Notiz „Ü“ eins')

  await exportAs('PowerPoint', join(work, 'a.pptx'), 'editable')
  const deck = await JSZip.loadAsync(readFileSync(join(work, 'a.pptx')))
  const slides = await Promise.all([1, 2, 3].map((n) => deck.file(`ppt/slides/slide${n}.xml`)!.async('string')))
  const words = slides.map((xml) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]))
  expect(words[0]).toEqual(['Eins', 'Kurs: 10b'])
  expect(words[1]).toEqual(['Zwei', 'a', 'b', 'Kurs: 10b'])
  expect(words[2].join('')).toContain('def f(x): return "ok"'.replace(/"/g, '&quot;'))
  expect(slides[1].match(/<a:buChar char="•"/g)).toHaveLength(2)
  expect(await deck.file('ppt/notesSlides/notesSlide1.xml')!.async('string')).toContain('Notiz „Ü“ eins')

  await exportAs('HTML', join(work, 'a.html'))
  const html = readFileSync(join(work, 'a.html'), 'utf8')
  expect(html).not.toContain('marpedit://')
  expect(html).not.toContain('assets/bild-1.png')

  await exportAs('PNG-Bilder', work)
  await exportAs('JPEG-Bilder', work)
  const images = readdirSync(join(work, 'vortrag-Folien'))
  expect(images.sort()).toEqual(['Folie-01.jpg', 'Folie-01.png', 'Folie-02.jpg', 'Folie-02.png', 'Folie-03.jpg', 'Folie-03.png'])
  const png = readFileSync(join(work, 'vortrag-Folien/Folie-01.png'))
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1920, 1080])
  if (shots) execFileSync('cp', ['-r', pdf, join(work, 'handout.pdf'), join(work, 'a.pptx'), join(work, 'a.html'), join(work, 'vortrag-Folien'), shots])
}, 180_000)

it('keeps the export dialog open when it is reopened at once', async () => {
  await menu('export')
  const dialog = page.locator('dialog[open]')
  await dialog.waitFor()
  // The event for closing arrives late, when the dialog is already open again.
  await dialog.evaluate(async (element: HTMLDialogElement) => {
    element.close()
    element.showModal()
    await new Promise((resolve) => setTimeout(resolve, 200))
  })
  expect(await dialog.count()).toBe(1)
  await page.keyboard.press('Escape')
  await until(async () => (await dialog.count()) === 0, 'closed dialog')
})

it('presents with a presenter view', async () => {
  await page.frameLocator('iframe[title="Folienübersicht"]').locator('.slide').nth(1).click()
  await until(async () => (await preview.locator('.slide.active h1').innerText()) === 'Zwei', 'second slide')
  await menu('present-notes')
  await until(() => app.windows().length === 3, 'two more windows')
  const windows = await Promise.all(app.windows().map(async (w) => [await w.evaluate(() => location.search), w] as const))
  const audience = windows.find(([search]) => search.includes('audience'))![1]
  const presenter = windows.find(([search]) => search.includes('presenter'))![1]
  const slide = audience.frameLocator('iframe')
  await until(async () => (await slide.locator('.slide.active h1').innerText().catch(() => '')) === 'Zwei', 'audience slide')
  const hidden = () => slide.locator('.slide.active li').evaluateAll((all) => all.filter((e) => getComputedStyle(e).visibility === 'hidden').length)
  await until(async () => (await hidden()) === 2, 'list items hidden')
  await presenter.keyboard.press('ArrowRight')
  await until(async () => (await hidden()) === 1, 'first item shown')
  await presenter.getByRole('button', { name: 'Zurück', exact: true }).click()
  await presenter.keyboard.press('Home')
  await until(async () => (await presenter.locator('.text').innerText()) === 'Notiz „Ü“ eins', 'notes')
  await until(async () => (await slide.locator('.slide.active h1').innerText()) === 'Eins', 'first slide')
  await new Promise((resolve) => setTimeout(resolve, 500))
  await shot('presenter', presenter)
  await shot('audience', audience)
  await presenter.keyboard.press('Escape').catch(() => {})
  await until(() => app.windows().length === 1, 'closed')
})

it('shows plain Markdown as a document and keeps line endings', async () => {
  await app.evaluate(({ BrowserWindow }, path) => BrowserWindow.getAllWindows()[0].webContents.send('open-files', [path]), toPosix(join(project, 'notiz.md')))
  await until(async () => (await preview.locator('main.document h1').innerText().catch(() => '')) === 'Notiz', 'document preview')
  await page.locator('.cm-content').press('ControlOrMeta+End')
  await page.keyboard.type('mehr')
  await menu('save')
  await until(() => readFileSync(join(project, 'notiz.md'), 'utf8') === '# Notiz\r\n\r\n- [ ] Aufgabe\r\nmehr', 'CRLF kept')
  await menu('toggle-files')
  await page.getByRole('button', { name: 'themes' }).waitFor()
  await shot('files')
})

it('notices changes made by other programs', async () => {
  const path = join(project, 'notiz.md')
  const focus = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('focus'))
  writeFileSync(path, '# Extern\n')
  utimesSync(path, new Date(), new Date(Date.now() + 5000))
  await focus()
  await until(async () => (await text()) === '# Extern\n', 'reloaded')
  await page.locator('.cm-content').press('ControlOrMeta+End')
  await page.keyboard.type('hier')
  writeFileSync(path, '# Nochmal\n')
  utimesSync(path, new Date(), new Date(Date.now() + 9000))
  await answer('ask', 2)
  await menu('save')
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(readFileSync(path, 'utf8')).toBe('# Nochmal\n')
  await answer('ask', 0)
  await menu('save')
  await until(() => readFileSync(path, 'utf8') === '# Extern\nhier', 'overwritten')
})

it('does not run scripts from documents', async () => {
  await setText('# x\n\n<script>document.title="böse"</script>\n<img src="x" onerror="document.body.dataset.evil=1">\n<a href="https://127.0.0.1:9/">weg</a>')
  await until(async () => (await preview.locator('a').count()) === 1, 'rendered')
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(await preview.locator('body').evaluate((body) => [document.title, body.dataset.evil])).toEqual(['Vorschau', undefined])
})

it('restores unsaved text after a crash', async () => {
  await setText('# Nicht gespeichert')
  await menu('new')
  await page.locator('.cm-content').press('ControlOrMeta+End')
  await page.keyboard.type('Entwurf 123')
  await new Promise((resolve) => setTimeout(resolve, 900))
  // On Windows app.process() is only the shell around the app, so the app is asked for its own process id.
  process.kill(await app.evaluate(() => process.pid), 'SIGKILL')
  await new Promise((resolve) => setTimeout(resolve, 2000))
  await launch()
  expect(await text()).toContain('Entwurf 123')
  await page.getByText('wiederhergestellt').waitFor()
  await page.getByRole('tab', { name: 'notiz.md' }).click()
  expect(await text()).toBe('# Nicht gespeichert')
  expect(statSync(join(project, 'notiz.md')).size).toBeLessThan(20)
})

it('asks before quitting with unsaved changes', async () => {
  await answer('ask', 2)
  await app.evaluate(({ app }) => app.quit()).catch(() => {})
  await new Promise((resolve) => setTimeout(resolve, 600))
  expect(await page.evaluate(() => document.visibilityState)).toBeTruthy()
  await answer('ask', 1)
  const closed = app.waitForEvent('close')
  await app.evaluate(({ app }) => app.quit()).catch(() => {})
  await closed
  await launch()
  await until(async () => (await page.getByRole('tab', { name: 'vortrag.md' }).count()) === 1, 'session')
  expect(await page.getByText('wiederhergestellt').count()).toBe(0)
})

it('shows HTML tags as short labels', async () => {
  const source = '---\nmarp: true\n---\n\n## Vergleich\n\n<style scoped>\n.columns { display: grid; grid-template-columns: 1fr 1fr; gap: 2rem; }\n</style>\n\n<div class="columns">\n<div>\n\n### Vorher\n\n- Viele Tags\n- Wenig Überblick\n\n</div>\n<div style="background: #eef; padding: 1rem">\n\n### Nachher\n\nMit <span style="color: red">Etiketten</span> und H<sub>2</sub>O<br>\n\n</div>\n</div>\n\nEnde'
  await setText(source)
  const chips = page.locator('.cm-tag-chip')
  await until(async () => (await chips.count()) === 9, 'labels')
  expect(await chips.first().innerText()).toContain('CSS')
  await shot('html')
  await chips.filter({ hasText: /^columns/ }).click()
  await until(async () => (await page.locator('.cm-activeLine').innerText()) === '<div class="columns">', 'code on the line with the cursor')
  await shot('html-cursor')
  await menu('toggle-html')
  await until(async () => (await chips.count()) === 0, 'full code')
  await shot('html-off')
  await menu('toggle-html')
  await until(async () => (await chips.count()) === 8, 'labels again')
  expect(await text()).toBe(source)
})

it('draws Mermaid diagrams and edits them as a picture', async () => {
  await setText('---\nmarp: true\n---\n\n# Ablauf\n\n')
  await page.locator('.cm-content').press('ControlOrMeta+End')
  await menu('diagram')
  const editor = page.getByRole('dialog', { name: 'Diagramm bearbeiten' })
  await until(async () => (await editor.locator('.cards img').count()) === 9, 'templates')
  await shot('diagram-templates')
  await editor.getByRole('button', { name: 'Flussdiagramm' }).click()
  await editor.locator('.node[data-id="C"]').click()
  await editor.getByLabel('Text').fill('Direkt loslegen')
  await editor.getByRole('button', { name: 'Mint' }).click()
  await until(async () => (await editor.locator('.node[data-id="C"]').innerHTML()).includes('#d3f3e7'), 'colour')
  await shot('diagram-node')
  // The plus adds a box, whose text can be typed at once.
  await editor.locator('.handle').nth(1).click()
  await editor.locator('.inline').fill('Feiern')
  await editor.locator('.inline').press('Enter')
  await until(async () => (await editor.locator('.node[data-id="F"]').textContent())?.includes('Feiern'), 'new box')
  // Pulling it to another box connects the two.
  const from = (await editor.locator('.handle').nth(2).boundingBox())!
  const to = (await editor.locator('.node[data-id="E"]').boundingBox())!
  await page.mouse.move(from.x + 11, from.y + 11)
  await page.mouse.down()
  await page.mouse.move(to.x + 5, to.y + 5, { steps: 4 })
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 })
  await shot('diagram-pull')
  await page.mouse.up()
  await editor.getByLabel('Beschriftung').fill('danach')
  await until(async () => (await editor.locator('.edgeLabel').allTextContents()).includes('danach'), 'label')
  await editor.getByRole('button', { name: 'Code' }).click()
  await shot('diagram-edge')
  await editor.getByRole('button', { name: 'Einfügen' }).click()
  const code = await text()
  for (const part of ['```mermaid\nflowchart TD\n', 'C["Direkt loslegen"]'.replaceAll('"', ''), 'C --> F[Feiern]', 'F -->|danach| E', 'style C fill:#d3f3e7']) expect(code).toContain(part)
  const picture = preview.locator('.diagram img')
  await until(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth > 100), 'picture on the slide')
  await shot('diagram-slide')
  // From the preview into the editor and back.
  await picture.dblclick()
  await editor.locator('.node[data-id="F"]').click()
  await page.keyboard.press('Delete')
  await page.keyboard.press('ControlOrMeta+z')
  await until(async () => (await editor.locator('.node').count()) === 6, 'undone')
  await editor.locator('.node[data-id="F"]').click()
  await page.keyboard.press('Delete')
  await editor.getByRole('button', { name: 'Übernehmen' }).click()
  expect(await text()).not.toContain('Feiern')
  expect(await text()).toContain('# Ablauf')
  // Other kinds: click a text.
  await setText('---\nmarp: true\n---\n\n```mermaid\nsequenceDiagram\n  participant K as Kundin\n  K->>Shop: Bestellen\n```\n')
  await page.locator('.cm-diagram-button').click()
  await editor.locator('text', { hasText: 'Kundin' }).first().click()
  await editor.locator('.inline').fill('Gast')
  await shot('diagram-text')
  await editor.locator('.inline').press('Enter')
  await until(async () => (await editor.locator('text', { hasText: 'Gast' }).count()) > 0, 'changed text')
  await editor.getByRole('button', { name: 'Übernehmen' }).click()
  expect(await text()).toContain('participant K as Gast')
  await until(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth > 100), 'sequence on the slide')
  const zip = await (async () => {
    const pptx = join(work, 'diagramm.pptx')
    await exportAs('PowerPoint', pptx)
    return JSZip.loadAsync(readFileSync(pptx))
  })()
  expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('descr="Diagramm"')
  await exportAs('PDF', join(work, 'diagramm.pdf'))
  await exportAs('HTML', join(work, 'diagramm.html'))
  expect(readFileSync(join(work, 'diagramm.html'), 'utf8')).toContain('data:image/svg+xml;base64,')
})

it('stays responsive with 80 slides', async () => {
  const deck = '---\nmarp: true\n---\n' + Array.from({ length: 80 }, (_, i) => `\n# Folie ${i + 1}\n\n<div class="box">\n\n- Punkt $x^${i}$\n\n\`\`\`js\nconst a = ${i}\n\`\`\`\n\n</div>\n`).join('\n---\n')
  // Put in at once like a paste. Typing it in as `fill` does takes very long on slow machines.
  await page.evaluate((insert) => {
    const { view } = (document.querySelector('.cm-content') as unknown as { cmTile: { view: { dispatch(spec: object): void; state: { doc: { length: number } } } } }).cmTile
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert } })
  }, deck)
  await until(async () => (await preview.locator('.slide').count()) === 80, '80 slides')
  await page.locator('.cm-content').press('ControlOrMeta+End')
  const delays = await page.evaluate(async () => {
    const view = (document.querySelector('.cm-content') as unknown as { cmTile: { view: { dispatch(spec: object): void; state: { doc: { length: number } } } } }).cmTile.view
    const all: { work: number; frame: number }[] = []
    for (let i = 0; i < 60; i++) {
      const start = performance.now()
      view.dispatch({ changes: { from: view.state.doc.length, insert: 'x' } })
      const work = performance.now() - start
      await new Promise((resolve) => requestAnimationFrame(resolve))
      all.push({ work, frame: performance.now() - start })
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    return all
  })
  const sorted = (key: 'work' | 'frame') => delays.map((delay) => delay[key]).sort((a, b) => a - b)
  const [work, frame] = [sorted('work'), sorted('frame')]
  console.info(`Verzögerung beim Tippen: üblich ${frame[30].toFixed(0)} ms, 95 % unter ${frame[56].toFixed(0)} ms, höchstens ${frame[59].toFixed(0)} ms; eigene Arbeit üblich ${work[30].toFixed(1)} ms, höchstens ${work[59].toFixed(1)} ms`)
  // Not the single worst one: a virtual machine without a graphics card pauses now and then on its own.
  // GitHub's Intel Macs are so loaded that their times say nothing about the app, so there they are only reported.
  if (process.platform === 'darwin' && process.arch === 'x64') return
  expect(frame[30]).toBeLessThan(50)
  expect(frame[56]).toBeLessThan(150)
})
