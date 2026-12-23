export type FrameMode = 'preview' | 'thumbs' | 'single'

export type ToFrame =
  | { type: 'content'; mode: FrameMode; document: boolean; css: string; html: string[]; base: string; ratio: number }
  | { type: 'active'; index: number; scroll: boolean }
  | { type: 'line'; line: number }
  | { type: 'step'; index: number; step: number }
  | { type: 'look'; dark: boolean; back: string; mark: string; label: string }

export type FromFrame =
  | { type: 'ready' }
  | { type: 'select'; index: number }
  | { type: 'visible'; index: number }
  | { type: 'move'; from: number; to: number }
  | { type: 'link'; href: string }
  | { type: 'diagram'; index: number }
  | { type: 'click'; left: boolean }
  | { type: 'key'; key: string }
