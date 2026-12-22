<script lang="ts">
  import { onMount } from 'svelte'
  import { Columns2, FilePlus, FolderOpen, Image, PanelLeft, PanelRight, Play, Plus, Save, SlidersHorizontal, SquarePlus, StickyNote, Upload, X } from '@lucide/svelte'
  import { app } from './lib/app.svelte'
  import ExportDialog from './components/ExportDialog.svelte'
  import Menu from './components/Menu.svelte'
  import Panel from './components/Panel.svelte'
  import Sidebar from './components/Sidebar.svelte'
  import SlideFrame from './components/SlideFrame.svelte'

  let ready = $state(false)
  let resizing = $state(false)
  let split = $state<HTMLElement>()
  onMount(() => {
    app.start().then(() => (ready = true))
  })

  const tab = $derived(app.current)
  const render = $derived(tab?.render)
  const mod = $derived(app.mac ? '⌘' : 'Strg+')
  const words = $derived.by(() => {
    void render
    return tab ? (tab.text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0) : 0
  })

  const attachEditor = (node: HTMLElement) => app.attach(node)

  const resize = (which: 'sidebar' | 'preview') => (event: PointerEvent) => {
    const start = event.clientX
    const { sidebarWidth, previewWidth } = app.settings
    const width = split!.clientWidth
    const move = (e: PointerEvent) => {
      if (which === 'sidebar') app.settings.sidebarWidth = Math.min(480, Math.max(160, sidebarWidth + e.clientX - start))
      else app.settings.previewWidth = Math.min(75, Math.max(20, previewWidth - ((e.clientX - start) / width) * 100))
    }
    // The frames would otherwise swallow the pointer.
    resizing = true
    addEventListener('pointermove', move)
    addEventListener('pointerup', () => {
      resizing = false
      removeEventListener('pointermove', move)
      app.update({ sidebarWidth: app.settings.sidebarWidth, previewWidth: app.settings.previewWidth })
    }, { once: true })
  }

  const noFile = (event: DragEvent) => event.preventDefault()
</script>

<svelte:window ondragover={noFile} ondrop={noFile} />

{#if ready}
  <div class={['app', { resizing }]} style:--editor-size="{app.settings.fontSize}px">
    <div class="toolbar" role="toolbar" aria-label="Werkzeuge">
      <button title="Seitenleiste" aria-label="Seitenleiste" class={{ on: !!app.settings.sidebar }} onclick={() => app.toggleSidebar(app.settings.sidebar ?? 'slides')}><PanelLeft size={17} /></button>
      <button title="Neu ({mod}N)" aria-label="Neu" onclick={() => app.newFile()}><FilePlus size={17} /></button>
      <button title="Öffnen ({mod}O)" aria-label="Öffnen" onclick={() => app.run('open')}><FolderOpen size={17} /></button>
      <button title="Speichern ({mod}S)" aria-label="Speichern" disabled={!tab?.dirty && !!tab?.path} onclick={() => app.save()}><Save size={17} /></button>
      <i></i>
      <button disabled={!tab} title="Neue Folie nach der aktuellen" onclick={() => app.newSlide()}><SquarePlus size={17} />Folie</button>
      <button disabled={!tab} title="Zwei Spalten einfügen" aria-label="Zwei Spalten" onclick={() => app.insert('columns')}><Columns2 size={17} /></button>
      <button disabled={!tab} title="Bild einfügen" aria-label="Bild" onclick={() => app.chooseImages()}><Image size={17} /></button>
      <button disabled={!tab} title="Sprechernotiz einfügen" aria-label="Sprechernotiz" onclick={() => app.insert('note')}><StickyNote size={17} /></button>
      <Menu label="Mehr einfügen" disabled={!tab} items={[
        { label: 'Titelfolie', run: () => app.newSlide('title') },
        { label: 'Tabelle', run: () => app.insert('table') },
        { label: 'Code-Block', run: () => app.insert('code') },
        { label: 'Formel', run: () => app.insert('math') }
      ]}>{#snippet trigger()}<Plus size={17} />{/snippet}</Menu>
      <span class="space"></span>
      <button title="Marp-Einstellungen" aria-label="Marp-Einstellungen" class={{ on: app.settings.panel }} onclick={() => app.run('toggle-panel')}><SlidersHorizontal size={17} />Design</button>
      <button title="Vorschau" aria-label="Vorschau" class={{ on: app.settings.preview }} onclick={() => app.run('toggle-preview')}><PanelRight size={17} /></button>
      <button disabled={!tab} title="Exportieren ({mod}E)" onclick={() => app.run('export')}><Upload size={17} />Export</button>
      <Menu label="Präsentieren" primary disabled={render?.mode !== 'slides'} items={[
        { label: 'Vollbild', hint: 'F5', run: () => app.present(false) },
        { label: 'Mit Referentenansicht', hint: app.mac ? '⇧F5' : 'Umschalt+F5', run: () => app.present(true) }
      ]}>{#snippet trigger()}<Play size={15} />Präsentieren{/snippet}</Menu>
    </div>

    <div class="main">
      {#if app.settings.sidebar}
        <div class="sidebar" style:width="{app.settings.sidebarWidth}px"><Sidebar /></div>
        <div class="grip" role="separator" aria-orientation="vertical" onpointerdown={resize('sidebar')}></div>
      {/if}
      <div class="center" bind:this={split}>
        <div class="left">
          <div class="tabs" role="tablist" aria-label="Geöffnete Dokumente">
            {#each app.tabs as item (item.id)}
              <div class={['tab', { current: item === tab }]}>
                <button role="tab" aria-selected={item === tab} title={item.path ?? 'Noch nicht gespeichert'} onclick={() => app.activate(item)}
                  onauxclick={(e) => e.button === 1 && app.closeTab(item)}>
                  {item.name}{#if item.dirty}<span class="dot" title="Ungespeicherte Änderungen"></span>{/if}
                </button>
                <button class="close" aria-label="{item.name} schließen" onclick={() => app.closeTab(item)}><X size={13} /></button>
              </div>
            {/each}
          </div>
          {#if tab?.conflict}
            <div class="notice" role="alert">Die Datei wurde außerhalb des Editors geändert. <button onclick={() => app.save()}>Klären …</button></div>
          {/if}
          <div class={['editor', { hidden: !tab }]} {@attach attachEditor}></div>
          {#if !tab}
            <div class="empty">
              <p>Kein Dokument geöffnet</p>
              <button class="primary" onclick={() => app.newFile()}><FilePlus size={16} />Neue Präsentation</button>
              <button onclick={() => app.run('open')}><FolderOpen size={16} />Datei öffnen</button>
            </div>
          {/if}
        </div>
        {#if app.settings.preview}
          <div class="grip" role="separator" aria-orientation="vertical" onpointerdown={resize('preview')}></div>
          <div class="preview" style:width="{app.settings.previewWidth}%">
            {#if tab}
              <SlideFrame title="Vorschau" mode="preview" render={tab.render} base={app.frameBase(tab)} active={tab.slide} reveal={app.reveal} line={app.previewLine} dark={app.dark}
                onmessage={(message) => {
                  if (message.type === 'select') app.goToSlide(message.index)
                  if (message.type === 'visible') app.goToSlide(message.index, false)
                  if (message.type === 'link') app.followLink(message.href)
                }} />
            {/if}
          </div>
        {/if}
      </div>
      {#if app.settings.panel}<Panel />{/if}
    </div>

    <div class="status">
      {#if tab}
        <span>{tab.dirty ? (tab.path ? 'Nicht gespeichert' : 'Noch nicht gespeichert, Entwurf gesichert') : tab.path ? 'Gespeichert' : 'Neues Dokument'}</span>
        {#if render?.error}<span class="error" role="alert" title={render.error}>{render.error}</span>{/if}
        <span class="space"></span>
        {#if render?.mode === 'slides'}<span>Folie {tab.slide + 1} von {render.html.length}</span>{/if}
        <span>{words} {words === 1 ? 'Wort' : 'Wörter'}</span>
      {/if}
    </div>
  </div>
  <ExportDialog />
{/if}

<div class="toasts" role="status">
  {#each app.toasts as toast (toast.id)}
    <div class="toast"><span>{toast.text}</span>{#if toast.action}<button onclick={toast.action.run}>{toast.action.label}</button>{/if}</div>
  {/each}
</div>

<style>
  .app { height: 100%; display: flex; flex-direction: column; }
  .resizing :global(iframe) { pointer-events: none; }
  .resizing { cursor: col-resize; }
  .toolbar { display: flex; align-items: center; gap: 2px; padding: 5px 8px; border-bottom: 1px solid var(--border); overflow: hidden; }
  .toolbar i { width: 1px; height: 18px; margin: 0 6px; background: var(--border); }
  .space { flex: 1; }
  .main { flex: 1; min-height: 0; display: flex; }
  .sidebar { flex: none; }
  .grip { flex: none; width: 5px; margin: 0 -2px; z-index: 2; cursor: col-resize; background: linear-gradient(var(--border), var(--border)) center / 1px 100% no-repeat; }
  .grip:hover, .resizing .grip:active { background-size: 3px 100%; }
  .center { flex: 1; min-width: 0; display: flex; }
  .left { flex: 1; min-width: 0; display: flex; flex-direction: column; background: var(--surface); }
  .preview { flex: none; min-width: 0; }
  .tabs { display: flex; flex: none; overflow-x: auto; scrollbar-width: none; background: var(--chrome); border-bottom: 1px solid var(--border); }
  .tab { display: flex; align-items: center; flex: none; max-width: 220px; padding-right: 4px; border-right: 1px solid var(--border); color: var(--muted); }
  .tab.current { background: var(--surface); color: var(--text); box-shadow: inset 0 2px var(--accent); }
  .tab button { border-radius: 0; min-width: 0; background: none !important; }
  .tab > button:first-child { padding: 7px 4px 7px 12px; }
  .tab .close { padding: 3px; border-radius: 4px; opacity: .6; } .tab .close:hover { opacity: 1; background: var(--hover) !important; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
  .editor { flex: 1; min-height: 0; user-select: text; } .hidden { display: none; }
  .empty { flex: 1; display: flex; flex-direction: column; gap: 8px; align-items: center; justify-content: center; color: var(--muted); }
  .notice { display: flex; align-items: center; gap: 8px; padding: 5px 12px; background: light-dark(#fff3d6, #45360f); } .notice button { text-decoration: underline; }
  .status { display: flex; gap: 16px; padding: 4px 12px; border-top: 1px solid var(--border); color: var(--muted); font-size: 12px; }
  .status span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .status .error { color: var(--danger); }
  .toasts { position: fixed; right: 16px; bottom: 36px; display: grid; gap: 8px; justify-items: end; z-index: 10; }
  .toast { display: flex; align-items: center; gap: 12px; max-width: 420px; padding: 9px 14px; border-radius: 8px; background: light-dark(#23282e, #e8eaed); color: light-dark(#fff, #1b1d21); box-shadow: 0 6px 24px #0004; }
  .toast button { color: light-dark(#7fe0d6, #0a7d74); font-weight: 600; } .toast button:hover { background: #8883; }
</style>
