<script lang="ts">
  import { FilePlus, FileText, FolderOpen, Workflow } from '@lucide/svelte'
  import { basename, dirname } from '../../../shared/paths'
  import { app } from '../lib/app.svelte'
</script>

<div class="welcome">
  <svg viewBox="0 0 260 150" width="260" aria-hidden="true">
    <g transform="rotate(-9 80 80)"><rect x="24" y="34" width="120" height="76" rx="12" fill="light-dark(#ffd9c7, #7a4a38)" /></g>
    <g transform="rotate(8 180 80)"><rect x="118" y="32" width="120" height="76" rx="12" fill="light-dark(#e3d8ff, #554a80)" /></g>
    <rect x="62" y="26" width="136" height="88" rx="14" fill="var(--surface)" stroke="var(--accent)" stroke-width="4" />
    <path d="M84 52h62M84 68h40" stroke="var(--accent)" stroke-width="7" stroke-linecap="round" />
    <circle cx="164" cy="82" r="15" fill="light-dark(#ffd166, #e0b040)" />
    <path d="M158 84q6 6 12 0" stroke="#5b4300" stroke-width="2.5" fill="none" stroke-linecap="round" /><circle cx="159.500" cy="78" r="1.800" fill="#5b4300" /><circle cx="168.500" cy="78" r="1.800" fill="#5b4300" />
    <path d="M130 114v14M108 142l22-14 22 14" stroke="var(--accent)" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
  <h1>Womit möchtest du loslegen?</h1>
  <div class="choices">
    <button class="tint" style="--c: 165" onclick={() => app.newFile()}><FilePlus size={26} />Neue Präsentation</button>
    <button class="tint" style="--c: 295" onclick={() => app.startWithDiagram()}><Workflow size={26} />Mit Diagramm starten</button>
    <button class="tint" style="--c: 25" onclick={() => app.run('open')}><FolderOpen size={26} />Datei öffnen</button>
  </div>
  {#if app.settings.recent.length}
    <h2>Zuletzt geöffnet</h2>
    <ul>
      {#each app.settings.recent.slice(0, 5) as path (path)}
        <li><button title={path} onclick={() => app.openPaths([path])}><FileText size={15} /><b>{basename(path)}</b><small>{basename(dirname(path))}</small></button></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .welcome { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; align-items: center; justify-content: safe center; gap: 14px; padding: 24px; }
  h1 { margin: 0; font-size: 23px; font-weight: 800; text-align: center; }
  h2 { margin: 14px 0 -6px; font-size: 13px; color: var(--muted); }
  .choices { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; }
  .choices button { flex-direction: column; gap: 10px; width: 158px; padding: 20px 8px; border-radius: 18px; background: color-mix(in oklch, var(--tone) 10%, transparent); }
  .choices button:hover { translate: 0 -2px; }
  ul { list-style: none; margin: 0; padding: 0; width: min(100%, 420px); }
  li button { width: 100%; } b { overflow: hidden; text-overflow: ellipsis; } small { margin-left: auto; color: var(--muted); }
</style>
