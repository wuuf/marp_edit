<script lang="ts">
  import { ChevronDown } from '@lucide/svelte'
  import type { Snippet } from 'svelte'

  let { label, items, primary = false, disabled = false, trigger }: {
    label: string
    items: { label: string; hint?: string; run: () => void }[]
    primary?: boolean
    disabled?: boolean
    trigger: Snippet
  } = $props()
  const id = $props.id()
  let menu: HTMLElement

  const keys = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const all = [...menu.querySelectorAll('button')]
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length].focus()
  }
</script>

<button class={{ primary }} {disabled} title={label} aria-label={label} popovertarget={id} style:anchor-name="--{id}" onkeydown={keys}>
  {@render trigger()}<ChevronDown size={13} />
</button>
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<menu bind:this={menu} {id} popover style:position-anchor="--{id}" onkeydown={keys}>
  {#each items as item (item.label)}
    <li><button onclick={() => { menu.hidePopover(); item.run() }}>{item.label}{#if item.hint}<kbd>{item.hint}</kbd>{/if}</button></li>
  {/each}
</menu>

<style>
  menu { position: fixed; inset: auto; top: anchor(bottom); left: anchor(left); position-try-fallbacks: flip-inline, flip-block, flip-block flip-inline; margin: 8px 0; padding: 6px; min-width: 200px; list-style: none; color: var(--text); background: var(--surface); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow-high); }
  menu button { width: 100%; padding: 8px 12px; justify-content: space-between; gap: 24px; }
  kbd { font: inherit; color: var(--faint); }
</style>
