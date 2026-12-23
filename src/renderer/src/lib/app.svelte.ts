import { EditorSelection, EditorState, type Text } from '@codemirror/state'
import { redo, undo } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import type { ExportFormat, FileNode, MenuCommand, OpenedFile, PdfNotes, PptxMode, RenderResult, Settings, StoredTheme } from '../../../shared/types'
import { basename, dirname, encodePath, extension, fileUrl, IMAGE_EXTENSIONS, MARKDOWN_EXTENSIONS, relativePath, resolveReference } from '../../../shared/paths'
import { createExtensions, showCompactHtml } from './editor'
import { platform } from './platform'
import { renderInWorker } from './renderer'
import { diagramButtons } from './diagram-button'
import { findMermaidBlocks, replaceBlock, type MermaidBlock } from './mermaid'
import * as marp from './slides'

export class Tab {
  readonly id = crypto.randomUUID()
  path = $state<string | null>(null)
  name = $state('')
  dirty = $state(false)
  render = $state.raw<RenderResult | null>(null)
  slide = $state(0)
  /** Changes with every edit, so that the interface can follow the text. */
  version = $state(0)
  state!: EditorState
  scroll: ReturnType<EditorView['scrollSnapshot']> | null = null
  saved!: Text
  mtime?: number
  crlf = false
  bom = false
  /** The file changed on disk while there were unsaved edits here. */
  conflict = $state(false)
  saving: Promise<boolean> | null = null
  autoSaveTimer?: ReturnType<typeof setTimeout>

  get text(): string {
    return this.state.doc.toString()
  }
  get baseDir(): string | null {
    return this.path ? dirname(this.path) : null
  }
  get title(): string {
    return this.name.replace(/\.(md|markdown|txt)$/i, '')
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')

class App {
  settings = $state<Settings>(null!)
  tabs = $state<Tab[]>([])
  current = $state<Tab | null>(null)
  tree = $state.raw<FileNode[]>([])
  toasts = $state<{ id: number; text: string; action?: { label: string; run: () => void } }[]>([])
  exportOpen = $state(false)
  exporting = $state(false)
  /** The diagram that is open in the graphical editor; without a block it is a new one. */
  diagram = $state.raw<{ code: string; block: MermaidBlock | null } | null>(null)
  mac = $state(false)
  dark = $state(matchMedia('(prefers-color-scheme: dark)').matches)
  /** Slide the preview should bring into view, set when the change did not come from the preview itself. */
  reveal = $state({ index: 0, tick: 0 })
  previewLine = $state(0)
  view: EditorView | null = null
  private themes: StoredTheme[] = []
  private presenting = false
  private renderTimer?: ReturnType<typeof setTimeout>
  private sessionTimer?: ReturnType<typeof setTimeout>
  /** Until when scrolling in the editor counts as done by hand, and so moves the preview along. */
  private handUntil = 0
  private untitled = 0
  private toastId = 0

  // ---- Start and session -------------------------------------------------

  async start(): Promise<void> {
    const startup = await platform.startup()
    this.settings = startup.settings
    this.mac = startup.platform === 'darwin'
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (event) => (this.dark = event.matches))

    platform.onMenu((command) => this.run(command))
    platform.onOpenFiles((paths) => this.openPaths(paths))
    platform.onWorkspaceChanged(() => {
      this.refreshTree()
      this.refreshThemes()
    })
    platform.onFocus(() => this.checkDisk())
    platform.onCloseRequest(() => this.closeWindow())

    for (const stored of startup.session?.tabs ?? []) {
      let file: OpenedFile | null = null
      if (stored.path) file = await platform.readFile(stored.path).catch(() => null)
      if (!file && stored.content === undefined) continue
      const tab = this.createTab(stored.content ?? file!.content, file?.content ?? '')
      tab.path = stored.path
      tab.name = stored.name
      tab.crlf = stored.crlf
      tab.bom = stored.bom
      // Keeping the old time stamp makes saving notice changes made on disk in the meantime.
      tab.mtime = stored.content === undefined ? file?.mtime : stored.mtime
      tab.conflict = stored.content !== undefined && !!file && file.mtime !== stored.mtime
      if (!file) tab.dirty = true
      tab.state = tab.state.update({ selection: { anchor: Math.min(stored.cursor, tab.state.doc.length) } }).state
      this.tabs.push(tab)
    }
    if (startup.crashed) this.toast('Ungespeicherte Änderungen wurden wiederhergestellt.')
    this.activate(this.tabs[startup.session?.active ?? 0] ?? this.tabs[0] ?? null)
    if (startup.files.length) await this.openPaths(startup.files)
    if (!this.tabs.length) this.newFile()
    this.refreshTree()
    this.refreshThemes()
  }

  /** Stores open tabs and unsaved text, so that nothing is lost in a crash. */
  private queueSession(): void {
    if (this.sessionTimer) return
    this.sessionTimer = setTimeout(() => this.saveSession(), 500)
  }
  private saveSession(): Promise<void> {
    clearTimeout(this.sessionTimer)
    this.sessionTimer = undefined
    return platform.saveSession({
      active: Math.max(0, this.tabs.indexOf(this.current!)),
      tabs: this.tabs.map((tab) => ({
        path: tab.path, name: tab.name, mtime: tab.mtime, crlf: tab.crlf, bom: tab.bom,
        cursor: tab.state.selection.main.head, content: tab.dirty ? tab.text : undefined
      }))
    }).catch((error) => console.error('Sitzung nicht gesichert:', error))
  }

  toast(text: string, action?: { label: string; run: () => void }): void {
    const id = ++this.toastId
    // Longer messages, such as errors, need more time to read.
    const time = Math.max(action ? 9000 : 5000, text.length * 90)
    this.toasts.push({ id, text, action })
    setTimeout(() => (this.toasts = this.toasts.filter((toast) => toast.id !== id)), time)
  }

  update(patch: Partial<Settings>): void {
    Object.assign(this.settings, patch)
    platform.updateSettings(patch)
  }

  // ---- Tabs and files ----------------------------------------------------

  private createTab(content: string, saved = content): Tab {
    const tab = new Tab()
    const listener = EditorView.updateListener.of((update) => {
      tab.state = update.state
      if (update.docChanged) this.changed(tab)
      if (update.docChanged || update.selectionSet) this.followCursor(tab, update.docChanged)
    })
    tab.state = EditorState.create({ doc: content, extensions: createExtensions([listener, diagramButtons((line) => this.editBlock(line)), EditorView.domEventHandlers({
      scroll: () => this.editorScrolled(),
      paste: (event) => this.dropImages(event.clipboardData, null, event),
      drop: (event, view) => this.dropImages(event.dataTransfer, view.posAtCoords({ x: event.clientX, y: event.clientY }), event)
    })], this.settings.compactHtml) })
    tab.saved = content === saved ? tab.state.doc : tab.state.toText(saved)
    tab.dirty = content !== saved
    return tab
  }

  activate(tab: Tab | null): void {
    if (this.current && this.view && this.current !== tab) this.current.scroll = this.view.scrollSnapshot()
    this.current = tab
    if (tab) {
      this.view?.setState(tab.state)
      if (tab.scroll) this.view?.dispatch({ effects: tab.scroll })
      this.reveal = { index: tab.slide, tick: this.reveal.tick + 1 }
      this.scheduleRender(0)
      this.refreshThemes()
    }
    this.queueSession()
  }

  attach(parent: HTMLElement): () => void {
    this.view = new EditorView({ parent, state: this.current?.state })
    this.view.focus()
    // On the scrolling element, because dragging the scroll bar counts as well.
    for (const type of ['wheel', 'touchmove', 'pointerdown']) this.view.scrollDOM.addEventListener(type, () => this.scrollByHand(), { passive: true })
    return () => {
      this.view?.destroy()
      this.view = null
    }
  }

  newFile(content = marp.STARTER, cursor = 0): void {
    const tab = this.createTab(content)
    tab.state = tab.state.update({ selection: { anchor: cursor } }).state
    tab.name = `Unbenannt${++this.untitled > 1 ? ` ${this.untitled}` : ''}.md`
    this.tabs.push(tab)
    this.activate(this.tabs.at(-1)!)
    this.view?.focus()
  }

  startWithDiagram(): void {
    const text = '---\nmarp: true\n---\n\n# Mein Diagramm\n\n'
    this.newFile(text, text.length)
    this.openDiagram()
  }

  async openPaths(paths: string[]): Promise<void> {
    for (const path of paths) {
      const open = this.tabs.find((tab) => tab.path === path)
      if (open) {
        this.activate(open)
        continue
      }
      try {
        const file = await platform.readFile(path)
        const tab = this.createTab(file.content)
        Object.assign(tab, { path: file.path, name: basename(file.path), mtime: file.mtime, crlf: file.crlf, bom: file.bom })
        // The untouched starter document makes way for the first real one.
        const blank = this.tabs.length === 1 && !this.tabs[0].path && !this.tabs[0].dirty ? this.tabs[0] : null
        this.tabs = blank ? [tab] : [...this.tabs, tab]
        this.activate(this.tabs.at(-1)!)
        this.remember(file.path)
        if (file.converted) this.toast('Die Datei war nicht in UTF-8 kodiert. Beim Speichern wird sie umgewandelt.')
      } catch (error) {
        this.toast(`${basename(path)} konnte nicht geöffnet werden: ${message(error)}`)
      }
    }
  }

  private remember(path: string): void {
    this.update({ recent: [path, ...this.settings.recent.filter((other) => other !== path)].slice(0, 10) })
  }

  async save(tab = this.current, choosePath = false): Promise<boolean> {
    if (!tab) return false
    // Two saves of one document must not overtake each other.
    if (tab.saving) await tab.saving
    tab.saving = this.write(tab, choosePath).catch((error) => {
      this.toast(`Speichern fehlgeschlagen: ${message(error)}`)
      return false
    })
    try {
      return await tab.saving
    } finally {
      tab.saving = null
    }
  }

  private async write(tab: Tab, choosePath: boolean): Promise<boolean> {
    const oldPath = tab.path
    let path = oldPath
    if (!path || choosePath) {
      const heading = /^#\s+(.+)$/m.exec(marp.maskCode(tab.text))?.[1].replace(/[^\p{L}\p{N} _-]/gu, '').trim()
      path = await platform.chooseSavePath(oldPath ?? `${heading || 'Präsentation'}.md`)
      if (!path) return false
      if (!MARKDOWN_EXTENSIONS.includes(extension(path))) path += '.md'
      const other = this.tabs.find((open) => open !== tab && open.path === path)
      if (other) {
        this.toast('Diese Datei ist bereits in einem anderen Tab geöffnet.')
        return false
      }
    }
    const doc = tab.state.doc
    const request = { path, content: doc.toString(), crlf: tab.crlf, bom: tab.bom }
    let result = await platform.saveFile({ ...request, expectedMtime: path === oldPath ? tab.mtime : undefined })
    if (!result.ok) {
      const choice = await platform.ask(
        `„${tab.name}“ wurde außerhalb des Editors geändert.`,
        'Beim Überschreiben gehen die Änderungen auf der Festplatte verloren. Beim Neuladen gehen deine Änderungen hier verloren.',
        ['Überschreiben', 'Neu laden', 'Abbrechen']
      )
      if (choice === 1) await this.reload(tab)
      if (choice !== 0) return choice === 1
      result = await platform.saveFile(request)
      if (!result.ok) return false
    }
    tab.path = path
    tab.name = basename(path)
    tab.mtime = result.mtime
    tab.saved = doc
    tab.dirty = !tab.state.doc.eq(doc)
    tab.conflict = false
    if (path !== oldPath) {
      this.remember(path)
      if (oldPath && dirname(oldPath) !== dirname(path)) {
        const count = await platform.copyReferences(marp.imageReferences(request.content), dirname(oldPath), dirname(path))
        if (count) this.toast(count === 1 ? 'Ein Bild wurde mitkopiert.' : `${count} Bilder wurden mitkopiert.`)
      }
      if (!this.settings.workspace) this.openFolder(dirname(path))
      this.refreshThemes()
      this.scheduleRender(0)
    }
    this.queueSession()
    return true
  }

  private async reload(tab: Tab): Promise<void> {
    if (!tab.path) return
    const file = await platform.readFile(tab.path)
    const doc = tab.state.toText(file.content)
    const cursor = Math.min(tab.state.selection.main.head, doc.length)
    const change = { changes: { from: 0, to: tab.state.doc.length, insert: doc }, selection: { anchor: cursor } }
    // Set first: the update listener compares against this text.
    tab.saved = doc
    Object.assign(tab, { mtime: file.mtime, crlf: file.crlf, bom: file.bom, conflict: false })
    if (tab === this.current && this.view) this.view.dispatch(change)
    else tab.state = tab.state.update(change).state
    tab.dirty = !tab.state.doc.eq(tab.saved)
  }

  /** Picks up files that another program changed. */
  async checkDisk(): Promise<void> {
    this.refreshTree()
    for (const tab of this.tabs) {
      if (!tab.path || tab.saving) continue
      const mtime = await platform.mtime(tab.path)
      if (mtime === null || mtime === tab.mtime || tab.saving) continue
      if (tab.dirty) tab.conflict = true
      else await this.reload(tab).catch(() => {})
    }
  }

  async closeTab(tab = this.current): Promise<boolean> {
    if (!tab) return false
    if (tab.dirty && !(await this.askToSave(tab))) return false
    const index = this.tabs.indexOf(tab)
    clearTimeout(tab.autoSaveTimer)
    this.tabs = this.tabs.filter((other) => other !== tab)
    if (tab === this.current) this.activate(this.tabs[Math.min(index, this.tabs.length - 1)] ?? null)
    this.queueSession()
    return true
  }

  private async askToSave(tab: Tab): Promise<boolean> {
    const choice = await platform.ask(`Änderungen in „${tab.name}“ speichern?`, 'Ohne Speichern gehen die letzten Änderungen verloren.', ['Speichern', 'Nicht speichern', 'Abbrechen'])
    if (choice === 0) return this.save(tab)
    return choice === 1
  }

  private asking = false
  private async closeWindow(): Promise<void> {
    if (this.asking) return
    this.asking = true
    const discarded: Tab[] = []
    for (const tab of this.tabs.filter((open) => open.dirty)) {
      this.activate(tab)
      if (!(await this.askToSave(tab))) {
        this.asking = false
        platform.cancelClose()
        return
      }
      if (tab.dirty) discarded.push(tab)
    }
    this.tabs = this.tabs.filter((tab) => !(discarded.includes(tab) && !tab.path))
    for (const tab of discarded) tab.dirty = false
    await this.saveSession()
    platform.confirmClose()
  }

  // ---- Project folder ----------------------------------------------------

  async openFolder(path: string | null): Promise<void> {
    if (!path) return
    this.update({ workspace: path })
    await this.refreshTree()
    this.refreshThemes()
  }
  async refreshTree(): Promise<void> {
    this.tree = this.settings.workspace ? await platform.tree(this.settings.workspace) : []
  }

  private async refreshThemes(): Promise<void> {
    const dirs = [this.settings.workspace, this.current?.baseDir].filter((dir): dir is string => !!dir)
    const themes = await platform.themes(dirs)
    if (JSON.stringify(themes) === JSON.stringify(this.themes)) return
    this.themes = themes
    this.scheduleRender(0)
  }

  // ---- Rendering and sync ------------------------------------------------

  private changed(tab: Tab): void {
    tab.version++
    tab.dirty = !tab.state.doc.eq(tab.saved)
    this.queueSession()
    if (tab === this.current) this.scheduleRender()
    clearTimeout(tab.autoSaveTimer)
    if (this.settings.autoSave && tab.path && tab.dirty && !tab.conflict) {
      tab.autoSaveTimer = setTimeout(() => tab.dirty && !tab.conflict && this.save(tab), 1500)
    }
  }

  private scheduleRender(delay = 120): void {
    clearTimeout(this.renderTimer)
    this.renderTimer = setTimeout(() => this.renderNow().catch(() => {}), delay)
  }

  private rendering = false
  private renderAgain = false
  /** Renders the current text. Requests that arrive meanwhile are merged into one more run. */
  private async renderNow(): Promise<void> {
    const tab = this.current
    if (!tab) return
    if (this.rendering) {
      this.renderAgain = true
      return
    }
    this.rendering = true
    try {
      const result = await renderInWorker(tab.text, this.themes.map((theme) => theme.css))
      tab.render = result
      this.followCursor(tab, false)
      if (this.presenting && tab === this.presented) platform.updateDeck({ render: result, title: tab.title, baseDir: tab.baseDir })
    } catch (error) {
      if (tab.render) tab.render = { ...tab.render, error: message(error) }
      else this.toast(`Vorschau nicht möglich: ${message(error)}`)
    } finally {
      this.rendering = false
      if (this.renderAgain) {
        this.renderAgain = false
        this.renderNow()
      }
    }
  }
  /** A render result that belongs exactly to the current text. */
  private fresh = (tab: Tab): Promise<RenderResult> => renderInWorker(tab.text, this.themes.map((theme) => theme.css))

  private followCursor(tab: Tab, typing: boolean): void {
    const line = tab.state.doc.lineAt(tab.state.selection.main.head).number - 1
    if (tab.render?.mode === 'document') {
      if (!typing) this.previewLine = line
      return
    }
    // While typing, the render that follows knows the new line numbers.
    if (typing || !tab.render) return
    this.showSlide(tab, marp.slideAtLine(tab.render.lines, line))
  }
  private showSlide(tab: Tab, index: number): void {
    if (tab.slide === index) return
    tab.slide = index
    this.reveal = { index, tick: this.reveal.tick + 1 }
  }

  private scrollByHand(): void {
    this.handUntil = performance.now() + 400
  }
  private editorScrolled(): void {
    const { view, current: tab } = this
    if (!view || !tab?.render || performance.now() > this.handUntil) return
    this.scrollByHand()
    const top = view.lineBlockAtHeight(view.scrollDOM.scrollTop + view.scrollDOM.clientHeight * 0.25)
    const line = view.state.doc.lineAt(top.from).number - 1
    if (tab.render.mode === 'document') this.previewLine = line
    else this.showSlide(tab, marp.slideAtLine(tab.render.lines, line))
  }

  /** Moves the editor to a slide; `cursor` also places the cursor there. */
  goToSlide(index: number, cursor = true): void {
    const { view, current: tab } = this
    if (!view || !tab?.render) return
    const range = marp.slideRanges(tab.text, tab.render.lines)[index]
    if (!range) return
    const lead = /^(?:[ \t]*\n)*/.exec(tab.text.slice(range.body, range.to))![0].length
    const at = Math.min(range.body + lead, view.state.doc.length)
    this.handUntil = 0
    view.dispatch({
      ...(cursor ? { selection: { anchor: at } } : {}),
      effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 40 })
    })
    if (cursor) {
      view.focus()
      this.reveal = { index, tick: this.reveal.tick + 1 }
    }
    tab.slide = index
  }

  // ---- Editing -----------------------------------------------------------

  private apply(edit: marp.Edit | null, userEvent = 'input'): void {
    if (edit) this.view?.dispatch({ changes: edit, userEvent })
  }

  insert(name: marp.SnippetName): void {
    this.insertSnippet(marp.SNIPPETS[name])
  }
  /** Taken literally, `text` may contain anything; as a snippet it has placeholders. */
  private insertSnippet(snippet: string, at?: number, literal = false): void {
    const { view } = this
    if (!view) return
    const range = at === undefined ? view.state.selection.main : EditorSelection.cursor(at)
    const matter = marp.findFrontmatter(view.state.doc.toString())
    // Nothing belongs into the front matter.
    const from = Math.max(range.from, matter?.end ?? 0)
    const to = Math.max(range.to, from)
    const text = view.state.doc.toString()
    const ready = marp.prepareSnippet(literal ? '' : snippet, text.slice(matter?.end ?? 0, from), text.slice(to))
    if (literal) {
      ready.text = ready.text.slice(0, ready.from) + snippet + ready.text.slice(ready.from)
      ready.from = ready.to = ready.from + snippet.length
    }
    view.dispatch({
      changes: { from, to, insert: ready.text },
      selection: { anchor: from + ready.from, head: from + ready.to },
      scrollIntoView: true, userEvent: 'input'
    })
    view.focus()
  }

  /** A new slide goes after the current one, wherever in it the cursor is. */
  async newSlide(name: 'slide' | 'title' = 'slide'): Promise<void> {
    const tab = this.current
    if (!tab || !this.view) return
    if (!marp.isMarp(tab.text)) return this.insert(name)
    const render = await this.fresh(tab)
    const ranges = marp.slideRanges(tab.text, render.lines)
    const index = marp.slideAtLine(render.lines, tab.state.doc.lineAt(tab.state.selection.main.head).number - 1)
    const range = ranges[index]
    if (!range) return this.insert(name)
    const end = range.body + tab.text.slice(range.body, range.to).trimEnd().length
    this.insertSnippet(marp.SNIPPETS[name], end)
  }

  // ---- Diagrams ----------------------------------------------------------

  /** Opens the diagram the cursor is in, or a new one. */
  openDiagram(): void {
    if (!this.view || !this.current) return
    const head = this.view.state.selection.main.head
    const block = findMermaidBlocks(this.current.text).find((entry) => head >= this.view!.state.doc.line(entry.line + 1).from && head <= entry.to + 4)
    this.diagram = { code: block?.code ?? '', block: block ?? null }
  }
  private editBlock(line: number): void {
    const block = findMermaidBlocks(this.current?.text ?? '').find((entry) => entry.line === line)
    if (block) this.diagram = { code: block.code, block }
  }
  /** `index` counts the diagrams in the preview. */
  editDiagram(index: number): void {
    const line = this.current?.render?.diagramLines[index]
    if (line !== undefined) this.editBlock(line)
  }
  closeDiagram(code: string | null): void {
    const { diagram, view, current: tab } = this
    this.diagram = null
    if (!diagram || !view || !tab) return
    if (code !== null && code !== diagram.code) {
      const { block } = diagram
      if (!block) {
        const { main } = view.state.selection
        const line = view.state.doc.lineAt(main.head)
        // Never in the middle of a line.
        this.insertSnippet(`\`\`\`mermaid\n${code}\n\`\`\`\n`, line.text.trim() ? line.to : undefined, true)
      } else {
        // The file may have been reloaded meanwhile.
        const same = findMermaidBlocks(tab.text).find((entry) => entry.from === block.from && entry.code === block.code)
        if (same) view.dispatch({ changes: replaceBlock(same, code), userEvent: 'input' })
        else {
          navigator.clipboard.writeText(code).catch(() => {})
          this.toast('Das Dokument hat sich inzwischen geändert. Das Diagramm liegt in der Zwischenablage.')
        }
      }
    }
    view.focus()
  }

  setDirective(key: string, value: marp.DirectiveValue | null): void {
    this.apply(marp.setDirective(this.current!.text, key, value))
  }
  async setSlideDirective(key: string, value: marp.DirectiveValue | null): Promise<void> {
    const tab = this.current!
    const render = await this.fresh(tab)
    const range = marp.slideRanges(tab.text, render.lines)[tab.slide]
    if (range) this.apply(marp.setSlideDirective(tab.text, range, key, value))
  }
  makeMarp(): void {
    this.apply(marp.setDirective(this.current!.text, 'marp', true))
  }

  async moveSlide(from: number, to: number): Promise<void> {
    const tab = this.current!
    const render = await this.fresh(tab)
    const edit = marp.moveSlide(tab.text, render.lines, from, to)
    if (!edit) return
    this.apply(edit, 'move')
    await this.renderNow()
    this.goToSlide(to)
  }

  // ---- Images ------------------------------------------------------------

  private dropImages(data: DataTransfer | null, at: number | null, event: Event): boolean {
    const files = [...(data?.files ?? [])]
    const images = files.filter((file) => IMAGE_EXTENSIONS.includes(extension(file.name)) || file.type.startsWith('image/'))
    const documents = files.filter((file) => MARKDOWN_EXTENSIONS.includes(extension(file.name)))
    if (!images.length && !documents.length) return false
    event.preventDefault()
    const paths = documents.map((file) => platform.pathOf(file)).filter(Boolean)
    if (images.length) {
      this.addImages(images.map((file) => ({
        name: file.name,
        source: async () => platform.pathOf(file) || new Uint8Array(await file.arrayBuffer())
      })), at ?? undefined)
    } else if (paths.length) this.openPaths(paths)
    return true
  }

  private async addImages(images: { name: string; source: () => Promise<string | Uint8Array> }[], at?: number): Promise<void> {
    const tab = this.current
    if (!tab) return
    // Relative image paths need a folder to be relative to.
    if (!tab.path && !(await this.askForPath(tab))) return
    try {
      const links: string[] = []
      for (const image of images) {
        const path = await platform.importImage(tab.baseDir!, image.name, await image.source())
        links.push(`![](${encodePath(path)})`)
      }
      if (tab !== this.current) return
      this.insertSnippet(links.join('\n') + '\n', at)
      this.refreshTree()
    } catch (error) {
      this.toast(`Bild konnte nicht eingefügt werden: ${message(error)}`)
    }
  }
  private async askForPath(tab: Tab): Promise<boolean> {
    this.toast('Speichere zuerst die Präsentation. Bilder kommen in den Ordner „assets“ daneben.')
    return this.save(tab)
  }
  async chooseImages(): Promise<void> {
    const paths = await platform.chooseImages()
    if (paths.length) await this.addImages(paths.map((path) => ({ name: basename(path), source: async () => path })))
  }
  /** Images already in the project are linked where they are. */
  insertProjectImage(path: string): void {
    const dir = this.current?.baseDir
    if (dir) this.insertSnippet(`![](${encodePath(relativePath(dir, path))})\n`)
    else this.addImages([{ name: basename(path), source: async () => path }])
  }
  async setBackgroundImage(scope: 'all' | 'slide'): Promise<void> {
    const tab = this.current
    const [path] = await platform.chooseImages()
    if (!path || !tab || (!tab.path && !(await this.askForPath(tab)))) return
    const value = `url('${encodePath(await platform.importImage(tab.baseDir!, basename(path), path))}')`
    if (scope === 'all') this.setDirective('backgroundImage', value)
    else await this.setSlideDirective('backgroundImage', value)
    this.refreshTree()
  }

  followLink(href: string): void {
    if (/^(https?|mailto):/i.test(href)) platform.openExternal(href)
    else {
      const path = resolveReference(href, this.current?.baseDir ?? null)
      if (path && MARKDOWN_EXTENSIONS.includes(extension(path))) this.openPaths([path])
    }
  }

  // ---- Export and presentation -------------------------------------------

  async export(format: ExportFormat, pdfNotes: PdfNotes, pptxMode: PptxMode): Promise<void> {
    const tab = this.current
    if (!tab || this.exporting) return
    this.exporting = true
    try {
      const title = marp.getDirective(tab.text, 'title') || tab.title
      const result = await platform.export({
        format, pdfNotes, pptxMode, title, baseDir: tab.baseDir, suggestedName: tab.title, render: await this.fresh(tab)
      })
      if (!result) return
      this.exportOpen = false
      this.toast(`${basename(result.path)} wurde exportiert.`, { label: 'Anzeigen', run: () => platform.reveal(result.path) })
      if (result.missing.length) this.toast(`Nicht gefundene Bilder: ${result.missing.join(', ')}`)
    } catch (error) {
      this.toast(`Export fehlgeschlagen: ${message(error)}`)
    } finally {
      this.exporting = false
    }
  }

  private presented: Tab | null = null
  async present(presenter: boolean): Promise<void> {
    const tab = this.current
    if (!tab) return
    const render = await this.fresh(tab)
    if (render.mode !== 'slides') return this.toast('Dieses Dokument ist noch keine Marp-Präsentation.')
    this.presenting = true
    this.presented = tab
    await platform.startPresentation({ render, title: tab.title, baseDir: tab.baseDir, index: Math.min(tab.slide, render.html.length - 1), step: 0, startedAt: 0, presenter })
  }

  // ---- Commands ----------------------------------------------------------

  setFontSize(size: number): void {
    this.update({ fontSize: Math.min(32, Math.max(10, size)) })
    this.view?.requestMeasure()
  }
  toggleSidebar(name: 'files' | 'slides'): void {
    this.update({ sidebar: this.settings.sidebar === name ? null : name })
  }

  run(command: MenuCommand): void {
    // The document must not change below an open diagram.
    if (this.diagram && !/^(appearance|palette|font)-/.test(command)) return
    const { settings, view } = this
    const cycle = (step: number) => this.tabs.length && this.activate(this.tabs[(this.tabs.indexOf(this.current!) + step + this.tabs.length) % this.tabs.length])
    const actions: Record<MenuCommand, () => unknown> = {
      new: () => this.newFile(),
      open: async () => this.openPaths(await platform.chooseFiles()),
      'open-folder': async () => {
        const folder = await platform.chooseFolder()
        if (folder) this.update({ sidebar: 'files' })
        await this.openFolder(folder)
      },
      save: () => this.save(),
      'save-as': () => this.save(this.current, true),
      'close-tab': () => this.closeTab(),
      'next-tab': () => cycle(1),
      'prev-tab': () => cycle(-1),
      find: () => view && openSearchPanel(view),
      'toggle-files': () => this.toggleSidebar('files'),
      'toggle-slides': () => this.toggleSidebar('slides'),
      'toggle-preview': () => this.update({ preview: !settings.preview }),
      'toggle-panel': () => this.update({ panel: !settings.panel }),
      'font-bigger': () => this.setFontSize(settings.fontSize + 1),
      'font-smaller': () => this.setFontSize(settings.fontSize - 1),
      'font-reset': () => this.setFontSize(14),
      'new-slide': () => this.newSlide(),
      columns: () => this.insert('columns'),
      note: () => this.insert('note'),
      image: () => this.chooseImages(),
      export: () => (this.exportOpen = !!this.current),
      present: () => this.present(false),
      'present-notes': () => this.present(true),
      'add-theme': () => this.addTheme(),
      'appearance-system': () => this.update({ appearance: 'system' }),
      'appearance-light': () => this.update({ appearance: 'light' }),
      'appearance-dark': () => this.update({ appearance: 'dark' }),
      diagram: () => this.openDiagram(),
      'palette-lagune': () => this.update({ palette: 'lagune' }),
      'palette-koralle': () => this.update({ palette: 'koralle' }),
      'palette-beere': () => this.update({ palette: 'beere' }),
      'palette-flieder': () => this.update({ palette: 'flieder' }),
      'palette-wiese': () => this.update({ palette: 'wiese' }),
      'toggle-html': () => {
        this.update({ compactHtml: !settings.compactHtml })
        const change = showCompactHtml(this.settings.compactHtml)
        for (const tab of this.tabs) {
          if (tab === this.current && view) view.dispatch(change)
          else tab.state = tab.state.update(change).state
        }
      },
      'toggle-autosave': () => {
        this.update({ autoSave: !settings.autoSave })
        if (this.settings.autoSave) for (const tab of this.tabs) if (tab.path && tab.dirty && !tab.conflict) this.save(tab)
      }
    }
    actions[command]()
  }

  async addTheme(): Promise<void> {
    try {
      const name = await platform.addTheme()
      if (!name) return
      await this.refreshThemes()
      if (this.current && marp.isMarp(this.current.text)) this.setDirective('theme', name)
      this.toast(`Theme „${name}“ hinzugefügt.`)
    } catch (error) {
      this.toast(message(error))
    }
  }

  undo = () => this.view && undo(this.view)
  redo = () => this.view && redo(this.view)
  frameBase = (tab: Tab | null): string => (tab?.baseDir ? fileUrl(tab.baseDir) + '/' : 'marpedit://local/-/')
}

export const app = new App()
