<script lang="ts">
  import { onMount } from 'svelte'
  import { Columns2, FilePlus, FolderOpen, Image, Paintbrush, Palette as PaletteIcon, PanelLeft, PanelRight, Play, Plus, Save, Share, SquarePlus, StickyNote, Workflow, X } from '@lucide/svelte'
  import { PALETTES, type Palette } from '../../shared/types'
  import { app } from './lib/app.svelte'
  import ExportDialog from './components/ExportDialog.svelte'
  import DiagramEditor from './components/DiagramEditor.svelte'
  import Menu from './components/Menu.svelte'
  import Panel from './components/Panel.svelte'
  import Sidebar from './components/Sidebar.svelte'
  import SlideFrame from './components/SlideFrame.svelte'
  import Welcome from './components/Welcome.svelte'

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

  // Before the frames below read the colours.
  $effect.pre(() => {
    if (ready) document.documentElement.dataset.palette = app.settings.palette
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
      <div class="group">
        <button title="Seitenleiste" aria-label="Seitenleiste" class={{ on: !!app.settings.sidebar }} onclick={() => app.toggleSidebar(app.settings.sidebar ?? 'slides')}><PanelLeft size={18} /></button>
        <button title="Neu ({mod}N)" aria-label="Neu" onclick={() => app.newFile()}><FilePlus size={18} /></button>
        <button title="Öffnen ({mod}O)" aria-label="Öffnen" onclick={() => app.run('open')}><FolderOpen size={18} /></button>
        <button title="Speichern ({mod}S)" aria-label="Speichern" disabled={!tab?.dirty && !!tab?.path} onclick={() => app.save()}><Save size={18} /></button>
      </div>
      <div class="group">
        <button class="tint" style="--c: 165" disabled={!tab} title="Neue Folie nach der aktuellen" aria-label="Neue Folie" onclick={() => app.newSlide()}><SquarePlus size={18} /><span class="label">Folie</span></button>
        <button class="tint" style="--c: 295" disabled={!tab} title="Mermaid-Diagramm einfügen oder bearbeiten" aria-label="Diagramm" onclick={() => app.openDiagram()}><Workflow size={18} /><span class="label">Diagramm</span></button>
        <button class="tint" style="--c: 25" disabled={!tab} title="Bild einfügen" aria-label="Bild" onclick={() => app.chooseImages()}><Image size={18} /><span class="label">Bild</span></button>
        <button class="tint" style="--c: 250" disabled={!tab} title="Zwei Spalten einfügen" aria-label="Zwei Spalten" onclick={() => app.insert('columns')}><Columns2 size={18} /></button>
        <button class="tint" style="--c: 75" disabled={!tab} title="Sprechernotiz einfügen" aria-label="Sprechernotiz" onclick={() => app.insert('note')}><StickyNote size={18} /></button>
        <Menu label="Mehr einfügen" disabled={!tab} items={[
          { label: 'Titelfolie', run: () => app.newSlide('title') },
          { label: 'Tabelle', run: () => app.insert('table') },
          { label: 'Code-Block', run: () => app.insert('code') },
          { label: 'Formel', run: () => app.insert('math') }
        ]}>{#snippet trigger()}<Plus size={18} />{/snippet}</Menu>
      </div>
      <span class="space"></span>
      <div class="group">
        <button class={['tint', { on: app.settings.panel }]} style="--c: 345" title="Marp-Einstellungen" aria-label="Marp-Einstellungen" onclick={() => app.run('toggle-panel')}><PaletteIcon size={18} /><span class="label">Design</span></button>
        <button title="Vorschau" aria-label="Vorschau" class={{ on: app.settings.preview }} onclick={() => app.run('toggle-preview')}><PanelRight size={18} /></button>
        <button disabled={!tab} title="Exportieren ({mod}E)" aria-label="Exportieren" onclick={() => app.run('export')}><Share size={18} /><span class="label">Export</span></button>
      </div>
      <Menu label="Präsentieren" primary disabled={render?.mode !== 'slides'} items={[
        { label: 'Vollbild', hint: 'F5', run: () => app.present(false) },
        { label: 'Mit Referentenansicht', hint: app.mac ? '⇧F5' : 'Umschalt+F5', run: () => app.present(true) }
      ]}>{#snippet trigger()}<Play size={15} fill="currentColor" />Präsentieren{/snippet}</Menu>
    </div>

    <div class="main">
      {#if app.settings.sidebar}
        <div class="sidebar card" style:width="{app.settings.sidebarWidth}px"><Sidebar /></div>
        <div class="grip" role="separator" aria-orientation="vertical" onpointerdown={resize('sidebar')}></div>
      {/if}
      <div class="center" bind:this={split}>
        <div class="left card">
          {#if app.tabs.length}
            <div class="tabs" role="tablist" aria-label="Geöffnete Dokumente">
              {#each app.tabs as item (item.id)}
                <div class={['tab', { current: item === tab }]}>
                  <button role="tab" aria-selected={item === tab} title={item.path ?? 'Noch nicht gespeichert'} onclick={() => app.activate(item)}
                    onauxclick={(e) => e.button === 1 && app.closeTab(item)}>
                    <span class="name">{item.name}</span>{#if item.dirty}<span class="dot" title="Ungespeicherte Änderungen"></span>{/if}
                  </button>
                  <button class="close" aria-label="{item.name} schließen" onclick={() => app.closeTab(item)}><X size={13} /></button>
                </div>
              {/each}
            </div>
          {/if}
          {#if tab?.conflict}
            <div class="notice" role="alert">Die Datei wurde außerhalb des Editors geändert. <button onclick={() => app.save()}>Klären …</button></div>
          {/if}
          <div class={['editor', { hidden: !tab }]} {@attach attachEditor}></div>
          {#if !tab}<Welcome />{/if}
        </div>
        {#if app.settings.preview && tab}
          <div class="grip" role="separator" aria-orientation="vertical" onpointerdown={resize('preview')}></div>
          <div class="preview card" style:width="{app.settings.previewWidth}%">
            <SlideFrame title="Vorschau" mode="preview" render={tab.render} base={app.frameBase(tab)} active={tab.slide} reveal={app.reveal} line={app.previewLine} dark={app.dark} palette={app.settings.palette}
              onmessage={(message) => {
                if (message.type === 'select') app.goToSlide(message.index)
                if (message.type === 'visible') app.goToSlide(message.index, false)
                if (message.type === 'link') app.followLink(message.href)
                if (message.type === 'diagram') app.editDiagram(message.index)
              }} />
          </div>
        {/if}
      </div>
      {#if app.settings.panel}<Panel />{/if}
    </div>

    <div class="status">
      {#if tab}
        <span class={['state', { open: tab.dirty }]}>{tab.dirty ? (tab.path ? 'Nicht gespeichert' : 'Noch nicht gespeichert, Entwurf gesichert') : tab.path ? 'Gespeichert' : 'Neues Dokument'}</span>
        {#if render?.error}<span class="error" role="alert" title={render.error}>{render.error}</span>{/if}
        <span class="space"></span>
        {#if render?.mode === 'slides'}<span>Folie {tab.slide + 1} von {render.html.length}</span>{/if}
        <span>{words} {words === 1 ? 'Wort' : 'Wörter'}</span>
      {:else}<span class="space"></span>{/if}
      <Menu label="Farbwelt" items={(Object.keys(PALETTES) as Palette[]).map((name) => ({
        label: PALETTES[name], hint: app.settings.palette === name ? '✓' : '', run: () => app.update({ palette: name })
      }))}>{#snippet trigger()}<Paintbrush size={13} />{PALETTES[app.settings.palette]}{/snippet}</Menu>
    </div>
  </div>
  <ExportDialog />
  {#if app.diagram}<DiagramEditor source={app.diagram.code} isNew={!app.diagram.block} onclose={(code) => app.closeDiagram(code)} />{/if}
{/if}

<div class="toasts" role="status">
  {#each app.toasts as toast (toast.id)}
    <div class="toast"><span>{toast.text}</span>{#if toast.action}<button onclick={toast.action.run}>{toast.action.label}</button>{/if}</div>
  {/each}
</div>

<style>
  .app { height: 100%; display: flex; flex-direction: column; padding: 0 10px; container-type: inline-size; }
  .resizing :global(iframe) { pointer-events: none; }
  .resizing { cursor: col-resize; }
  .toolbar { display: flex; align-items: center; gap: 10px; padding: 10px 0; flex: none; }
  .group { display: flex; align-items: center; gap: 2px; padding: 3px; border-radius: 14px; background: color-mix(in srgb, var(--surface) 72%, transparent); box-shadow: 0 1px 3px oklch(.4 .05 var(--h) / .08); }
  @container (max-width: 1040px) { .label { display: none; } }
  .space { flex: 1; }
  .main { flex: 1; min-height: 0; display: flex; }
  .sidebar { flex: none; }
  .grip { flex: none; width: 10px; cursor: col-resize; display: grid; place-items: center; }
  .grip::after { content: ''; width: 4px; height: 36px; border-radius: 4px; background: var(--faint); opacity: 0; transition: opacity .15s, height .15s; }
  .grip:hover::after, .resizing .grip:active::after { opacity: .7; height: 56px; }
  .center { flex: 1; min-width: 0; display: flex; }
  .left { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .preview { --back: var(--chrome); flex: none; min-width: 0; }
  .tabs { display: flex; gap: 4px; flex: none; overflow-x: auto; scrollbar-width: none; padding: 7px 8px 5px; }
  .tab { display: flex; align-items: center; flex: none; max-width: 230px; padding-right: 5px; border-radius: 99px; color: var(--muted); transition: background-color .12s; }
  .tab:hover { background: var(--soft); }
  .tab.current { background: var(--hover); color: var(--accent); }
  .tab button { min-width: 0; background: none !important; }
  .tab > button:first-child { padding: 5px 5px 5px 14px; }
  .name { overflow: hidden; text-overflow: ellipsis; }
  .tab .close { padding: 3px; border-radius: 50%; opacity: .55; } .tab .close:hover { opacity: 1; background: color-mix(in srgb, currentColor 16%, transparent) !important; }
  .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: light-dark(#ef8354, #ffa67d); }
  .editor { flex: 1; min-height: 0; user-select: text; } .hidden { display: none; }
  .notice { display: flex; align-items: center; gap: 8px; margin: 0 8px 6px; padding: 5px 14px; border-radius: 12px; background: light-dark(#fff0cc, #4a3a12); } .notice button { text-decoration: underline; }
  .status { display: flex; align-items: center; gap: 18px; height: 30px; padding: 0 2px 2px 8px; color: var(--muted); font-size: 12px; font-weight: 600; flex: none; }
  .status :global(> button) { padding: 2px 9px; font-size: 12px; }
  .status span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .status .error { color: var(--danger); }
  .state::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 7px; border-radius: 50%; background: light-dark(#3aa76d, #6fd79f); } .state.open::before { background: light-dark(#ef8354, #ffa67d); }
  .toasts { position: fixed; right: 20px; bottom: 42px; display: grid; gap: 8px; justify-items: end; z-index: 10; }
  .toast { display: flex; align-items: center; gap: 12px; max-width: 440px; padding: 11px 18px; border-radius: 16px; background: light-dark(oklch(.3 .04 var(--h)), oklch(.93 .02 var(--h))); color: light-dark(#fff, #1b1d21); box-shadow: var(--shadow-high); animation: pop .22s ease-out; }
  .toast button { color: light-dark(oklch(.87 .1 var(--h)), oklch(.45 .11 var(--h))); } .toast button:hover { background: #8883; }
  @keyframes pop { from { opacity: 0; translate: 0 12px; } }
</style>
