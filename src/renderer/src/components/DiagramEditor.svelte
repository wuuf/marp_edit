<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, Code, Group, LayoutTemplate, Plus, Redo2, Square, Trash2, Undo2, ZoomIn, ZoomOut } from '@lucide/svelte'
  import {
    addNode, connect, getStyle, isFlowchart, parseFlowchart, removeGroup, removeNode, setStyle, writeFlowchart,
    type Direction, type FlowEdge, type FlowGroup, type FlowNode, type Flowchart, type Head, type Line, type Shape
  } from '../lib/flowchart'
  import type { Drawing } from '../lib/diagram'
  import { replaceText, TEMPLATES } from '../lib/mermaid'
  import { platform } from '../lib/platform'
  import { drawInWorker } from '../lib/renderer'

  let { source, isNew, onclose }: { source: string; isNew: boolean; onclose: (code: string | null) => void } = $props()

  type Selection = { kind: 'node'; id: string } | { kind: 'edge'; index: number } | { kind: 'group'; id: string }
  interface Box { x: number; y: number; w: number; h: number }

  const original = untrack(() => source)
  let code = $state(original)
  let past = $state.raw<string[]>([])
  let future = $state.raw<string[]>([])
  let selected = $state.raw<Selection | null>(null)
  let drawing = $state.raw<Drawing | null>(null)
  let error = $state('')
  /** Without a choice of its own the picture fits into the window. */
  let chosenZoom = $state<number | null>(null)
  let room = $state.raw({ w: 800, h: 600 })
  let codeOpen = $state(untrack(() => !!original && !isFlowchart(original)))
  let box = $state.raw<Box | null>(null)
  let editing = $state.raw<{ box: Box; value: string; apply: (value: string) => void } | null>(null)
  let pull = $state.raw<{ from: string; start: [number, number]; x: number; y: number; over: string | null; moved: boolean } | null>(null)

  let dialog: HTMLDialogElement
  let stage = $state<HTMLElement>()
  let paper = $state<HTMLElement>()

  const parsed = $derived.by((): { chart: Flowchart | null; reason: string } => {
    if (!isFlowchart(code)) return { chart: null, reason: '' }
    try {
      return { chart: parseFlowchart(code), reason: '' }
    } catch (problem) {
      return { chart: null, reason: (problem as Error).message }
    }
  })
  const chart = $derived(parsed.chart)
  // Written by our own rules, names in the picture are sure to match those in the model.
  const drawn = $derived(chart ? writeFlowchart(chart) : code)
  const node = $derived(selected?.kind === 'node' ? chart?.nodes.find((entry) => entry.id === (selected as { id: string }).id) : undefined)
  const edge = $derived(selected?.kind === 'edge' ? chart?.edges[selected.index] : undefined)
  const group = $derived(selected?.kind === 'group' ? chart?.groups.find((entry) => entry.id === (selected as { id: string }).id) : undefined)

  onMount(() => {
    dialog.showModal()
    dialog.focus()
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(stage!)
      room = { w: stage!.offsetWidth - 2 * parseFloat(style.paddingLeft) - 12, h: stage!.offsetHeight - 2 * parseFloat(style.paddingTop) - 12 }
      place()
    })
    observer.observe(stage!)
    return () => observer.disconnect()
  })

  // ---- Drawing -------------------------------------------------------------

  $effect(() => {
    const text = drawn
    if (!text.trim()) return void ((drawing = null), (error = ''))
    let stale = false
    drawInWorker(text, false).then((result) => {
      if (stale) return
      // While something is half typed, the last good picture stays.
      if ('error' in result) error = result.error
      else [drawing, error] = [result, '']
    })
    return () => (stale = true)
  })

  const edgeKeys = $derived.by(() => {
    const counts = new Map<string, number>()
    return (chart?.edges ?? []).map(({ from, to }) => {
      const pair = `L_${from}_${to}`
      counts.set(pair, (counts.get(pair) ?? -1) + 1)
      return `${pair}_${counts.get(pair)}`
    })
  })
  const find = (which: Selection | null): Element | null => {
    if (!which || !paper) return null
    if (which.kind === 'edge') return paper.querySelector(`.edge[data-id="${CSS.escape(edgeKeys[which.index] ?? '')}"]`)
    return paper.querySelector(`.${which.kind === 'node' ? 'node' : 'cluster'}[data-id="${CSS.escape(which.id)}"]`)
  }
  const pick = (target: EventTarget | null): Selection | null => {
    const hit = (target as Element | null)?.closest?.('.node, .edge, .edgeLabel, .cluster')
    const id = hit?.getAttribute('data-id')
    if (!hit || !id || !chart) return null
    if (hit.matches('.node')) return chart.nodes.some((entry) => entry.id === id) ? { kind: 'node', id } : null
    if (hit.matches('.cluster')) return { kind: 'group', id }
    const index = edgeKeys.indexOf(id)
    return index < 0 ? null : { kind: 'edge', index }
  }
  const boxOf = (element: Element): Box => {
    const [a, b] = [element.getBoundingClientRect(), paper!.getBoundingClientRect()]
    return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height }
  }

  /** Marks the selection in the picture and puts the handles around it. */
  const place = () => {
    paper?.querySelectorAll('.chosen').forEach((element) => element.classList.remove('chosen'))
    const element = find(selected)
    element?.classList.add('chosen')
    box = element ? boxOf(element) : null
  }
  $effect(() => {
    void [drawing, selected, zoom, edgeKeys]
    tick().then(place)
  })

  const zoom = $derived(chosenZoom ?? (drawing ? Math.max(0.45, Math.min(1, room.w / (drawing.width * 1.3), room.h / (drawing.height * 1.3))) : 1))
  const size = $derived(drawing ? { w: drawing.width * 1.3 * zoom, h: drawing.height * 1.3 * zoom } : null)
  const svg = $derived(drawing?.svg.replace(/^<svg([^>]*?)\swidth="[^"]*"/, '<svg$1 width="100%" height="100%"').replace(/max-width:[^;"]*;?/, '') ?? '')

  // ---- Changing ------------------------------------------------------------

  let lastKey = ''
  let lastTime = 0
  /** Changes with the same key in quick succession are one undo step. */
  const setCode = (next: string, key = '') => {
    if (next === code) return
    if (!key || key !== lastKey || Date.now() - lastTime > 1200) past = [...past, code]
    ;[lastKey, lastTime] = [key, Date.now()]
    future = []
    code = next
  }
  const change = (edit: (chart: Flowchart) => void, key = '') => {
    if (!chart) return
    const copy = structuredClone(chart)
    edit(copy)
    setCode(writeFlowchart(copy), key)
  }
  const travel = (back: boolean) => {
    const from = back ? past : future
    if (!from.length) return
    if (back) [future, past] = [[...future, code], past.slice(0, -1)]
    else [past, future] = [[...past, code], future.slice(0, -1)]
    code = from.at(-1)!
    lastKey = ''
    selected = null
    editing = null
  }
  const changeNode = (values: Partial<FlowNode>, key = '') => {
    const id = node!.id
    change((copy) => Object.assign(copy.nodes.find((entry) => entry.id === id)!, values), key)
  }
  const changeEdge = (values: Partial<FlowEdge>, key = '') => {
    const { index } = selected as { index: number }
    change((copy) => Object.assign(copy.edges[index], values), key)
  }
  const changeGroup = (values: Partial<FlowGroup>, key = '') => {
    const { id } = group!
    change((copy) => Object.assign(copy.groups.find((entry) => entry.id === id)!, values), key)
  }
  const add = (from?: string) => {
    let id = ''
    change((copy) => (id = addNode(copy, 'Neu', from)))
    selected = { kind: 'node', id }
    // Its text can be typed right away.
    editNext = true
  }
  let editNext = $state(false)
  $effect(() => {
    void drawing
    if (untrack(() => editNext) && find(untrack(() => selected))) {
      editNext = false
      tick().then(() => edit(selected))
    }
  })
  const addGroup = (member?: string) => {
    let id = ''
    change((copy) => {
      let i = 1
      while ([...copy.groups, ...copy.nodes].some((entry) => entry.id === `gruppe${i}`)) i++
      id = `gruppe${i}`
      const inside = copy.nodes.find((entry) => entry.id === member) ?? copy.nodes.find((entry) => entry.id === addNode(copy, 'Neu'))!
      copy.groups.push({ id, title: 'Gruppe', parent: inside.group })
      inside.group = id
    })
    selected = { kind: 'group', id }
  }
  const remove = () => {
    const target = selected
    if (!target) return
    change((copy) => {
      if (target.kind === 'node') removeNode(copy, target.id)
      else if (target.kind === 'group') removeGroup(copy, target.id)
      else copy.edges.splice(target.index, 1)
    })
    selected = null
  }

  /** Opens a text field right on the picture. */
  const edit = (which: Selection | null) => {
    const element = find(which)
    if (!element || !chart || !which) return
    selected = which
    const label = which.kind === 'edge' ? paper!.querySelector(`.edgeLabel[data-id="${CSS.escape(edgeKeys[which.index])}"]`) : null
    const area = boxOf(label ?? element)
    if (which.kind === 'node') {
      const entry = chart.nodes.find((other) => other.id === which.id)!
      editing = { box: area, value: entry.label ?? entry.id, apply: (value) => changeNode({ label: value }) }
    } else if (which.kind === 'edge') {
      editing = { box: { ...area, x: area.x + area.w / 2 - 70, w: 140, y: area.y + area.h / 2 - 18, h: 36 }, value: chart.edges[which.index].label, apply: (value) => changeEdge({ label: value }) }
    } else editing = { box: { ...area, h: 40 }, value: chart.groups.find((other) => other.id === which.id)!.title, apply: (value) => changeGroup({ title: value }) }
  }
  const finish = (keep: boolean) => {
    const done = editing
    editing = null
    if (keep && done && done.value.trim() !== '' ) done.apply(done.value.trim())
    else if (keep && done && edge) done.apply('')
    dialog.focus()
  }

  // Kinds without a model: texts can still be changed where they stand.
  let miss = $state('')
  const wordsOf = (element: Element) => {
    const lines = [...element.querySelectorAll('tspan')].map((part) => part.textContent)
    return (lines.length ? lines.join(' ') : (element.textContent ?? '')).replace(/\s+/g, ' ').trim()
  }
  const editText = (target: EventTarget | null) => {
    const element = (target as Element).closest('text')
    if (!element || !paper) return
    const value = wordsOf(element)
    const same = [...paper.querySelectorAll('text')].filter((other) => wordsOf(other) === value)
    if (replaceText(code, value, value, 0, same.length) === null) return void (miss = value)
    miss = ''
    const area = boxOf(element)
    editing = {
      box: { x: area.x - 14, y: area.y - 8, w: Math.max(120, area.w + 28), h: area.h + 16 }, value,
      apply: (next) => setCode(replaceText(code, value, next, same.indexOf(element), same.length) ?? code)
    }
  }

  // ---- Mouse and keyboard --------------------------------------------------

  const press = (event: PointerEvent) => {
    if ((event.target as Element).closest('.handle, textarea')) return
    // The browser moves the focus after this, which would close a field that opens now.
    event.preventDefault()
    if (editing) finish(true)
    dialog.focus()
    if (chart) selected = pick(event.target)
    else editText(event.target)
  }
  const point = (event: PointerEvent): [number, number] => {
    const rect = paper!.getBoundingClientRect()
    return [event.clientX - rect.left, event.clientY - rect.top]
  }
  const pullTarget = $derived.by(() => {
    const element = pull?.over ? find({ kind: 'node', id: pull.over }) : null
    return element && boxOf(element)
  })
  const startPull = (event: PointerEvent) => {
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget as HTMLElement
    const [x, y] = point(event)
    handle.setPointerCapture(event.pointerId)
    pull = { from: node!.id, start: [x, y], x, y, over: null, moved: false }
  }
  const movePull = (event: PointerEvent) => {
    if (!pull) return
    const [x, y] = point(event)
    const hit = pick(document.elementsFromPoint(event.clientX, event.clientY).find((element) => paper!.contains(element) && element.closest('.node')) ?? null)
    pull = { ...pull, x, y, over: hit?.kind === 'node' ? hit.id : null, moved: pull.moved || Math.hypot(x - pull.start[0], y - pull.start[1]) > 6 }
  }
  const endPull = () => {
    const done = pull
    pull = null
    if (!done) return
    // A click, or letting go over an empty spot, adds something new at the end of the line.
    if (!done.moved || !done.over) return add(done.from)
    if (done.over === done.from) return
    let index = 0
    change((copy) => (index = connect(copy, done.from, done.over!)))
    selected = { kind: 'edge', index }
  }

  const close = async () => {
    if (code !== original && code.trim() && (await platform.ask('Änderungen am Diagramm verwerfen?', 'Das Dokument bleibt dann, wie es war.', ['Verwerfen', 'Weiter bearbeiten'])) !== 0) return
    onclose(null)
  }
  const apply = () => code.trim() && onclose(code.trimEnd())

  const keydown = (event: KeyboardEvent) => {
    const typing = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement
    const mod = event.metaKey || event.ctrlKey
    if (mod && event.key.toLowerCase() === 'z') travel(!event.shiftKey)
    else if (mod && event.key.toLowerCase() === 'y') travel(false)
    else if (mod && event.key === 'Enter') apply()
    else if (typing || event.target instanceof HTMLSelectElement) return
    else if (event.key === 'Delete' || event.key === 'Backspace') remove()
    else if ((event.key === 'Enter' || event.key === 'F2') && selected && !(event.target instanceof HTMLButtonElement)) edit(selected)
    else if (event.key === 'Tab' && node && event.target === dialog) add(node.id)
    else return
    event.preventDefault()
  }
  const cancel = (event: Event) => {
    event.preventDefault()
    if (editing) editing = null
    else if (selected) selected = null
    else close()
  }

  // ---- Choices -------------------------------------------------------------

  const SHAPE_ICONS: [Shape, string, string][] = [
    ['rect', 'Kasten', 'M3 4h26v14H3z'], ['round', 'Abgerundet', 'M7 4h18a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z'],
    ['stadium', 'Start oder Ende', 'M10 4h12a7 7 0 0 1 0 14H10a7 7 0 0 1 0-14z'], ['diamond', 'Entscheidung', 'M16 2l11 9-11 9L5 11z'],
    ['hexagon', 'Vorbereitung', 'M8 4h16l5 7-5 7H8l-5-7z'], ['circle', 'Kreis', 'M16 2a9 9 0 1 1 0 18 9 9 0 0 1 0-18z'],
    ['cylinder', 'Datenbank', 'M6 6c0-4 20-4 20 0v10c0 4-20 4-20 0zM6 6c0 4 20 4 20 0'], ['subroutine', 'Teilprozess', 'M3 4h26v14H3zM7 4v14M25 4v14'],
    ['parallelogram', 'Ein- oder Ausgabe', 'M9 4h20l-6 14H3z'], ['parallelogramAlt', 'Ausgabe', 'M3 4h20l6 14H9z'], ['trapezoid', 'Trapez', 'M8 4h16l5 14H3z'],
    ['trapezoidAlt', 'Trapez, umgekehrt', 'M3 4h26l-5 14H8z'], ['flag', 'Fahne', 'M3 4h26v14H3l5-7z'], ['doubleCircle', 'Doppelkreis', 'M16 2a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM16 5a6 6 0 1 1 0 12 6 6 0 0 1 0-12z']
  ]
  const COLORS = [
    ['Mint', '#d3f3e7', '#23936f'], ['Blau', '#d9eaff', '#3a7bd5'], ['Flieder', '#e9e0ff', '#7d55c7'], ['Rosa', '#ffdfec', '#d14d85'],
    ['Koralle', '#ffe0d4', '#d9603b'], ['Gelb', '#fff0bf', '#c08a00'], ['Grau', '#e8ebee', '#68727d']
  ] as const
  const DIRECTIONS = [['TB', 'Nach unten', ArrowDown], ['LR', 'Nach rechts', ArrowRight], ['BT', 'Nach oben', ArrowUp], ['RL', 'Nach links', ArrowLeft]] as const
  const LINES: [Line, string, string][] = [['solid', 'Normal', '2'], ['thick', 'Dick', '4.5'], ['dotted', 'Gepunktet', '2']]
  const ENDS: [string, Head, Head, string][] = [['→', '', 'arrow', 'Pfeil'], ['—', '', '', 'Ohne Pfeil'], ['↔', 'arrow', 'arrow', 'Pfeile an beiden Enden'], ['—○', '', 'circle', 'Kreis'], ['—✕', '', 'cross', 'Kreuz']]

  const paint = (color: (typeof COLORS)[number] | null) => {
    if (node) changeNode({ style: setStyle(node.style, { fill: color?.[1] ?? null, stroke: color?.[2] ?? null, color: color ? '#1f2430' : null }) })
    else if (edge) changeEdge({ style: setStyle(edge.style, { stroke: color?.[2] ?? null }) })
    else if (group) changeGroup({ style: setStyle(group.style, { fill: color?.[1] ?? null, stroke: color?.[2] ?? null, color: color ? '#1f2430' : null }) })
  }
  const painted = $derived(getStyle((node ?? edge ?? group)?.style, 'stroke'))

  let previews = $state.raw<string[]>([])
  $effect(() => {
    if (code.trim() || untrack(() => previews.length)) return
    Promise.all(TEMPLATES.map((template) => drawInWorker(template.code, false))).then((results) => {
      previews = results.map((result) => ('svg' in result ? `data:image/svg+xml,${encodeURIComponent(result.svg.replace(/\swidth="[^"]*"/, ` width="${result.width}" height="${result.height}"`))}` : ''))
    })
  })
  const focus = (field: HTMLTextAreaElement) => {
    field.focus()
    field.select()
  }
</script>

{#snippet swatches()}
  <div class="field">Farbe
    <div class="swatches">
      <button class={['none', { chosen: !painted }]} title="Ohne eigene Farbe" aria-label="Ohne eigene Farbe" onclick={() => paint(null)}></button>
      {#each COLORS as color (color[0])}
        <button class={{ chosen: painted === color[2] }} title={color[0]} aria-label={color[0]} style:background={color[1]} style:border-color={color[2]} onclick={() => paint(color)}></button>
      {/each}
    </div>
  </div>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} tabindex="-1" aria-label="Diagramm bearbeiten" oncancel={cancel} onkeydown={keydown}>
  <header>
    <h2>{isNew ? 'Neues Diagramm' : 'Diagramm bearbeiten'}</h2>
    {#if code.trim()}
      <div class="tools">
        {#if chart}
          <button class="tint" style="--c: 165" onclick={() => add()}><Square size={16} />Kasten</button>
          <button class="tint" style="--c: 250" onclick={() => addGroup(node?.id)}><Group size={16} />Gruppe</button>
        {/if}
        <button title="Rückgängig" aria-label="Rückgängig" disabled={!past.length} onclick={() => travel(true)}><Undo2 size={16} /></button>
        <button title="Wiederholen" aria-label="Wiederholen" disabled={!future.length} onclick={() => travel(false)}><Redo2 size={16} /></button>
        <button title="Verkleinern" aria-label="Verkleinern" onclick={() => (chosenZoom = Math.max(0.3, zoom / 1.2))}><ZoomOut size={16} /></button>
        <button title="Vergrößern" aria-label="Vergrößern" onclick={() => (chosenZoom = Math.min(4, zoom * 1.2))}><ZoomIn size={16} /></button>
        {#if chosenZoom}<button onclick={() => (chosenZoom = null)}>Einpassen</button>{/if}
        <button class={{ on: codeOpen }} onclick={() => (codeOpen = !codeOpen)}><Code size={16} />Code</button>
        {#if isNew}<button onclick={() => { setCode(''); selected = null }}><LayoutTemplate size={16} />Vorlagen</button>{/if}
      </div>
    {/if}
    <span class="space"></span>
    <button onclick={close}>Abbrechen</button>
    <button class="primary" disabled={!code.trim()} onclick={apply}>{isNew ? 'Einfügen' : 'Übernehmen'}</button>
  </header>

  <div class="body">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="stage" bind:this={stage} onpointerdown={press} ondblclick={(event) => edit(pick(event.target))}>
      {#if !code.trim()}
        <div class="gallery">
          <h3>Womit fängst du an?</h3>
          <div class="cards">
            {#each TEMPLATES as template, i (template.name)}
              <button class="tint" style:--c={template.hue} onclick={() => { setCode(template.code); codeOpen = !isFlowchart(template.code) }}>
                <span>{#if previews[i]}<img src={previews[i]} alt="" />{/if}</span>{template.name}
              </button>
            {/each}
          </div>
        </div>
      {:else if size}
        <div class={['paper', { flow: chart, pulling: pull }]} bind:this={paper} style:width="{size.w}px" style:height="{size.h}px">
          <!-- Drawn by Mermaid as pure SVG with escaped texts; the policy of this page allows no inline scripts either. -->
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html svg}
          {#if box && node && !editing}
            {#each [[0.5, 0, 0, -15], [1, 0.5, 15, 0], [0.5, 1, 0, 15], [0, 0.5, -15, 0]] as [fx, fy, dx, dy], i (i)}
              <button class="handle" aria-label="Weiteren Kasten anhängen oder Linie ziehen" title="Klicken: neuer Kasten. Ziehen: verbinden" tabindex="-1"
                style:left="{box.x + box.w * fx + dx}px" style:top="{box.y + box.h * fy + dy}px"
                onpointerdown={startPull} onpointermove={movePull} onpointerup={endPull} onpointercancel={() => (pull = null)}><Plus size={13} strokeWidth={3} /></button>
            {/each}
          {/if}
          {#if pull?.moved}
            <svg class="pull"><path d="M{pull.start[0]} {pull.start[1]}L{pull.x} {pull.y}" />
              {#if pullTarget}<rect x={pullTarget.x - 4} y={pullTarget.y - 4} width={pullTarget.w + 8} height={pullTarget.h + 8} rx="10" />{/if}
            </svg>
          {/if}
          {#if editing}
            <textarea class="inline" aria-label="Text" style:left="{editing.box.x + editing.box.w / 2}px" style:top="{editing.box.y + editing.box.h / 2}px" style:width="{Math.max(130, editing.box.w)}px"
              rows={Math.max(1, editing.value.split('\n').length)} value={editing.value} oninput={(event) => (editing = { ...editing!, value: event.currentTarget.value })}
              onblur={() => finish(true)} {@attach focus}
              onkeydown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); finish(true) }
              }}></textarea>
          {/if}
        </div>
      {/if}
      {#if error}<p class="problem" role="alert">{error}</p>{/if}
    </div>

    {#if code.trim()}
      <aside>
        {#if parsed.reason}
          <p><b>Dieses Diagramm kann ich nur als Code öffnen.</b></p>
          <p>Diese Stelle kennt der grafische Editor nicht: {parsed.reason}</p>
          <p>Texte kannst du trotzdem direkt im Bild anklicken und ändern.</p>
        {:else if !chart}
          <p><b>Texte direkt im Bild ändern</b></p>
          <p>Klicke auf einen Text. Alles andere änderst du im Code, das Bild folgt sofort.</p>
          {#if miss}<p class="miss">„{miss}“ steht so nicht im Code. Ändere es bitte dort.</p>{/if}
        {:else if node}
          <label>Text<textarea rows="2" value={node.label ?? node.id} oninput={(e) => changeNode({ label: e.currentTarget.value }, `node-${node.id}`)}></textarea></label>
          <div class="field">Form
            <div class="shapes">
              {#each SHAPE_ICONS as [shape, name, path] (shape)}
                <button class={{ on: (node.shape ?? 'rect') === shape }} title={name} aria-label={name} onclick={() => changeNode({ shape, label: node.label ?? node.id })}><svg viewBox="0 0 32 22" width="30"><path d={path} /></svg></button>
              {/each}
            </div>
          </div>
          {@render swatches()}
          <label>Gruppe
            <select value={node.group ?? ''} onchange={(e) => (e.currentTarget.value === '+' ? addGroup(node.id) : changeNode({ group: e.currentTarget.value || undefined }))}>
              <option value="">Keine</option>
              {#each chart.groups as entry (entry.id)}<option value={entry.id}>{entry.title}</option>{/each}
              <option value="+">Neue Gruppe …</option>
            </select>
          </label>
          <button class="delete" onclick={remove}><Trash2 size={15} />Kasten löschen</button>
        {:else if edge}
          <label>Beschriftung<input value={edge.label} oninput={(e) => changeEdge({ label: e.currentTarget.value }, 'edge')} /></label>
          <div class="field">Linie
            <div class="segments">
              {#each LINES as [line, name, width] (line)}
                <button class={{ on: edge.line === line }} title={name} aria-label={name} onclick={() => changeEdge({ line })}><svg viewBox="0 0 34 10" width="34"><path d="M2 5h30" stroke-width={width} stroke-dasharray={line === 'dotted' ? '2 4' : undefined} /></svg></button>
              {/each}
            </div>
          </div>
          <div class="field">Enden
            <div class="segments">
              {#each ENDS as [sign, start, end, name] (sign)}
                <button class={{ on: edge.start === start && edge.end === end }} title={name} aria-label={name} onclick={() => changeEdge({ start, end })}>{sign}</button>
              {/each}
            </div>
          </div>
          <button class="outline" onclick={() => changeEdge({ from: edge.to, to: edge.from })}><ArrowLeftRight size={15} />Richtung umkehren</button>
          {@render swatches()}
          <button class="delete" onclick={remove}><Trash2 size={15} />Linie löschen</button>
        {:else if group}
          <label>Titel<input value={group.title} oninput={(e) => changeGroup({ title: e.currentTarget.value || ' ' }, `group-${group.id}`)} /></label>
          {@render swatches()}
          <button class="delete" onclick={remove}><Trash2 size={15} />Gruppe auflösen</button>
        {:else}
          <div class="field">Richtung
            <div class="segments">
              {#each DIRECTIONS as [direction, name, Icon] (direction)}
                <button class={{ on: chart.direction === direction }} title={name} aria-label={name} onclick={() => change((copy) => (copy.direction = direction as Direction))}><Icon size={16} /></button>
              {/each}
            </div>
          </div>
          <ul>
            <li><b>Anklicken</b> wählt einen Kasten, eine Linie oder eine Gruppe aus.</li>
            <li><b>Doppelklick</b> ändert den Text.</li>
            <li><b>Plus am Rand</b> hängt einen Kasten an. Ziehst du es auf einen anderen, entsteht eine Verbindung.</li>
            <li>Die Anordnung übernimmt Mermaid, deshalb lassen sich Kästen nicht frei verschieben.</li>
          </ul>
        {/if}
      </aside>
      {#if codeOpen}
        <textarea class="code" aria-label="Mermaid-Code" spellcheck="false" wrap="off" value={code} oninput={(e) => { setCode(e.currentTarget.value, 'code'); selected = null }}></textarea>
      {/if}
    {/if}
  </div>
</dialog>

<style>
  dialog { width: min(1500px, 95vw); height: 93vh; max-width: none; max-height: none; padding: 0; color: var(--text); background: var(--surface); border: 0; border-radius: 22px; box-shadow: var(--shadow-high); overflow: hidden; outline: none; }
  dialog[open] { display: flex; flex-direction: column; }
  dialog::backdrop { background: oklch(.25 .04 var(--h) / .45); }
  header { display: flex; align-items: center; gap: 10px; padding: 12px 16px; flex: none; }
  h2 { margin: 0 8px 0 4px; font-size: 18px; font-weight: 800; white-space: nowrap; }
  .tools { display: flex; gap: 2px; min-width: 0; overflow: hidden; } .space { flex: 1; }
  .body { flex: 1; min-height: 0; display: flex; padding: 0 14px 14px; gap: 14px; }
  /* Always light like paper, because most slides are, too. */
  .stage { position: relative; flex: 1; min-width: 0; overflow: auto; display: grid; place-content: safe center; padding: 34px; border-radius: 16px; background: #fbfcfe radial-gradient(#d5dbe4 1.1px, transparent 1.3px) 0 0 / 20px 20px; color: #1f2430; color-scheme: light; }
  .paper { position: relative; }
  .paper > :global(svg:first-child) { display: block; overflow: visible; }
  .paper:not(.flow) :global(text) { cursor: text; } .paper:not(.flow) :global(text:hover) { text-decoration: underline; }
  .flow :global(:is(.node, .edge, .edgeLabel, .cluster)) { cursor: pointer; }
  .flow :global(.edge path:first-child) { pointer-events: stroke; }
  .flow :global(.node:hover), .flow :global(.edgeLabel:hover), .flow :global(.edge:hover) { filter: drop-shadow(0 0 3px #7d55c7aa); }
  .flow :global(.chosen) { filter: drop-shadow(0 0 1.5px #7d55c7) drop-shadow(0 0 4px #7d55c7) !important; }
  .handle { position: absolute; translate: -50% -50%; width: 22px; height: 22px; padding: 0; justify-content: center; border-radius: 50%; color: #fff; background: #7d55c7; box-shadow: 0 2px 6px #0003; touch-action: none; cursor: crosshair; }
  .handle:hover:not(:disabled) { background: #6a41b8; scale: 1.15; }
  .pull { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
  .pull path { stroke: #7d55c7; stroke-width: 3; stroke-dasharray: 6 5; stroke-linecap: round; } .pull rect { fill: none; stroke: #7d55c7; stroke-width: 3; }
  .inline { position: absolute; translate: -50% -50%; padding: 7px 10px; resize: none; text-align: center; font: 600 16px/1.35 Arial, sans-serif; color: #1f2430; background: #fff; border: 2px solid #7d55c7; field-sizing: content; }
  .problem { position: sticky; bottom: 0; margin: 14px 0 0; padding: 8px 14px; border-radius: 12px; color: #8c1d18; background: #ffe5e2; font-weight: 650; }
  aside { flex: none; width: 238px; overflow: auto; display: flex; flex-direction: column; gap: 16px; padding: 4px; }
  aside p { margin: 0; color: var(--muted); } aside p b { color: var(--text); } .miss { color: var(--danger); }
  label, .field { display: flex; flex-direction: column; gap: 6px; color: var(--muted); font-weight: 650; }
  label > * { color: var(--text); font-weight: 500; } label textarea { resize: vertical; }
  .shapes { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; } .shapes button { padding: 7px 0; justify-content: center; color: var(--text); background: var(--soft); } .shapes .on { box-shadow: inset 0 0 0 2px var(--accent); color: var(--accent); }
  aside svg path { fill: none; stroke: currentColor; } .shapes path { stroke-width: 1.8; stroke-linejoin: round; }
  .segments button { padding-inline: 4px; }
  .swatches { display: flex; gap: 6px; } .swatches button { width: 24px; height: 24px; padding: 0; border: 2px solid; border-radius: 50%; }
  .swatches .none { background: linear-gradient(135deg, transparent 46%, #d64550 46% 54%, transparent 54%); border-color: var(--border); } .swatches .chosen { outline: 2.5px solid var(--accent); outline-offset: 2px; }
  .outline { border: 1.5px solid var(--border); justify-content: center; }
  .delete { color: var(--danger); align-self: flex-start; }
  ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 10px; color: var(--muted); } li b { color: var(--text); }
  .code { flex: none; width: 320px; resize: none; font: 13px/1.6 var(--mono); border-radius: 16px; padding: 14px; }
  .gallery { padding: 0 10px; } h3 { margin: 0 0 18px; text-align: center; font-size: 21px; font-weight: 800; }
  .cards { display: grid; grid-template-columns: repeat(3, minmax(150px, 230px)); gap: 14px; }
  .cards button { flex-direction: column; gap: 8px; padding: 10px 10px 12px; border-radius: 18px; background: color-mix(in oklch, var(--tone) 12%, #fff); color: #1f2430; }
  .cards button:hover:not(:disabled) { background: color-mix(in oklch, var(--tone) 22%, #fff); translate: 0 -2px; }
  .cards span { display: grid; place-items: center; width: 100%; height: 118px; padding: 8px; border-radius: 12px; background: #fff; overflow: hidden; } .cards img { max-width: 100%; max-height: 102px; }
</style>
