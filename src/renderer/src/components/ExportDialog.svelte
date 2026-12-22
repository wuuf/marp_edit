<script lang="ts">
  import type { ExportFormat, PdfNotes, PptxMode } from '../../../shared/types'
  import { app } from '../lib/app.svelte'

  let dialog: HTMLDialogElement
  let format = $state<ExportFormat>('pdf')
  let notes = $state<PdfNotes>('none')
  let pptx = $state<PptxMode>('editable')
  const slides = $derived(app.current?.render?.mode !== 'document')
  const FORMATS = [
    ['pdf', 'PDF', 'Zum Verteilen und Drucken'],
    ['pptx', 'PowerPoint', 'Zum Weiterbearbeiten, mit Notizen'],
    ['html', 'HTML', 'Eine Datei, läuft in jedem Browser'],
    ['png', 'PNG-Bilder', 'Ein Bild pro Folie, verlustfrei'],
    ['jpeg', 'JPEG-Bilder', 'Ein Bild pro Folie, kleinere Dateien']
  ] as const
  const formats = $derived(FORMATS.filter(([id]) => slides || id === 'pdf' || id === 'html'))

  $effect(() => {
    if (app.exportOpen) {
      if (!formats.some(([id]) => id === format)) format = 'pdf'
      dialog.showModal()
    } else dialog.close()
  })
</script>

<dialog bind:this={dialog} onclose={() => (app.exportOpen = false)} oncancel={(e) => app.exporting && e.preventDefault()} aria-labelledby="export-title">
  <form onsubmit={(e) => { e.preventDefault(); app.export(format, notes, pptx) }}>
    <h2 id="export-title">Exportieren</h2>
    <div class="formats">
      {#each formats as [id, label, hint] (id)}
        <label class={{ on: format === id }}><input type="radio" name="format" value={id} bind:group={format} disabled={app.exporting} /><span><b>{label}</b><small>{hint}</small></span></label>
      {/each}
    </div>
    {#if format === 'pdf' && slides}
      <label class="notes">Sprechernotizen
        <select bind:value={notes} disabled={app.exporting}>
          <option value="none">Weglassen</option>
          <option value="comments">Als Kommentar auf jeder Folie</option>
          <option value="pages">Unter jeder Folie (A4-Handout)</option>
        </select>
      </label>
    {/if}
    {#if format === 'pptx'}
      <label class="notes">Folien
        <select bind:value={pptx} disabled={app.exporting}>
          <option value="editable">Bearbeitbar (Texte, Listen, Tabellen, Bilder)</option>
          <option value="images">Als Bilder (sieht genau aus wie die Vorschau)</option>
        </select>
        {#if pptx === 'editable'}<small>Formeln bleiben Bilder. Umbrüche können leicht abweichen.</small>{/if}
      </label>
    {/if}
    <footer>
      <button type="button" disabled={app.exporting} onclick={() => (app.exportOpen = false)}>Abbrechen</button>
      <button class="primary" disabled={app.exporting}>{app.exporting ? 'Wird exportiert …' : 'Exportieren …'}</button>
    </footer>
  </form>
</dialog>

<style>
  dialog { width: 400px; padding: 20px; color: var(--text); background: var(--surface); border: 1px solid var(--border); border-radius: 12px; box-shadow: 0 16px 48px #0005; }
  dialog::backdrop { background: #0006; }
  h2 { margin: 0 0 12px; font-size: 16px; }
  .formats { display: grid; gap: 2px; }
  .formats label { display: flex; gap: 10px; align-items: center; padding: 7px 10px; border-radius: 8px; }
  .formats label.on { background: var(--hover); }
  b { display: block; font-weight: 600; } small { color: var(--muted); font-size: 12px; }
  .notes { display: grid; gap: 4px; margin-top: 12px; }
  footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
</style>
