<script lang="ts">
  import { FolderOpen, ImageOff } from '@lucide/svelte'
  import { basename, fileUrl, resolveReference } from '../../../shared/paths'
  import { app } from '../lib/app.svelte'
  import { platform } from '../lib/platform'
  import { imageReferences } from '../lib/slides'
  import FileTree from './FileTree.svelte'
  import SlideFrame from './SlideFrame.svelte'

  const tab = $derived(app.current)
  const slides = $derived(app.settings.sidebar === 'slides')
  let references = $state.raw<{ ref: string; path: string | null; exists: boolean }[]>([])
  const used = $derived(new Set(references.flatMap((entry) => (entry.path ? [entry.path] : []))))

  // Follows the rendered text, which is already debounced.
  $effect(() => {
    if (slides || !tab?.render) return void (references = [])
    void app.tree
    const base = tab.baseDir
    const found = imageReferences(tab.text).map((ref) => ({ ref, path: resolveReference(ref, base), exists: true }))
    let stale = false
    platform.exists(found.map((entry) => entry.path ?? '')).then((exists) => {
      if (!stale) references = found.map((entry, i) => ({ ...entry, exists: entry.path ? exists[i] : /^https?:/i.test(entry.ref) }))
    })
    return () => (stale = true)
  })
</script>

<aside>
  <div class="switch" role="tablist">
    <button role="tab" aria-selected={slides} class={{ on: slides }} onclick={() => app.update({ sidebar: 'slides' })}>Folien</button>
    <button role="tab" aria-selected={!slides} class={{ on: !slides }} onclick={() => app.update({ sidebar: 'files' })}>Dateien</button>
  </div>

  {#if slides}
    <div class="fill">
      {#if tab?.render?.mode === 'slides'}
        <SlideFrame
          title="Folienübersicht" mode="thumbs" render={tab.render} base={app.frameBase(tab)} active={tab.slide} reveal={app.reveal} dark={app.dark}
          onmessage={(message) => {
            if (message.type === 'select') app.goToSlide(message.index)
            if (message.type === 'move') app.moveSlide(message.from, message.to)
          }}
        />
      {:else if tab?.render}
        <p class="hint">Dieses Dokument ist ein normaler Markdown-Text ohne Folien.</p>
        <button class="primary center" onclick={() => app.makeMarp()}>In Präsentation umwandeln</button>
      {/if}
    </div>
  {:else}
    <div class="fill scroll">
      {#if app.settings.workspace}
        <div class="folder">
          <strong title={app.settings.workspace}>{basename(app.settings.workspace)}</strong>
          <button title="Anderen Ordner öffnen" aria-label="Anderen Ordner öffnen" onclick={() => app.run('open-folder')}><FolderOpen size={15} /></button>
        </div>
        <FileTree nodes={app.tree} {used} />
        {#if !app.tree.length}<p class="hint">Der Ordner ist leer.</p>{/if}
      {:else}
        <p class="hint">Öffne einen Ordner, um seine Dateien und Bilder hier zu sehen.</p>
        <button class="primary center" onclick={() => app.run('open-folder')}><FolderOpen size={15} />Ordner öffnen</button>
      {/if}
      {#if references.length}
        <div class="folder"><strong>Bilder im Dokument</strong></div>
        <ul>
          {#each references as entry (entry.ref)}
            <li class={{ missing: !entry.exists }} title={entry.exists ? entry.ref : `Nicht gefunden: ${entry.ref}`}>
              {#if entry.exists && entry.path}
                <img src={fileUrl(entry.path)} alt="" />
              {:else}<ImageOff size={16} />{/if}
              <span>{decodeURIComponent(entry.ref.replace(/%(?![\da-f]{2})/gi, '%25'))}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</aside>

<style>
  aside { display: flex; flex-direction: column; height: 100%; min-width: 0; background: var(--chrome); }
  .switch { display: flex; gap: 4px; padding: 6px 8px; border-bottom: 1px solid var(--border); }
  .switch button { flex: 1; justify-content: center; }
  .fill { flex: 1; min-height: 0; }
  .scroll { overflow: auto; padding-bottom: 16px; }
  .folder { display: flex; align-items: center; justify-content: space-between; padding: 10px 6px 4px 12px; }
  .folder strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hint { color: var(--muted); padding: 12px 14px 6px; margin: 0; }
  .center { margin: 6px 14px; }
  ul { list-style: none; margin: 0; padding: 2px 12px; }
  li { display: flex; align-items: center; gap: 8px; padding: 3px 0; }
  li img { width: 28px; height: 20px; object-fit: cover; border-radius: 3px; border: 1px solid var(--border); }
  li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .missing { color: var(--danger); }
</style>
