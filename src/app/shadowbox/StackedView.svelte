<script lang="ts">
  /**
   * A simple stacked depth preview: every visible sheet, frame and all, spaced apart in 3D, back to
   * front. Moving the mouse over it tilts the box to look into the gaps.
   */
  import { windowRect } from 'libopenlaser/shadowbox';
  import { materialOf, pieceImage, workingCrop } from './render';
  import { shadowSession as s } from './session.svelte';

  const SIZE = 420;
  let tilt = $state({ x: -18, y: 10 });
  let sheets = $state.raw<Array<{ key: string; url: string; name: string }>>([]);

  const aspect = $derived(s.box.width / s.box.height);
  const frame = $derived({ x: s.box.frameWidth / s.box.width, y: s.box.frameWidth / s.box.height });
  /** Spacing between sheets on screen: thickness, with spacers, scaled to the preview. */
  const gap = $derived(Math.max(10, ((s.box.thickness * (s.box.spacers ? 2 : 1)) / s.box.width) * SIZE * 4));

  $effect(() => {
    void s.version;
    void s.hidden;
    void s.box;
    if (!s.ready) return;
    const timer = setTimeout(() => {
      const crop = workingCrop(s);
      const made: Array<{ key: string; url: string; name: string }> = [];
      for (const p of s.pieces) {
        if (s.hidden.includes(p.key)) continue;
        const image = pieceImage(s, materialOf(s, p.key), crop, SIZE);
        const c = document.createElement('canvas');
        c.width = image.width;
        c.height = image.height;
        c.getContext('2d')?.putImageData(image, 0, 0);
        made.push({ key: p.key, url: c.toDataURL('image/png'), name: p.name });
      }
      sheets = made;
    }, 150);
    return () => clearTimeout(timer);
  });

  function move(event: PointerEvent) {
    const r = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (event.clientX - r.left) / r.width - 0.5;
    const y = (event.clientY - r.top) / r.height - 0.5;
    tilt = { x: x * 50, y: -y * 40 };
  }

  const win = $derived(windowRect(s.box));
</script>

<div
  class="scene"
  onpointermove={move}
  role="img"
  aria-label="Stacked preview of the layers"
  data-testid="shadowbox-stacked"
>
  <div
    class="box"
    style:aspect-ratio={aspect}
    style:transform="rotateX({tilt.y}deg) rotateY({tilt.x}deg) translateZ({(-sheets.length * gap) / 2}px)"
  >
    {#if s.box.backPanel}
      <div class="sheet back" style:transform="translateZ({-gap}px)"></div>
    {/if}
    {#each sheets as sheet, i (sheet.key)}
      <div class="sheet" style:transform="translateZ({i * gap}px)" title={sheet.name}>
        <div class="frame" style:--fx="{frame.x * 100}%" style:--fy="{frame.y * 100}%"></div>
        <img
          src={sheet.url}
          alt={sheet.name}
          style:left="{frame.x * 100}%"
          style:top="{frame.y * 100}%"
          style:width="{(win.width / s.box.width) * 100}%"
          style:height="{(win.height / s.box.height) * 100}%"
        />
      </div>
    {/each}
  </div>
</div>

<style>
  .scene {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    perspective: 1400px;
    border-radius: var(--ol-radius-md);
    background: radial-gradient(circle at 50% 40%, var(--ol-surface-2), var(--ol-bg));
    overflow: hidden;
  }

  .box {
    position: relative;
    width: min(70%, 520px);
    max-height: 80%;
    transform-style: preserve-3d;
    transition: transform 0.08s linear;
  }

  .sheet {
    position: absolute;
    inset: 0;
    transform-style: preserve-3d;
  }

  .sheet.back {
    background: #c9b28c;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.3);
  }

  .frame {
    position: absolute;
    inset: 0;
    box-shadow:
      inset 0 0 0 1px rgb(0 0 0 / 0.25),
      0 1px 6px rgb(0 0 0 / 0.35);
    background:
      linear-gradient(#d8c3a0, #d8c3a0) top / 100% var(--fy) no-repeat,
      linear-gradient(#d8c3a0, #d8c3a0) bottom / 100% var(--fy) no-repeat,
      linear-gradient(#d8c3a0, #d8c3a0) left / var(--fx) 100% no-repeat,
      linear-gradient(#d8c3a0, #d8c3a0) right / var(--fx) 100% no-repeat;
  }

  img {
    position: absolute;
    filter: drop-shadow(0 2px 4px rgb(0 0 0 / 0.45));
  }
</style>
