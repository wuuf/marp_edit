<script lang="ts">
  import { onMount } from 'svelte'
  import type { RenderResult } from '../../../shared/types'
  import type { FrameMode, FromFrame, ToFrame } from '../lib/frame-protocol'

  interface Props {
    mode: FrameMode
    render: RenderResult | null
    base: string
    title: string
    active?: number
    /** Raise `tick` to bring `index` into view. */
    reveal?: { index: number; tick: number }
    line?: number
    step?: { index: number; step: number }
    dark?: boolean
    palette?: string
    onmessage?: (message: FromFrame) => void
  }
  let { mode, render, base, title, active = 0, reveal, line, step, dark = false, palette, onmessage }: Props = $props()

  let frame: HTMLIFrameElement
  let ready = $state(false)

  const post = (message: ToFrame) => frame.contentWindow?.postMessage(message, '*')

  onMount(() => {
    const listen = (event: MessageEvent<FromFrame>) => {
      if (event.source !== frame.contentWindow) return
      if (event.data.type === 'ready') ready = true
      else onmessage?.(event.data)
    }
    addEventListener('message', listen)
    return () => removeEventListener('message', listen)
  })

  $effect(() => {
    // The palette belongs to the page around the frame, so its colours are passed on as they come out.
    void palette
    if (!ready) return
    const { backgroundColor: back, color: mark, borderTopColor: label } = getComputedStyle(frame)
    post({ type: 'look', dark, back, mark, label })
  })
  $effect(() => {
    if (ready && render) post({ type: 'content', mode, document: render.mode === 'document', css: render.css, html: render.html, base, ratio: render.width / render.height })
  })
  $effect(() => {
    if (ready && render?.mode === 'slides' && !step) post({ type: 'active', index: active, scroll: false })
  })
  $effect(() => {
    if (ready && reveal) post({ type: 'active', index: reveal.index, scroll: true })
  })
  $effect(() => {
    if (ready && render?.mode === 'document' && line !== undefined) post({ type: 'line', line })
  })
  $effect(() => {
    if (ready && render && step) post({ type: 'step', index: step.index, step: step.step })
  })
</script>

<iframe bind:this={frame} {title} src="./frame.html" sandbox="allow-scripts"></iframe>

<style>
  iframe { display: block; width: 100%; height: 100%; border: 0 solid var(--muted); color: var(--accent); background: var(--back, var(--surface)); }
</style>
