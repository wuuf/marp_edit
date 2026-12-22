import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  DeckState, ExportRequest, ExportResult, FileNode, MenuCommand, OpenedFile, SaveRequest, SaveResult, Session, Settings, Startup, StoredTheme
} from '../shared/types'
import { toPosix } from '../shared/paths'

const call = <T>(channel: string) => (...args: unknown[]): Promise<T> => ipcRenderer.invoke(channel, ...args)
const on = <A extends unknown[]>(channel: string) => (listener: (...args: A) => void): (() => void) => {
  const handler = (_event: unknown, ...args: unknown[]) => listener(...(args as A))
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.off(channel, handler)
}

const api = {
  startup: call('startup') as () => Promise<Startup>,
  updateSettings: call('settings:update') as (patch: Partial<Settings>) => Promise<void>,
  saveSession: call('session:save') as (session: Session) => Promise<void>,
  confirmClose: () => ipcRenderer.send('close-confirmed'),
  cancelClose: () => ipcRenderer.send('close-cancelled'),

  readFile: call('file:read') as (path: string) => Promise<OpenedFile>,
  saveFile: call('file:save') as (request: SaveRequest) => Promise<SaveResult>,
  mtime: call('file:mtime') as (path: string) => Promise<number | null>,
  tree: call('file:tree') as (path: string) => Promise<FileNode[]>,
  exists: call('file:exists') as (paths: string[]) => Promise<boolean[]>,
  importImage: call('file:import-image') as (dir: string, name: string, source: string | Uint8Array) => Promise<string>,
  copyReferences: call('file:copy-references') as (refs: string[], from: string, to: string) => Promise<number>,
  reveal: call('file:reveal') as (path: string) => Promise<void>,
  openExternal: call('open-external') as (url: string) => Promise<void>,
  pathOf: (file: File): string => toPosix(webUtils.getPathForFile(file)),

  themes: call('themes:list') as (dirs: string[]) => Promise<StoredTheme[]>,
  addTheme: call('themes:add') as () => Promise<string | null>,

  chooseFiles: call('dialog:open') as () => Promise<string[]>,
  chooseFolder: call('dialog:folder') as () => Promise<string | null>,
  chooseImages: call('dialog:image') as () => Promise<string[]>,
  chooseSavePath: call('dialog:save') as (suggested: string) => Promise<string | null>,
  /** Returns the index of the chosen button; the last button means cancel. */
  ask: call('dialog:ask') as (message: string, detail: string, buttons: string[]) => Promise<number>,

  export: call('export') as (request: ExportRequest) => Promise<ExportResult | null>,

  startPresentation: call('present:start') as (state: DeckState) => Promise<void>,
  deckState: call('present:state') as () => Promise<DeckState | null>,
  updateDeck: (patch: Pick<DeckState, 'render' | 'title' | 'baseDir'>) => ipcRenderer.send('present:update', patch),
  goto: (index: number, step: number) => ipcRenderer.send('present:goto', index, step),
  blank: (blank: boolean) => ipcRenderer.send('present:blank', blank),
  openPresenter: () => ipcRenderer.send('present:open-presenter'),
  stopPresentation: () => ipcRenderer.send('present:stop'),

  onMenu: on<[MenuCommand]>('menu'),
  onOpenFiles: on<[string[]]>('open-files'),
  onWorkspaceChanged: on<[]>('workspace-changed'),
  onFocus: on<[]>('focus'),
  onCloseRequest: on<[]>('close-request'),
  onDeckState: on<[DeckState]>('present:state'),
  onDeckPosition: on<[{ index: number; step: number }]>('present:position'),
  onBlank: on<[boolean]>('present:blank')
}

export type Api = typeof api
contextBridge.exposeInMainWorld('api', api)
