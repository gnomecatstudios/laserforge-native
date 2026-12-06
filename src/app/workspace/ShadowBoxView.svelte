<script lang="ts">
  /**
   * Shadow Box view, the Depth tab's second side: one photo split into stacked sheets for a layered
   * shadow box. The stage shows the zones over the photo (where the hand tools work), one sheet as
   * it will be cut, the whole box flattened, or the sheets stacked in 3D. The panel holds the
   * split, the stack and the box.
   */
  import Check from '@lucide/svelte/icons/check';
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import * as actions from '../actions';
  import { editor } from '../state/editor.svelte';
  import { separationFocus } from './separation.svelte';
  import { ensureSession, splittableImages } from '../shadowbox/actions.svelte';
  import { shadowSession as s, type Stage } from '../shadowbox/session.svelte';
  import ShadowStage from '../shadowbox/ShadowStage.svelte';
  import SheetView from '../shadowbox/SheetView.svelte';
  import StackedView from '../shadowbox/StackedView.svelte';
  import ShadowPanel from '../shadowbox/ShadowPanel.svelte';

  const STAGES: Array<[Stage, string, string]> = [
    ['zones', 'Zones', 'The zones and focal points tinted over the photo: where the tools work'],
    ['layer', 'Layer', 'The chosen layer as it will be cut, with parts that would fall out circled'],
    ['flat', 'Flattened', 'All visible layers seen from the front'],
    ['stacked', 'Stacked', 'The layers stacked in depth; move the mouse to tilt'],
  ];

  const images = $derived(splittableImages(editor.project));
  const record = $derived(editor.project?.shadowBox);
  let issues = $state<{ islands: number; thin: number } | null>(null);

  // Open the photo to split when the view opens, and keep it while the project has it.
  $effect(() => {
    void editor.project?.id;
    ensureSession();
  });

  // While the view is open, undo and redo step through the split before the project.
  $effect(() => {
    separationFocus.current = s;
    return () => {
      if (separationFocus.current === s) separationFocus.current = null;
    };
  });

  $effect(() => {
    if (s.stage !== 'layer') issues = null;
  });

  function pick(id: string) {
    editor.select([id]);
    ensureSession(id);
  }
</script>

<div class="shadowbox" data-testid="shadowbox-view">
  {#if images.length === 0 && !record}
    <div class="empty">
      <ImagePlus size={32} />
      <p>No photo to split yet.</p>
      <p class="muted">Import a photo, then split it into layers for a shadow box.</p>
      <button
        type="button"
        class="btn start"
        onclick={() => actions.importArt()}
        data-testid="shadowbox-import"
      >
        <ImagePlus size={15} />Import image
      </button>
    </div>
  {:else}
    {#if images.length > 1}
      <nav class="list" aria-label="Photos">
        {#each images as object (object.id)}
          <button
            type="button"
            class="item"
            aria-pressed={object.assetId === s.assetId}
            onclick={() => pick(object.id)}
            title={object.name}
          >
            {object.name}
          </button>
        {/each}
      </nav>
    {/if}
    <section class="stage" aria-label="Shadow box preview">
      <div class="stage-head">
        <span class="name" title={s.name}>{s.name || 'Shadow box'}</span>
        <div class="segmented small" role="group" aria-label="Show">
          {#each STAGES as [id, label, hint] (id)}
            <button
              type="button"
              aria-pressed={s.stage === id}
              title={hint}
              disabled={!s.ready}
              onclick={() => (s.stage = id)}
              data-testid="shadowbox-stage-{id}">{label}</button
            >
          {/each}
        </div>
        <button
          type="button"
          class="btn small"
          onclick={() => (editor.view = 'design')}
          title="Back to Design"
          data-testid="shadowbox-done"
        >
          <Check size={14} />Done
        </button>
      </div>
      {#if s.stage === 'zones' || !s.ready}
        <ShadowStage />
      {:else if s.stage === 'stacked'}
        <StackedView />
      {:else}
        <SheetView mode={s.stage} onissues={(v) => (issues = v)} />
      {/if}
      <p class="caption" data-testid="shadowbox-caption">
        {#if !s.ready}
          {s.status === 'error' ? 'This photo could not be split.' : 'Getting the photo ready…'}
        {:else if s.stage === 'zones'}
          {s.pieces.length} layers. {s.pending
            ? 'A selection is waiting: make it a focal point, or move it to a layer.'
            : 'Click a subject with the wand to make it a focal point.'}
        {:else if s.stage === 'layer'}
          {s.piece(s.target)?.name ?? 'No layer chosen'}{#if issues}: {issues.islands
              ? `${issues.islands} ${issues.islands === 1 ? 'part' : 'parts'} would fall out (circled red)`
              : 'every part holds on'}{issues.thin
              ? `, ${issues.thin} thin ${issues.thin === 1 ? 'spot' : 'spots'} (amber)`
              : ''}.{/if}
        {:else if s.stage === 'flat'}
          All visible layers, flattened.
        {:else}
          {s.pieces.filter((p) => !s.hidden.includes(p.key)).length} layers stacked back to front.
        {/if}
      </p>
    </section>
    <ShadowPanel />
  {/if}
</div>

<style>
  .shadowbox {
    flex: 1;
    min-height: 0;
    display: flex;
    background: var(--ol-bg);
  }

  .empty {
    margin: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    text-align: center;
    color: var(--ol-text-muted);
  }

  .empty p {
    margin: 0;
  }

  .list {
    width: 160px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 8px;
    overflow-y: auto;
    border-right: 1px solid var(--ol-border);
  }

  .item {
    text-align: left;
    padding: 6px 8px;
    border: 0;
    border-radius: var(--ol-radius-sm);
    background: none;
    color: var(--ol-text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .item[aria-pressed='true'] {
    background: var(--ol-surface-2);
  }

  .stage {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    padding: 12px;
    gap: 10px;
  }

  .stage-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .name {
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .stage-head .segmented {
    margin-left: auto;
  }

  .caption {
    margin: 0;
    min-height: 18px;
    font-size: var(--ol-fs-sm);
    color: var(--ol-text-muted);
  }
</style>
