export type RenderMode = 'slides' | 'document'

export interface RenderResult {
  mode: RenderMode
  /** One entry per slide, or a single entry for a plain document. */
  html: string[]
  css: string
  /** Speaker notes per slide. */
  notes: string[]
  /** Zero-based source line on which each slide starts. */
  lines: number[]
  /** Zero-based source line of each Mermaid diagram, in the order they appear. */
  diagramLines: number[]
  themes: string[]
  width: number
  height: number
  error?: string
}

export interface OpenedFile {
  path: string
  content: string
  mtime: number
  crlf: boolean
  bom: boolean
  /** The file was not valid UTF-8 and was read as Windows-1252. */
  converted: boolean
}

export interface SaveRequest {
  path: string
  content: string
  crlf: boolean
  bom: boolean
  /** Modification time the editor last saw. Saving is refused if the file has changed since. */
  expectedMtime?: number
}

export type SaveResult = { ok: true; mtime: number } | { ok: false; conflict: true }

export interface FileNode {
  name: string
  path: string
  kind: 'dir' | 'markdown' | 'image' | 'css' | 'other'
  children?: FileNode[]
}

export const PALETTES = { lagune: 'Lagune', koralle: 'Koralle', beere: 'Beere', flieder: 'Flieder', wiese: 'Wiese' } as const
export type Palette = keyof typeof PALETTES

export interface Settings {
  appearance: 'system' | 'light' | 'dark'
  /** Colours of the interface. */
  palette: Palette
  fontSize: number
  autoSave: boolean
  /** Shows HTML tags in the editor as short labels. */
  compactHtml: boolean
  workspace: string | null
  recent: string[]
  sidebar: 'files' | 'slides' | null
  preview: boolean
  panel: boolean
  sidebarWidth: number
  previewWidth: number
}

export interface SessionTab {
  path: string | null
  name: string
  /** Present only if the tab has changes that are not on disk. */
  content?: string
  mtime?: number
  crlf: boolean
  bom: boolean
  cursor: number
}

export interface Session {
  tabs: SessionTab[]
  active: number
}

export interface Startup {
  settings: Settings
  session: Session | null
  crashed: boolean
  files: string[]
  platform: string
}

export type ExportFormat = 'pdf' | 'pptx' | 'html' | 'png' | 'jpeg'
/** `editable`: real text boxes, tables and pictures. `images`: one picture per slide. */
export type PptxMode = 'editable' | 'images'
export type PdfNotes = 'none' | 'comments' | 'pages'

export interface ExportRequest {
  format: ExportFormat
  pdfNotes: PdfNotes
  pptxMode: PptxMode
  render: RenderResult
  title: string
  /** Folder that relative image paths refer to. */
  baseDir: string | null
  suggestedName: string
}

export interface ExportResult {
  path: string
  missing: string[]
}

export interface DeckState {
  render: RenderResult
  title: string
  baseDir: string | null
  index: number
  step: number
  startedAt: number
  presenter: boolean
}

export interface StoredTheme {
  path: string
  css: string
}

export type MenuCommand =
  | 'new' | 'open' | 'open-folder' | 'save' | 'save-as' | 'close-tab' | 'next-tab' | 'prev-tab'
  | 'find' | 'toggle-files' | 'toggle-slides' | 'toggle-preview' | 'toggle-panel'
  | 'font-bigger' | 'font-smaller' | 'font-reset'
  | 'new-slide' | 'columns' | 'note' | 'image'
  | 'export' | 'present' | 'present-notes' | 'add-theme'
  | 'appearance-system' | 'appearance-light' | 'appearance-dark' | 'toggle-autosave' | 'toggle-html' | 'diagram' | `palette-${Palette}`
