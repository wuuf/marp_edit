import type { RenderResult } from '../../../shared/types'

/** Rendering runs in a worker, so typing never waits for Marp. */
const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
const pending = new Map<number, { resolve: (result: RenderResult) => void; reject: (error: Error) => void }>()
let counter = 0

worker.onmessage = (event: MessageEvent<{ id: number; result?: RenderResult; error?: string }>) => {
  const { id, result, error } = event.data
  const job = pending.get(id)
  pending.delete(id)
  if (result) job?.resolve(result)
  else job?.reject(new Error(error))
}

export const renderInWorker = (text: string, themes: string[]): Promise<RenderResult> =>
  new Promise((resolve, reject) => {
    pending.set(++counter, { resolve, reject })
    worker.postMessage({ id: counter, text, themes })
  })
