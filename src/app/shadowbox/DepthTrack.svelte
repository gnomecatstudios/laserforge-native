<script lang="ts">
  /**
   * The photo's depth, far to near, as a histogram tinted by zone, with a handle on each cutoff.
   * Dragging a handle moves where one zone ends and the next begins; the stage tint follows live.
   * Gaps in depth where a zone could split in two are offered as extra layers, each waiting for
   * approval: nothing is added until Add layer is pressed.
   */
  import Plus from '@lucide/svelte/icons/plus';
  import X from '@lucide/svelte/icons/x';
  import { zoneOf, type ZoneSuggestion } from 'libopenlaser/shadowbox';
  import { shadowSession as s } from './session.svelte';

  const W = 256;
  const H = 56;
  let svg = $state<SVGSVGElement | null>(null);
  let hovered = $state<ZoneSuggestion | null>(null);
  let dragging = $state<number | null>(null);

  const bars = $derived.by(() => {
    const hist = s.hist;
    let max = 0;
    for (let i = 0; i < hist.length; i++) max = Math.max(max, hist[i]);
    const scale = max > 0 ? Math.log1p(max) : 1;
    const out: Array<{ x: number; h: number; color: string }> = [];
    for (let i = 0; i < hist.length; i++) {
      if (!hist[i]) continue;
      const zone = s.zones[zoneOf((i + 0.5) / hist.length, s.cutoffs)];
      const color = !zone || zone.deleted ? 'var(--ol-text-muted)' : zone.color;
      out.push({ x: (i / hist.length) * W, h: (Math.log1p(hist[i]) / scale) * (H - 4), color });
    }
    return out;
  });
  /** Each zone's share of the photo as split now: by depth, and with the hand edits and focal points. */
  const shares = $derived.by(() => {
    const counts = s.counts();
    let total = 0;
    for (let o = 0; o < 255; o++) total += counts[o];
    return s.zones.map((_, i) => (total ? counts[i] / total : 0));
  });
  const suggestions = $derived(s.suggestions);

  function valueAt(event: PointerEvent): number {
    const r = svg!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - r.left) / r.width));
  }

  function down(event: PointerEvent) {
    if (!svg || !s.cutoffs.length) return;
    const v = valueAt(event);
    let best = 0;
    for (let i = 1; i < s.cutoffs.length; i++)
      if (Math.abs(s.cutoffs[i] - v) < Math.abs(s.cutoffs[best] - v)) best = i;
    dragging = best;
    svg.setPointerCapture(event.pointerId);
    s.setCutoff(best, v);
  }

  function move(event: PointerEvent) {
    if (dragging === null) return;
    s.setCutoff(dragging, valueAt(event));
  }

  function up(event: PointerEvent) {
    if (dragging === null) return;
    dragging = null;
    svg?.releasePointerCapture(event.pointerId);
    s.seal();
  }

  function key(i: number, event: KeyboardEvent) {
    const step = (event.shiftKey ? 8 : 1) / 256;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') s.setCutoff(i, s.cutoffs[i] - step);
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') s.setCutoff(i, s.cutoffs[i] + step);
    else return;
    event.preventDefault();
  }

  const percent = (v: number) => `${Math.round(v * 100)}%`;
</script>

<div class="track">
  <div class="graph">
    <svg
      bind:this={svg}
      viewBox="0 0 {W} {H}"
      preserveAspectRatio="none"
      onpointerdown={down}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={up}
      aria-hidden="true"
      data-testid="shadowbox-depth-track"
    >
      {#each bars as bar, i (i)}
        <rect
          x={bar.x}
          y={H - bar.h}
          width={W / s.hist.length + 0.2}
          height={bar.h}
          fill={bar.color}
          opacity="0.85"
        />
      {/each}
      {#each suggestions as sug (sug.cutoff)}
        <line
          class="suggest"
          class:hot={hovered === sug}
          x1={sug.cutoff * W}
          x2={sug.cutoff * W}
          y1="0"
          y2={H}
          vector-effect="non-scaling-stroke"
        />
      {/each}
      {#each s.cutoffs as c, i (i)}
        <line
          class="cut"
          class:active={dragging === i}
          x1={c * W}
          x2={c * W}
          y1="0"
          y2={H}
          vector-effect="non-scaling-stroke"
        />
      {/each}
    </svg>
    {#each s.cutoffs as c, i (i)}
      <span
        class="handle"
        style:left="{c * 100}%"
        role="slider"
        tabindex="0"
        aria-label="Cutoff between {s.zones[i]?.name} and {s.zones[i + 1]?.name}"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(c * 100)}
        onkeydown={(e) => key(i, e)}
        onblur={() => s.seal()}
        data-testid="shadowbox-cutoff-{i}"
      ></span>
    {/each}
  </div>
  <div class="ends mono"><span>Far</span><span>Near</span></div>
  <ul class="zones">
    {#each s.zones as zone, i (zone.id)}
      {#if !zone.deleted}
        <li>
          <span class="swatch" style:background={zone.color}></span>
          <span class="zname">{zone.name}</span>
          <span class="mono muted">{percent(shares[i] ?? 0)}</span>
        </li>
      {/if}
    {/each}
  </ul>
  {#if suggestions.length}
    <div class="suggestions" data-testid="shadowbox-suggestions">
      {#each suggestions as sug (sug.cutoff)}
        <div
          class="suggestion"
          role="group"
          aria-label="Suggested extra layer"
          onpointerenter={() => (hovered = sug)}
          onpointerleave={() => (hovered = null)}
        >
          <p>
            <strong>{s.zones[sug.zone]?.name}</strong> has a gap in its depth: split it into two layers ({percent(
              sug.farShare,
            )} and {percent(sug.nearShare)} of the photo)?
          </p>
          <div class="row">
            <button
              type="button"
              class="btn small"
              onclick={() => s.addZone(sug)}
              data-testid="shadowbox-suggestion-add"
            >
              <Plus size={13} />Add layer
            </button>
            <button
              type="button"
              class="btn small ghost"
              onclick={() => s.dismiss(sug)}
              data-testid="shadowbox-suggestion-dismiss"
            >
              <X size={13} />No thanks
            </button>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .track {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .graph {
    position: relative;
    height: 56px;
    border-radius: var(--ol-radius-sm);
    background: var(--ol-bg);
    border: 1px solid var(--ol-border);
  }

  svg {
    width: 100%;
    height: 100%;
    display: block;
    cursor: ew-resize;
    touch-action: none;
  }

  .cut {
    stroke: var(--ol-text);
    stroke-width: 2;
  }

  .cut.active {
    stroke: var(--ol-signal);
  }

  .suggest {
    stroke: var(--ol-text-2);
    stroke-width: 1.5;
    stroke-dasharray: 3 3;
  }

  .suggest.hot {
    stroke: var(--ol-hold);
  }

  .handle {
    position: absolute;
    top: -5px;
    width: 12px;
    height: 12px;
    margin-left: -6px;
    border-radius: 50%;
    background: var(--ol-text);
    border: 2px solid var(--ol-bg);
    pointer-events: none;
  }

  .handle:focus-visible {
    outline: 2px solid var(--ol-signal);
    outline-offset: 2px;
  }

  .ends {
    display: flex;
    justify-content: space-between;
    font-size: var(--ol-fs-xs);
    color: var(--ol-text-muted);
  }

  .zones {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    font-size: var(--ol-fs-sm);
  }

  .zones li {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .swatch {
    width: 10px;
    height: 10px;
    border-radius: 3px;
  }

  .suggestions {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .suggestion {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    border-radius: var(--ol-radius-sm);
    border: 1px dashed var(--ol-hold);
    background: var(--ol-bg);
    font-size: var(--ol-fs-sm);
  }

  .suggestion p {
    margin: 0;
    color: var(--ol-text-2);
  }

  .row {
    display: flex;
    gap: 6px;
  }
</style>
