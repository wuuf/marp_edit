<script lang="ts">
  import { ImagePlus, Plus, X } from '@lucide/svelte'
  import { app } from '../lib/app.svelte'
  import { getDirective, getSlideDirective, isMarp, slideRanges, type DirectiveValue } from '../lib/slides'

  const tab = $derived(app.current)
  let scope = $state<'all' | 'slide'>('all')

  const text = $derived.by(() => {
    void tab?.version
    void tab?.render
    return tab?.text ?? ''
  })
  const marp = $derived(isMarp(text))
  const range = $derived(tab?.render?.mode === 'slides' ? slideRanges(text, tab.render.lines)[tab.slide] : undefined)
  const all = (key: string) => getDirective(text, key) ?? ''
  const here = (key: string) => (range ? (getSlideDirective(text, range, key) ?? '') : '')
  const value = $derived((key: string) => (scope === 'all' ? all(key) : here(key)))

  const set = (key: string, next: DirectiveValue | null) => {
    const clean = next === '' ? null : next
    if (scope === 'all') app.setDirective(key, clean)
    else app.setSlideDirective(key, clean)
  }
  const themes = $derived([...new Set([...(tab?.render?.themes ?? ['default', 'gaia', 'uncover']), all('theme') || 'default'])])
  const classes = $derived(value('class').split(/\s+/).filter(Boolean))
  const toggleClass = (name: string, on: boolean) => set('class', (on ? [...classes, name] : classes.filter((c) => c !== name)).join(' '))
  const hex = (color: string) => (/^#[\da-f]{6}$/i.test(color) ? color : /^#[\da-f]{3}$/i.test(color) ? '#' + [...color.slice(1)].map((c) => c + c).join('') : null)
  // One undo step per chosen colour instead of one for every movement in the colour picker.
  const COLORS = [['backgroundColor', 'Hintergrundfarbe', '#ffffff'], ['color', 'Textfarbe', '#222222']] as const
</script>

<aside aria-label="Marp-Einstellungen">
  <header><strong>Marp-Einstellungen</strong><button title="Schließen" aria-label="Schließen" onclick={() => app.update({ panel: false })}><X size={15} /></button></header>
  {#if !tab}
    <p>Kein Dokument geöffnet.</p>
  {:else if !marp}
    <p>Dieses Dokument ist noch keine Präsentation.</p>
    <button class="primary" onclick={() => app.makeMarp()}>In Präsentation umwandeln</button>
  {:else}
    <div class="scope" role="radiogroup" aria-label="Geltungsbereich">
      <button role="radio" aria-checked={scope === 'all'} class={{ on: scope === 'all' }} onclick={() => (scope = 'all')}>Alle Folien</button>
      <button role="radio" aria-checked={scope === 'slide'} class={{ on: scope === 'slide' }} onclick={() => (scope = 'slide')}>Nur Folie {tab.slide + 1}</button>
    </div>

    {#if scope === 'all'}
      <label>Theme
        <span class="line">
          <select aria-label="Theme" value={all('theme') || 'default'} onchange={(e) => set('theme', e.currentTarget.value)}>
            {#each themes as name (name)}<option>{name}</option>{/each}
          </select>
          <button title="Eigenes CSS-Theme hinzufügen" aria-label="Eigenes CSS-Theme hinzufügen" onclick={() => app.addTheme()}><Plus size={15} /></button>
        </span>
      </label>
      <label>Foliengröße
        <select value={all('size') || '16:9'} onchange={(e) => set('size', e.currentTarget.value === '16:9' ? null : e.currentTarget.value)}>
          <option value="16:9">16:9 (Breitbild)</option><option value="4:3">4:3</option>
          {#if all('size') && !['16:9', '4:3'].includes(all('size'))}<option>{all('size')}</option>{/if}
        </select>
      </label>
      <label class="check"><input type="checkbox" checked={all('paginate') === 'true'} onchange={(e) => set('paginate', e.currentTarget.checked || null)} />Seitenzahlen anzeigen</label>
    {:else}
      <label>Seitenzahl
        <select value={here('paginate')} onchange={(e) => set('paginate', e.currentTarget.value === '' ? null : ['true', 'false'].includes(e.currentTarget.value) ? e.currentTarget.value === 'true' : e.currentTarget.value)}>
          <option value="">Wie übrige Folien</option><option value="true">Anzeigen</option><option value="false">Ausblenden</option><option value="skip">Nicht mitzählen</option>
        </select>
      </label>
    {/if}

    <label>Kopfzeile<input value={value('header')} onchange={(e) => set('header', e.currentTarget.value)} /></label>
    <label>Fußzeile<input value={value('footer')} onchange={(e) => set('footer', e.currentTarget.value)} /></label>

    {#each COLORS as [key, label, fallback] (key)}
      <label>{label}
        <span class="line">
          <input type="color" aria-label="{label} wählen" value={hex(value(key)) ?? fallback} onchange={(e) => set(key, e.currentTarget.value)} />
          <input aria-label={label} value={value(key)} placeholder="aus dem Theme" onchange={(e) => set(key, e.currentTarget.value.trim())} />
          {#if value(key)}<button title="Zurücksetzen" aria-label="{label} zurücksetzen" onclick={() => set(key, null)}><X size={14} /></button>{/if}
        </span>
      </label>
    {/each}

    <div class="field">Hintergrundbild
      <span class="line">
        <button class="outline" onclick={() => app.setBackgroundImage(scope)}><ImagePlus size={15} />{value('backgroundImage') ? 'Ersetzen …' : 'Auswählen …'}</button>
        {#if value('backgroundImage')}<button title="Entfernen" aria-label="Hintergrundbild entfernen" onclick={() => set('backgroundImage', null)}><X size={14} /></button>{/if}
      </span>
    </div>

    <div class="field">Darstellung
      <label class="check"><input type="checkbox" checked={classes.includes('lead')} onchange={(e) => toggleClass('lead', e.currentTarget.checked)} />Titelfolie (lead)</label>
      <label class="check"><input type="checkbox" checked={classes.includes('invert')} onchange={(e) => toggleClass('invert', e.currentTarget.checked)} />Dunkle Farben (invert)</label>
    </div>
  {/if}
</aside>

<style>
  aside { width: 250px; flex: none; overflow: auto; padding: 8px 14px 20px; border-left: 1px solid var(--border); display: flex; flex-direction: column; gap: 12px; }
  header { display: flex; justify-content: space-between; align-items: center; margin-right: -8px; }
  p { margin: 0; color: var(--muted); }
  label, .field { display: flex; flex-direction: column; gap: 4px; color: var(--muted); }
  label :global(input), label select { color: var(--text); }
  .check { flex-direction: row; align-items: center; gap: 8px; color: var(--text); }
  .line { display: flex; gap: 6px; align-items: center; color: var(--text); }
  .line input[type='color'] { flex: none; width: 34px; height: 28px; padding: 2px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); }
  .outline { border: 1px solid var(--border); background: var(--surface); }
  .scope { display: flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--hover); }
  .scope button { flex: 1; justify-content: center; }
  .scope .on { background: var(--surface); }
</style>
