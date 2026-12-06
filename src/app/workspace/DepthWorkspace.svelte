<script lang="ts" module>
  /** The side of the Depth tab used last, so the tab opens where it was left. */
  export const depthSide = $state<{ view: 'depth' | 'shadowbox' }>({ view: 'depth' });
</script>

<script lang="ts">
  /**
   * The Depth tab: relief maps for 3D engraving, or one photo split by depth into stacked sheets
   * for a shadow box. A switch at the top picks which.
   */
  import Mountain from '@lucide/svelte/icons/mountain';
  import GalleryHorizontalEnd from '@lucide/svelte/icons/gallery-horizontal-end';
  import ErrorBoundary from '$lib/ui/ErrorBoundary.svelte';
  import { editor } from '../state/editor.svelte';
  import { openShadowBox } from '../shadowbox/actions.svelte';
  import DepthView from './DepthView.svelte';
  import ShadowBoxView from './ShadowBoxView.svelte';

  $effect(() => {
    if (editor.view === 'depth' || editor.view === 'shadowbox') depthSide.view = editor.view;
  });
</script>

<div class="depth-tab">
  <div class="sides" role="group" aria-label="Depth">
    <div class="segmented small">
      <button
        type="button"
        aria-pressed={editor.view === 'depth'}
        title="A depth map for 3D relief engraving"
        onclick={() => (editor.view = 'depth')}
        data-testid="depth-side-relief"
      >
        <Mountain size={14} />Relief map
      </button>
      <button
        type="button"
        aria-pressed={editor.view === 'shadowbox'}
        title="Split a photo by depth into stacked sheets for a shadow box"
        onclick={() => openShadowBox()}
        data-testid="depth-side-shadowbox"
      >
        <GalleryHorizontalEnd size={14} />Shadow box
      </button>
    </div>
  </div>
  {#if editor.view === 'shadowbox'}
    <ErrorBoundary name="Shadow box"><ShadowBoxView /></ErrorBoundary>
  {:else}
    <ErrorBoundary name="Depth"><DepthView /></ErrorBoundary>
  {/if}
</div>

<style>
  .depth-tab {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--ol-bg);
  }

  .sides {
    display: flex;
    padding: 10px 12px 0;
  }

  .sides button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
</style>
