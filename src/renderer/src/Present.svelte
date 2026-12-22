<script lang="ts">
  import { onMount } from 'svelte'
  import { ChevronLeft, ChevronRight, RotateCcw, Square, X } from '@lucide/svelte'
  import type { DeckState } from '../../shared/types'
  import { fileUrl } from '../../shared/paths'
  import type { FromFrame } from './lib/frame-protocol'
  import { platform } from './lib/platform'
  import SlideFrame from './components/SlideFrame.svelte'

  const presenter = new URLSearchParams(location.search).get('role') === 'presenter'
  let deck = $state.raw<DeckState | null>(null)
  let blank = $state(false)
  let now = $state(Date.now())
  let started = $state(Date.now())
  let noteSize = $state(20)
  let idle = $state(false)
  let idleTimer: ReturnType<typeof setTimeout>

  const count = $derived(deck?.render.html.length ?? 0)
  const base = $derived(deck?.baseDir ? fileUrl(deck.baseDir) + '/' : 'marpedit://local/-/')
  /** Number of list items that appear one by one on a slide. */
  const stepsOf = (index: number) => Number(/data-marpit-fragments="(\d+)"/.exec(deck?.render.html[index] ?? '')?.[1] ?? 0)

  onMount(() => {
    platform.deckState().then((state) => {
      deck = state
      started = state?.startedAt ?? Date.now()
    })
    const off = [
      platform.onDeckState((state) => (deck = state)),
      platform.onDeckPosition((position) => deck && (deck = { ...deck, ...position })),
      platform.onBlank((value) => (blank = value))
    ]
    const timer = setInterval(() => (now = Date.now()), 500)
    return () => {
      off.forEach((stop) => stop())
      clearInterval(timer)
    }
  })

  const go = (index: number, step = 0) => platform.goto(Math.min(count - 1, Math.max(0, index)), step)
  const next = () => {
    if (!deck) return
    if (blank) return platform.blank(false)
    if (deck.step < stepsOf(deck.index)) go(deck.index, deck.step + 1)
    else if (deck.index < count - 1) go(deck.index + 1)
  }
  const previous = () => {
    if (!deck) return
    if (deck.step > 0) go(deck.index, deck.step - 1)
    else if (deck.index > 0) go(deck.index - 1, stepsOf(deck.index - 1))
  }

  const key = (name: string): boolean => {
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(name)) next()
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(name)) previous()
    else if (name === 'Home') go(0)
    else if (name === 'End') go(count - 1, stepsOf(count - 1))
    else if (name === 'b' || name === '.') platform.blank(!blank)
    else if (name === 'p') platform.openPresenter()
    else if (name === 'Escape') platform.stopPresentation()
    else return false
    return true
  }
  const keydown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    // Enter and space keep working on a focused button.
    if ((event.key === ' ' || event.key === 'Enter') && event.target instanceof HTMLButtonElement) return
    if (key(event.key)) event.preventDefault()
  }
  const message = (event: FromFrame) => {
    if (event.type === 'key') key(event.key)
    if (event.type === 'click') event.left ? previous() : next()
    if (event.type === 'link') platform.openExternal(event.href)
  }
  const wake = () => {
    idle = false
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => (idle = true), 2500)
  }

  const elapsed = $derived(Math.max(0, Math.floor((now - started) / 1000)))
  const clock = $derived([Math.floor(elapsed / 3600), Math.floor(elapsed / 60) % 60, elapsed % 60].map((n) => String(n).padStart(2, '0')).join(':'))
</script>

<svelte:window onkeydown={keydown} onpointermove={wake} />

{#if deck}
  {#if presenter}
    <div class="presenter">
      <section class="now">
        <h2>Folie {deck.index + 1} von {count}</h2>
        <div class="stage" style:--ratio={deck.render.width / deck.render.height}><div><SlideFrame title="Aktuelle Folie" mode="single" render={deck.render} {base} step={{ index: deck.index, step: deck.step }} onmessage={message} /></div></div>
      </section>
      <section class="next">
        <h2>{deck.index < count - 1 ? 'Nächste Folie' : 'Letzte Folie'}</h2>
        <div class="stage" style:--ratio={deck.render.width / deck.render.height}><div class={{ gone: deck.index >= count - 1 }}><SlideFrame title="Nächste Folie" mode="single" render={deck.render} {base} step={{ index: Math.min(count - 1, deck.index + 1), step: 999 }} onmessage={message} /></div></div>
      </section>
      <section class="notes">
        <h2>Notizen<span><button aria-label="Notizen kleiner" onclick={() => (noteSize = Math.max(12, noteSize - 2))}>A−</button><button aria-label="Notizen größer" onclick={() => (noteSize = Math.min(48, noteSize + 2))}>A+</button></span></h2>
        <div class="text" style:font-size="{noteSize}px">{deck.render.notes[deck.index] || 'Keine Notizen zu dieser Folie.'}</div>
      </section>
      <footer>
        <button onclick={previous} aria-label="Zurück"><ChevronLeft size={20} /></button>
        <button onclick={next} aria-label="Weiter"><ChevronRight size={20} /></button>
        <button class={{ on: blank }} onclick={() => platform.blank(!blank)}><Square size={15} />Schwarz</button>
        <span class="space"></span>
        <time class="timer">{clock}</time>
        <button title="Timer zurücksetzen" aria-label="Timer zurücksetzen" onclick={() => (started = now = Date.now())}><RotateCcw size={15} /></button>
        <time>{new Date(now).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr</time>
        <span class="space"></span>
        <button onclick={() => platform.stopPresentation()}><X size={16} />Beenden</button>
      </footer>
    </div>
  {:else}
    <div class={['audience', { idle, blank }]}>
      <SlideFrame title="Präsentation" mode="single" render={deck.render} {base} step={{ index: deck.index, step: deck.step }} onmessage={message} />
      <!-- Sits above the slides so that the mouse pointer can hide and keys stay in this window. -->
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="cover" onclick={(e) => (e.clientX < innerWidth / 3 ? previous() : next())}></div>
    </div>
  {/if}
{/if}

<style>
  .audience { position: fixed; inset: 0; background: #000; } .audience.blank > :global(iframe) { visibility: hidden; }
  .cover { position: absolute; inset: 0; } .idle .cover { cursor: none; }
  .presenter { height: 100%; display: grid; grid-template: auto minmax(0, 1fr) auto / minmax(0, 3fr) minmax(0, 2fr); gap: 14px; padding: 14px; color: #e4e7eb; background: #17191d; color-scheme: dark; }
  .now { grid-row: 1 / 3; }
  section { display: flex; flex-direction: column; min-height: 0; }
  h2 { display: flex; justify-content: space-between; align-items: center; min-height: 28px; margin: 0 0 6px; font-size: 13px; font-weight: 600; color: #9aa2ac; }
  .stage { flex: 1; min-height: 0; container-type: size; }
  .stage > div { width: min(100cqw, 100cqh * var(--ratio)); aspect-ratio: var(--ratio); border-radius: 4px; overflow: hidden; }
  /* As tall as the slide needs, so that the notes get the rest. */
  .next .stage { flex: none; width: 100%; aspect-ratio: var(--ratio); max-height: 40vh; }
  .gone { opacity: .25; }
  .text { flex: 1; overflow: auto; white-space: pre-wrap; line-height: 1.45; user-select: text; }
  footer { grid-column: 1 / 3; display: flex; align-items: center; gap: 8px; font-size: 15px; }
  .space { flex: 1; } .timer { font-size: 24px; font-variant-numeric: tabular-nums; }
</style>
