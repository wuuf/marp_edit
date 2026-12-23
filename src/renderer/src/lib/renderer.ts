import type { RenderResult } from '../../../shared/types'
import type { DrawResult } from './diagram'

export type Job = { text: string; themes: string[] } | { diagram: string; dark: boolean }

/** Rendering runs in a worker, so typing never waits for Marp or Mermaid. */
const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
const pending = new Map<number, { resolve: (result: never) => void; reject: (error: Error) => void }>()
let counter = 0

worker.onmessage = (event: MessageEvent<{ id: number; result?: never; error?: string }>) => {
  const { id, result, error } = event.data
  const job = pending.get(id)
  pending.delete(id)
  if (result) job?.resolve(result)
  else job?.reject(new Error(error))
}

const run = <T>(job: Job): Promise<T> =>
  new Promise((resolve, reject) => {
    pending.set(++counter, { resolve, reject })
    worker.postMessage({ id: counter, job })
  })

export const renderInWorker = (text: string, themes: string[]) => run<RenderResult>({ text, themes })
export const drawInWorker = (diagram: string, dark: boolean) => run<DrawResult>({ diagram, dark })
