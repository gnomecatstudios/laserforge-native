<script lang="ts">
  /**
   * The sheets of the box, back (top) to front (bottom): thumbnail, name, visibility, order, and a
   * menu to select a sheet's area, merge it into the one behind, export its picture or delete it.
   * The chosen sheet is the one the brush paints and Layer view shows. Once layers are made, each
   * sheet also shows its layer's power, speed and passes.
   */
  import { DropdownMenu } from 'bits-ui';
  import ChevronUp from '@lucide/svelte/icons/chevron-up';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import NumberField from '$lib/ui/NumberField.svelte';
  import { updateLayer } from 'libopenlaser/project';
  import type { Layer } from 'libopenlaser/project';
  import { editor } from '../state/editor.svelte';
  import { machine } from '../state/machine.svelte';
  import { preferences } from '../state/preferences.svelte';
  import { profiles } from '../state/profiles.svelte';
  import { speedDecimals, speedFromUnit, speedStep, speedToUnit, speedUnitLabel } from '../lib/units';
  import { exportPiecePicture } from './actions.svelte';
  import { thumbnails } from './render';
  import { shadowSession as s, type Piece } from './session.svelte';

  const THUMB = 40;
  let thumbs = $state.raw<Map<string, ImageData>>(new Map());
  let editing = $state<string | null>(null);

  $effect(() => {
    void s.version;
    void s.box;
    if (!s.ready) return;
    const timer = setTimeout(() => (thumbs = thumbnails(s, THUMB)), 200);
    return () => clearTimeout(timer);
  });

  function thumb(canvas: HTMLCanvasElement, image: ImageData | undefined) {
    const draw = (img: ImageData | undefined) => {
      if (!img) return;
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext('2d')?.putImageData(img, 0, 0);
    };
    draw(image);
    return { update: draw };
  }

  /** The project layer made from a piece, when this split's layers exist. */
  function layerOf(key: string): Layer | null {
    const project = editor.project;
    const record = project?.shadowBox;
    if (!project || !record || record.photoAssetId !== s.assetId) return null;
    const id = record.pieces.find((p) => p.key === key)?.layerId;
    return project.layers.find((l) => l.id === id) ?? null;
  }

  /** One undo step per typed value or stepper press, as in the Layers panel. */
  function setLayer(layer: Layer, patch: Partial<Layer>, live: boolean, field: string) {
    editor.commit((p) => updateLayer(p, layer.id, patch), { coalesce: `shadow-layer-${layer.id}-${field}` });
    if (!live) editor.sealHistory();
  }

  const system = $derived(preferences.value.units);
  const unit = $derived(profiles.active.speedUnit);
  const maxRate = $derived(
    machine.limits?.maxRateX && machine.limits?.maxRateY
      ? Math.min(machine.limits.maxRateX, machine.limits.maxRateY)
      : 60000,
  );
  const pieces = $derived(s.pieces);
  const counts = $derived(s.counts());

  function rename(piece: Piece, event: Event) {
    editing = null;
    s.rename(piece.key, (event.currentTarget as HTMLInputElement).value);
  }
</script>

<div class="stack" role="listbox" aria-label="Layers, back to front" data-testid="shadowbox-stack">
  <div class="end mono">Back</div>
  {#each pieces as piece, i (piece.key)}
    {@const hidden = s.hidden.includes(piece.key)}
    {@const layer = layerOf(piece.key)}
    <div
      class="row"
      class:chosen={s.target === piece.key}
      role="option"
      aria-selected={s.target === piece.key}
      tabindex="0"
      onclick={() => (s.target = piece.key)}
      onkeydown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          s.target = piece.key;
        }
      }}
      data-testid="shadowbox-piece"
      data-name={piece.name}
    >
      <span class="num mono">{i + 1}</span>
      <canvas
        class="thumb"
        style:border-color={piece.color}
        use:thumb={thumbs.get(piece.key)}
        aria-hidden="true"
      ></canvas>
      <div class="main">
        {#if editing === piece.key}
          <!-- svelte-ignore a11y_autofocus -->
          <input
            class="name-input"
            value={piece.name}
            autofocus
            onclick={(e) => e.stopPropagation()}
            onblur={(e) => rename(piece, e)}
            onkeydown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
              if (e.key === 'Escape') editing = null;
            }}
            aria-label="Layer name"
            data-testid="shadowbox-piece-name-input"
          />
        {:else}
          <button
            type="button"
            class="name"
            title="Rename"
            ondblclick={() => (editing = piece.key)}
            onclick={() => (s.target = piece.key)}
          >
            {piece.name}
          </button>
        {/if}
        <span class="meta muted">
          {piece.kind === 'focal' ? 'Focal point' : 'Depth'}{#if counts[piece.owner] === 0}&nbsp;· empty{/if}
        </span>
      </div>
      <button
        type="button"
        class="icon-btn sm"
        aria-label={hidden ? `Show ${piece.name}` : `Hide ${piece.name}`}
        aria-pressed={!hidden}
        onclick={(e) => {
          e.stopPropagation();
          s.toggleHidden(piece.key);
        }}
        data-testid="shadowbox-piece-eye"
      >
        {#if hidden}<EyeOff size={15} />{:else}<Eye size={15} />{/if}
      </button>
      <span class="order">
        <button
          type="button"
          class="nudge"
          aria-label="Move {piece.name} back"
          title="Move back"
          disabled={i === 0}
          onclick={(e) => {
            e.stopPropagation();
            s.moveTo(piece.key, s.stack.indexOf(pieces[i - 1].key));
          }}
          data-testid="shadowbox-piece-back"><ChevronUp size={13} /></button
        >
        <button
          type="button"
          class="nudge"
          aria-label="Move {piece.name} forward"
          title="Move forward"
          disabled={i === pieces.length - 1}
          onclick={(e) => {
            e.stopPropagation();
            s.moveTo(piece.key, s.stack.indexOf(pieces[i + 1].key));
          }}
          data-testid="shadowbox-piece-forward"><ChevronDown size={13} /></button
        >
      </span>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          class="icon-btn sm"
          aria-label="More for {piece.name}"
          onclick={(e: MouseEvent) => e.stopPropagation()}
          data-testid="shadowbox-piece-menu"
        >
          <Ellipsis size={15} />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content class="ol-menu" sideOffset={4} align="end">
            <DropdownMenu.Item class="ol-menu-item" onSelect={() => (editing = piece.key)}
              >Rename</DropdownMenu.Item
            >
            <DropdownMenu.Item class="ol-menu-item" onSelect={() => s.selectPiece(piece.key)}>
              Select its area
            </DropdownMenu.Item>
            <DropdownMenu.Item
              class="ol-menu-item"
              disabled={i === 0}
              onSelect={() => s.mergeDown(piece.key)}
            >
              <span data-testid="shadowbox-merge"
                >Merge into {i > 0 ? pieces[i - 1].name : 'the layer behind'}</span
              >
            </DropdownMenu.Item>
            <DropdownMenu.Item class="ol-menu-item" onSelect={() => void exportPiecePicture(piece.key)}>
              <span data-testid="shadowbox-export-png">Export as image…</span>
            </DropdownMenu.Item>
            <DropdownMenu.Separator class="ol-menu-sep" />
            <DropdownMenu.Item class="ol-menu-item" onSelect={() => s.remove(piece.key)}>
              <span data-testid="shadowbox-delete"
                >{piece.kind === 'focal'
                  ? 'Delete (back to its depth layer)'
                  : 'Delete (leave this area out)'}</span
              >
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {#if layer}
        <!-- Typing or clicking here edits the sheet's laser settings without choosing the row. -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="laser"
          onclick={(e) => e.stopPropagation()}
          onkeydown={(e) => e.stopPropagation()}
          data-testid="shadowbox-piece-laser"
        >
          {#if unit === 'depth'}
            <NumberField
              label="Depth"
              hint="How long each dot burns, 1 to 100. Deeper burns slower"
              value={speedToUnit(layer.speed, 'depth')}
              min={1}
              max={100}
              compact
              onchange={(v, live) => setLayer(layer, { speed: speedFromUnit(v, 'depth') }, live, 'speed')}
              testid="shadowbox-piece-speed"
            />
          {:else}
            <NumberField
              label="Speed"
              hint="How fast the head moves while the laser burns"
              value={speedToUnit(layer.speed, unit, system)}
              unit={speedUnitLabel(unit, system)}
              min={speedToUnit(1, unit, system)}
              max={speedToUnit(maxRate, unit, system)}
              step={speedStep(unit, system)}
              decimals={speedDecimals(unit, system)}
              compact
              onchange={(v, live) =>
                setLayer(layer, { speed: speedFromUnit(v, unit, system) }, live, 'speed')}
              testid="shadowbox-piece-speed"
            />
          {/if}
          <NumberField
            label="Power"
            hint="Laser power while burning, as a share of the machine's maximum"
            value={layer.power}
            unit="%"
            min={0}
            max={100}
            compact
            onchange={(v, live) => setLayer(layer, { power: v }, live, 'power')}
            testid="shadowbox-piece-power"
          />
          <NumberField
            label="Passes"
            hint="How many times the sheet is burned. More passes cut deeper"
            value={layer.passes}
            min={1}
            max={100}
            compact
            onchange={(v, live) => setLayer(layer, { passes: Math.round(v) }, live, 'passes')}
            testid="shadowbox-piece-passes"
          />
        </div>
      {/if}
    </div>
  {/each}
  <div class="end mono">Front</div>
</div>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .end {
    font-size: var(--ol-fs-xs);
    color: var(--ol-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .row {
    display: grid;
    grid-template-columns: 12px 40px minmax(0, 1fr) repeat(3, auto);
    align-items: center;
    gap: 4px 6px;
    padding: 4px 4px 4px 6px;
    border-radius: var(--ol-radius-sm);
    border: 1px solid transparent;
    cursor: pointer;
  }

  .row:hover {
    background: var(--ol-surface-2);
  }

  .row.chosen {
    border-color: var(--ol-signal);
    background: var(--ol-signal-tint);
  }

  .num {
    font-size: var(--ol-fs-xs);
    color: var(--ol-text-muted);
    text-align: right;
  }

  .thumb {
    width: 40px;
    height: 30px;
    object-fit: contain;
    border-radius: 3px;
    border: 2px solid;
    background: repeating-conic-gradient(#2a2c31 0 25%, #222428 0 50%) 0 0 / 8px 8px;
  }

  .main {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .name {
    padding: 0;
    border: 0;
    background: none;
    color: var(--ol-text);
    font-weight: 500;
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .name-input {
    width: 100%;
    min-width: 0;
    font: inherit;
  }

  .meta {
    font-size: var(--ol-fs-xs);
    white-space: nowrap;
  }

  .order {
    display: flex;
    flex-direction: column;
  }

  .nudge {
    display: grid;
    place-items: center;
    width: 22px;
    height: 15px;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ol-text-2);
  }

  .nudge:hover:not(:disabled) {
    background: var(--ol-surface-2);
    color: var(--ol-text);
  }

  .nudge:disabled {
    opacity: 0.3;
  }

  /*
   * The laser settings sit on their own lines under the thumbnail: three fields side by side left
   * no room in a 280 px panel for the value next to the unit and the steppers. Speed, with the
   * longest unit (mm/min), takes the full width; Power and Passes share the line below.
   */
  .laser {
    grid-column: 2 / -1;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    margin-top: 2px;
    cursor: default;
  }

  .laser > :global(:first-child) {
    grid-column: 1 / -1;
  }
</style>
