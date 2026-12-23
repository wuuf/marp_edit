<script lang="ts">
  import { ChevronRight, File, FileText, Image, ImagePlus, Palette } from '@lucide/svelte'
  import type { FileNode } from '../../../shared/types'
  import { app } from '../lib/app.svelte'
  import Self from './FileTree.svelte'

  let { nodes, used, depth = 0 }: { nodes: FileNode[]; used: Set<string>; depth?: number } = $props()
  let open = $state<Record<string, boolean>>({})

  const click = (node: FileNode) => {
    if (node.kind === 'dir') open[node.path] = !open[node.path]
    else if (node.kind === 'markdown') app.openPaths([node.path])
  }
</script>

<ul>
  {#each nodes as node (node.path)}
    <li>
      <div class="row">
        <button
          class={['node', { current: app.current?.path === node.path, quiet: node.kind === 'other' || node.kind === 'css' }]}
          style:padding-left="{8 + depth * 14}px" title={node.path}
          aria-expanded={node.kind === 'dir' ? !!open[node.path] : undefined}
          onclick={() => click(node)}
          ondblclick={() => node.kind === 'image' && app.insertProjectImage(node.path)}
        >
          {#if node.kind === 'dir'}<span class={['chevron', { open: open[node.path] }]}><ChevronRight size={14} /></span>
          {:else if node.kind === 'markdown'}<span class="tint" style="--c: 165"><FileText size={15} /></span>
          {:else if node.kind === 'image'}<span class="tint" style="--c: 25"><Image size={15} /></span>
          {:else if node.kind === 'css'}<span class="tint" style="--c: 345"><Palette size={15} /></span>
          {:else}<File size={14} />{/if}
          <span class="name">{node.name}</span>
          {#if used.has(node.path)}<span class="used" title="Im aktuellen Dokument verwendet"></span>{/if}
        </button>
        {#if node.kind === 'image'}
          <button class="add" title="In das Dokument einfügen" aria-label="{node.name} einfügen" onclick={() => app.insertProjectImage(node.path)}><ImagePlus size={14} /></button>
        {/if}
      </div>
      {#if node.kind === 'dir' && open[node.path]}<Self nodes={node.children ?? []} {used} depth={depth + 1} />{/if}
    </li>
  {/each}
</ul>

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; position: relative; }
  .node { flex: 1; min-width: 0; margin: 0 6px; border-radius: 9px; padding-block: 5px; } .node:active { scale: 1 !important; }
  .node.current { background: var(--hover); color: var(--accent); }
  .node.quiet { color: var(--muted); }
  .name { overflow: hidden; text-overflow: ellipsis; }
  .tint { display: inline-flex; }
  .chevron { display: inline-flex; transition: transform .12s; }
  .chevron.open { transform: rotate(90deg); }
  .used { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
  .add { position: absolute; right: 10px; top: 2px; padding: 4px; background: var(--surface); opacity: 0; }
  .row:hover .add, .add:focus-visible { opacity: 1; }
</style>
