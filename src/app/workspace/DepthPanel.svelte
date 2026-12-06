<script lang="ts">
  /**
   * Depth mode's side panel, one column top to bottom: where the image sits on the bed, a style to
   * start from, where the heights come from (the photo's tones or the shape's outline), the finish,
   * what goes on the laser, and Add to design, which stays in view below the scrolling settings.
   */
  import Layers from '@lucide/svelte/icons/layers';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import NumberField from '$lib/ui/NumberField.svelte';
  import Toggle from '$lib/ui/Toggle.svelte';
  import { DEPTH_PRESETS } from 'libopenlaser/cam';
  import type { DepthPresetId, DepthProfile, DepthSettings } from 'libopenlaser/cam';
  import type { ImageObject } from 'libopenlaser/project';
  import LengthField from '../lib/LengthField.svelte';
  import BedThumbnail from './BedThumbnail.svelte';
  import { depth } from './depth.svelte';
  import { fallsShort, holdsMaxDepth } from '../lib/depth-material';
  import { lengthLabel } from '../lib/units';
  import { preferences } from '../state/preferences.svelte';

  interface Props {
    image: ImageObject;
    /** The image has transparency: its opaque part is the shape. */
    transparent: boolean;
    /** Placed size, mm. */
    widthMm: number;
    heightMm: number;
  }

  let { image, transparent, widthMm, heightMm }: Props = $props();

  const s = $derived(depth.settings);
  const m = $derived(depth.material);
  /** The max depth sets the depth limit: both it and the full power depth are known. */
  const held = $derived(holdsMaxDepth(m));
  const short = $derived(fallsShort(m));
  const system = $derived(preferences.value.units);
  const lengthText = (mm: number) => lengthLabel(mm, system, 2);
  const photo = $derived(s.method === 'photo');

  const PROFILES: Array<[DepthProfile, string, string]> = [
    ['round', 'Round', 'Steep at the edge, rounding over on top, like a pillow or dome'],
    ['chamfer', 'Chamfer', 'A straight slope, like a bevel or a V-carve'],
    ['cove', 'Cove', 'Gentle at the edge, steepening toward the top'],
  ];

  function set<K extends keyof DepthSettings>(key: K, value: DepthSettings[K]) {
    depth.set(key, value);
  }

  function preset(id: DepthPresetId) {
    depth.usePreset(id);
  }

  let applying = $state(false);
  async function apply() {
    applying = true;
    try {
      await depth.apply(image, widthMm, heightMm);
    } finally {
      applying = false;
    }
  }
</script>

<aside class="panel" aria-label="Depth map" data-testid="depth-panel">
  <div class="scroll">
    <BedThumbnail {image} />

    <section class="step" aria-labelledby="depth-step-style">
      <h3 id="depth-step-style"><span class="num">1</span>Style</h3>
      <p class="lead">Start from a style, then fine-tune it below.</p>
      <div class="presets" role="radiogroup" aria-label="Styles">
        {#each DEPTH_PRESETS as p (p.id)}
          <button
            type="button"
            class="chip"
            role="radio"
            aria-checked={depth.preset === p.id}
            title={p.hint}
            onclick={() => preset(p.id)}
            data-testid="depth-preset-{p.id}">{p.label}</button
          >
        {/each}
      </div>
    </section>

    <section class="step" aria-labelledby="depth-step-height">
      <h3 id="depth-step-height"><span class="num">2</span>Height from</h3>
      <div class="segmented fill" role="group" aria-label="Height from">
        <button
          type="button"
          aria-pressed={photo}
          title="Each tone becomes a height: best for photos"
          onclick={() => set('method', 'photo')}
          data-testid="depth-method-photo">Photo tones</button
        >
        <button
          type="button"
          aria-pressed={!photo}
          title="The art rises from its outline: best for logos, lettering and clip art"
          onclick={() => set('method', 'shape')}
          data-testid="depth-method-shape">Shape</button
        >
      </div>

      {#if photo}
        <div class="field">
          <span>Highest</span>
          <div class="segmented fill" role="group" aria-label="Highest tones">
            <button
              type="button"
              aria-pressed={s.subject === 'light'}
              title="Light tones stand high and shadows sink"
              onclick={() => set('subject', 'light')}
              data-testid="depth-subject-light">Light tones</button
            >
            <button
              type="button"
              aria-pressed={s.subject === 'dark'}
              title="Dark tones stand high and light ones sink"
              onclick={() => set('subject', 'dark')}
              data-testid="depth-subject-dark">Dark tones</button
            >
          </div>
        </div>
        <NumberField
          label="Detail"
          hint="How much fine detail is kept. Lower keeps only the broad form, for a softer relief"
          unit="%"
          value={s.detail}
          min={0}
          max={100}
          onchange={(v) => set('detail', v)}
          testid="depth-detail"
        />
      {:else}
        {#if transparent}
          <p class="lead" data-testid="depth-shape-transparent">The opaque part of the image is the shape.</p>
        {:else}
          <div class="field">
            <span>Art</span>
            <div class="segmented fill" role="group" aria-label="Art">
              <button
                type="button"
                aria-pressed={s.subject === 'dark'}
                title="Dark art on a light background"
                onclick={() => set('subject', 'dark')}
                data-testid="depth-subject-dark">Dark on light</button
              >
              <button
                type="button"
                aria-pressed={s.subject === 'light'}
                title="Light art on a dark background"
                onclick={() => set('subject', 'light')}
                data-testid="depth-subject-light">Light on dark</button
              >
            </div>
          </div>
          <NumberField
            label="Threshold"
            hint="Gray level, 0 to 255, that splits the art from its background"
            value={s.threshold}
            min={0}
            max={255}
            onchange={(v) => set('threshold', v)}
            testid="depth-threshold"
          />
        {/if}
        <div class="field">
          <span>Profile</span>
          <div class="segmented fill" role="group" aria-label="Profile">
            {#each PROFILES as [id, label, hint] (id)}
              <button
                type="button"
                aria-pressed={s.profile === id}
                title={hint}
                onclick={() => set('profile', id)}
                data-testid="depth-profile-{id}">{label}</button
              >
            {/each}
          </div>
        </div>
        <LengthField
          label="Slope width"
          hint="How far in from the edge the art takes to reach full height. Wider than the art makes a dome"
          value={s.bevel}
          min={0}
          max={100}
          step={0.5}
          decimals={1}
          showUnit
          onchange={(v) => set('bevel', v)}
          testid="depth-bevel"
        />
        <NumberField
          label="Texture"
          hint="Lays the image's fine detail over the shape"
          unit="%"
          value={s.texture}
          min={0}
          max={100}
          onchange={(v) => set('texture', v)}
          testid="depth-texture"
        />
      {/if}
    </section>

    <section class="step" aria-labelledby="depth-step-finish">
      <h3 id="depth-step-finish"><span class="num">3</span>Finish</h3>
      <div class="segmented fill" role="group" aria-label="Relief">
        <button
          type="button"
          aria-pressed={!s.carve}
          title="The art stands out of the material"
          onclick={() => set('carve', false)}
          data-testid="depth-raised">Raised</button
        >
        <button
          type="button"
          aria-pressed={s.carve}
          title="The art sinks into the material, high and low swapped"
          onclick={() => set('carve', true)}
          data-testid="depth-carved">Carved</button
        >
      </div>
      <LengthField
        label="Smoothing"
        hint="Blurs steps and grain out of the slopes"
        value={s.smoothing}
        min={0}
        max={10}
        step={0.05}
        decimals={2}
        showUnit
        onchange={(v) => set('smoothing', v)}
        testid="depth-smoothing"
      />
      <NumberField
        label="Depth curve"
        hint="Above 1 lifts the middle heights toward the surface; below 1 sinks them"
        value={s.gamma}
        min={0.2}
        max={5}
        step={0.05}
        decimals={2}
        onchange={(v) => set('gamma', v)}
        testid="depth-gamma"
      />
      <NumberField
        label="Steps"
        hint="Cuts the relief into flat terraces, like a contour map. 0 keeps it smooth"
        value={s.steps}
        min={0}
        max={64}
        presets={[0, 4, 6, 8, 12, 16]}
        presetLabel={(v) => (v === 0 ? 'Smooth' : `${v} steps`)}
        onchange={(v) => set('steps', v === 1 ? 0 : v)}
        testid="depth-steps"
      />
    </section>

    <section class="step" aria-labelledby="depth-step-laser">
      <h3 id="depth-step-laser"><span class="num">4</span>On the laser</h3>
      <p class="lead">
        The map goes on its own layer, engraved in Grayscale: the laser's power follows the gray, so black
        burns deepest. More passes or a slower speed carve deeper.
      </p>
      <LengthField
        label="Material thickness"
        hint="How thick the material in the machine actually is, measured with calipers. Warns before the relief would get close to the back"
        value={m.thicknessMm}
        min={0}
        max={200}
        step={0.5}
        decimals={2}
        showUnit
        onchange={(v) => depth.setMaterial({ thicknessMm: v })}
        testid="depth-thickness"
      />
      <LengthField
        label="Max depth"
        hint="The deepest the relief may go into the material; the whole relief is squeezed into it. 0 for no limit"
        value={m.maxDepthMm}
        min={0}
        max={m.thicknessMm > 0 ? m.thicknessMm : 200}
        step={0.1}
        decimals={2}
        showUnit
        onchange={(v) => depth.setMaterial({ maxDepthMm: v })}
        testid="depth-max-mm"
      />
      <LengthField
        label="Full power burns"
        hint="How deep black burns with this layer's power, speed and passes, measured on a scrap of the same material. Turns the max depth into the depth limit"
        value={m.fullDepthMm}
        min={0}
        max={50}
        step={0.1}
        decimals={2}
        showUnit
        onchange={(v) => depth.setMaterial({ fullDepthMm: v })}
        testid="depth-full"
      />
      <NumberField
        label="Depth limit"
        hint={held
          ? "Max depth ÷ Full power burns: how deep the deepest point goes, as a share of full depth (black at the layer's full power)"
          : "How deep the deepest point goes, as a share of full depth (black at the layer's full power). The whole relief is squeezed into it, so the material isn't burned through"}
        unit="%"
        value={Math.round(depth.limit)}
        min={1}
        max={100}
        presets={[100, 75, 50, 25]}
        presetLabel={(v) => (v === 100 ? 'No limit' : `${v}%`)}
        onchange={(v) => depth.setLimit(v)}
        testid="depth-max"
      />
      {#if depth.deepestMm !== null}
        <p class="note" data-testid="depth-deepest">
          {m.fullDepthMm > 0 ? 'Deepest point' : 'Deepest point asked for'}: {lengthText(
            depth.deepestMm,
          )}{m.thicknessMm > 0
            ? `, leaving ${lengthText(Math.max(0, m.thicknessMm - depth.deepestMm))} of ${lengthText(m.thicknessMm)}`
            : ''}.
        </p>
      {/if}
      {#if m.maxDepthMm > 0 && m.fullDepthMm <= 0}
        <p class="note" data-testid="depth-measure">
          Measure how deep full power burns on a scrap, so the map can hold to the max depth. Until then the
          depth limit is set by hand.
        </p>
      {/if}
      {#if short}
        <p class="note" data-testid="depth-short">
          Full power only burns {lengthText(m.fullDepthMm)} deep, so the relief stops there. Slow down or add passes
          to go deeper.
        </p>
      {/if}
      {#if depth.throughRisk}
        <p class="warn" role="alert" data-testid="depth-through">
          The deepest point would come within a tenth of the material's thickness. Lower the max depth.
        </p>
      {/if}
      <Toggle
        label="Keep the original underneath"
        hint="Keeps the image, hidden, under the depth map, to make another map from later"
        checked={depth.keepOriginal}
        onchange={(c) => (depth.keepOriginal = c)}
        testid="depth-keep-original"
      />
    </section>
  </div>

  <footer class="foot">
    <button
      type="button"
      class="btn start go"
      disabled={applying || image.locked}
      title={image.locked ? `Unlock “${image.name}” in the Layers panel to make its depth map` : undefined}
      onclick={apply}
      data-testid="depth-apply"
    >
      {#if applying}<LoaderCircle size={15} class="spin" />Making the map…{:else}<Layers size={15} />Add to
        design{/if}
    </button>
  </footer>
</aside>

<style>
  .warn,
  .note {
    margin: 0;
    font-size: 12px;
  }

  .warn {
    color: var(--ol-signal);
  }

  .note {
    color: var(--ol-text-2);
  }

  .panel {
    width: 260px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-left: 1px solid var(--ol-border);
    background: var(--ol-surface);
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 14px;
  }

  .step {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 14px;
    border-top: 1px solid var(--ol-border);
  }

  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: var(--ol-fs-md);
  }

  .num {
    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--ol-surface-2);
    border: 1px solid var(--ol-border);
    font-size: var(--ol-fs-xs);
    font-weight: 600;
    color: var(--ol-text-2);
  }

  .lead {
    margin: 0;
    font-size: var(--ol-fs-sm);
    color: var(--ol-text-2);
  }

  .presets {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .chip {
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid var(--ol-border);
    background: var(--ol-bg);
    font-size: var(--ol-fs-sm);
  }

  .chip[aria-checked='true'] {
    border-color: var(--ol-signal);
    background: var(--ol-signal-tint);
  }

  .segmented.fill {
    display: flex;
  }

  .segmented.fill button {
    flex: 1;
    padding: 0 6px;
  }

  .foot {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 14px 14px;
    border-top: 1px solid var(--ol-border);
    background: var(--ol-surface);
  }

  .go {
    justify-content: center;
  }
</style>
