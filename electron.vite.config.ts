import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

const page = (name: string) => resolve(import.meta.dirname, `src/renderer/${name}.html`)

export default defineConfig({
  main: {},
  // A sandboxed preload script has to be CommonJS.
  preload: {
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } } }
  },
  renderer: {
    plugins: [svelte()],
    worker: { format: 'es' },
    // The preview frame is sandboxed, so its origin is "null" in development too.
    server: { cors: { origin: ['null', /^http:\/\/localhost(:\d+)?$/] } },
    build: {
      chunkSizeWarningLimit: 6000,
      rollupOptions: { input: { index: page('index'), frame: page('frame'), present: page('present') } }
    }
  }
})
