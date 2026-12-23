import { drawDiagram } from './diagram'
import { render } from './render'
import type { Job } from './renderer'

self.onmessage = async (event: MessageEvent<{ id: number; job: Job }>) => {
  const { id, job } = event.data
  try {
    self.postMessage({ id, result: 'diagram' in job ? await drawDiagram(job.diagram, job.dark) : await render(job.text, job.themes) })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
}
