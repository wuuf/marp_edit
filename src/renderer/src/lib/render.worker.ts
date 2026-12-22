import { render } from './render'

self.onmessage = (event: MessageEvent<{ id: number; text: string; themes: string[] }>) => {
  const { id, text, themes } = event.data
  try {
    self.postMessage({ id, result: render(text, themes) })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
}
