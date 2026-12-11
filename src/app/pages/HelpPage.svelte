<script lang="ts">
  import Bug from '@lucide/svelte/icons/bug';
  import MessageCircle from '@lucide/svelte/icons/message-circle';
  import Plug from '@lucide/svelte/icons/plug';
  import Download from '@lucide/svelte/icons/download';
  import Layers from '@lucide/svelte/icons/layers';
  import Flame from '@lucide/svelte/icons/flame';
  import Bluetooth from '@lucide/svelte/icons/bluetooth';
  import RotateCw from '@lucide/svelte/icons/rotate-cw';
  import PenTool from '@lucide/svelte/icons/pen-tool';
  import Image from '@lucide/svelte/icons/image';
  import Play from '@lucide/svelte/icons/play';
  import Scan from '@lucide/svelte/icons/scan';
  import Crosshair from '@lucide/svelte/icons/crosshair';
  import Save from '@lucide/svelte/icons/save';
  import Wrench from '@lucide/svelte/icons/wrench';
  import Compass from '@lucide/svelte/icons/compass';
  import Keyboard from '@lucide/svelte/icons/keyboard';
  import type { Component } from 'svelte';
  import { ISSUES_URL } from '$lib/config/app';
  import { formatCombo } from '../lib/keys';
  import { LISTED_SHORTCUTS } from '../shortcuts';
  import { route } from '../state/route.svelte';
  import { ui } from '../state/ui.svelte';
  import PageShell from './PageShell.svelte';
  import ConnectTroubleshooter from '../connect/ConnectTroubleshooter.svelte';
  import Unplug from '@lucide/svelte/icons/unplug';

  const topics: Array<{ icon: Component; title: string; items: string[] }> = [
    {
      icon: Plug,
      title: 'Connect',
      items: [
        'Use Chrome, Edge, Opera or Brave on a desktop. Machine control needs Web Serial.',
        'Connect laser, then pick the USB port, or choose Bluetooth from the button’s menu. Laser Forge finds out which laser it is (GRBL or LaserPecker) and picks a matching machine profile.',
        'Bluetooth or USB marked “Set up” in the Connect menu opens a picture guide: a browser setting to switch on (Bluetooth on Linux and in Brave), Bluetooth to turn on, or a browser that can reach lasers.',
        'Try the virtual machine to practise without hardware.',
      ],
    },
    {
      icon: Download,
      title: 'Import',
      items: [
        'Drop SVG, DXF, PNG, JPEG, WebP, AVIF, BMP or GIF files onto the app, or use the Image tool in the toolbar above the canvas.',
        'Ink only mode is for a photo of a pen or marker drawing. Use Import a drawing (the pen button beside the Image tool, Ctrl+Alt+I, or the Menu), or drop the photo on “Drop here for ink only mode”. The paper, shadows and uneven light go, leaving black ink on a transparent background. Undo brings back the full photo. An image already on the bed can be cleaned the same way with Ink only mode in its settings or in Bitmap mode, and phone scanning has an Ink only mode switch.',
        'Scan art with phone (the QR button beside the Image tool, or the Menu) shows a QR code. Open it on a phone on the same Wi-Fi and take photos; each one is added to the project. If the page does not load on the phone, allow Laser Forge through the computer’s firewall.',
        'SVG sizes come from width, height and viewBox. Files from tools that export at 72 ppi can be adjusted in the import dialog.',
        'Convert text to paths in your editor before exporting SVG.',
        'DXF imports lines, polylines, arcs, circles, ellipses, splines and blocks. Units come from the file and can be changed in the import dialog. Explode text and hatches to outlines in your CAD tool first.',
        'Open (⌘O) takes .olaser projects and G-code files (.gcode, .nc, .ngc), which run as they are.',
      ],
    },
    {
      icon: PenTool,
      title: 'Text and outlines',
      items: [
        'Click with the Text tool and type right on the bed. Double-click a text, or select it and press Enter, to edit it in place; Esc or a click elsewhere finishes. Emptied text is removed.',
        'The font picker lists every Google Font, plus Uploaded and System tabs. Upload TTF, OTF or WOFF files; they stay in this browser.',
        'System fonts need Chrome or Edge: open the System tab and allow font access once.',
        'Text keeps its outlines in the project, so it burns the same on a computer without the font.',
        'Outline (O) draws one cut line around everything selected. A logo and a key-ring hole selected together get a single outline around both.',
      ],
    },
    {
      icon: Layers,
      title: 'Layers',
      items: [
        'Line follows paths: cuts and scores. Kerf offset grows outlines and shrinks holes.',
        'To leave a line out of the job but keep it in the design, pick two of its nodes in the Nodes tool (N) and press D: it turns dashed, and D again burns it. Shift+D (or right-click → Invert Skip) swaps burned and skipped lines: between the picked nodes, or every line of the selected shapes when no nodes are picked, so a whole shape can stay on the bed as a guide that never burns. Fill layers still fill the shape.',
        'Fill engraves the inside of closed shapes with scanlines at any angle.',
        'Layers run top to bottom. Drag rows to reorder. Objects sit under their layer and drag between layers. The bolt toggles output, the eye toggles visibility. Deleting a layer asks where its objects go.',
        'Drag any field label left or right to scrub its value. Fields accept math like 100/3.',
        'The × field at the end of the selection bar scales what is selected about its anchor: 2 doubles it, 0.5 halves it. It counts from the size when you selected it, so 1 puts it back. With the chain unlinked it splits into W× and H× to stretch one way. Another selection, or a resize any other way, starts it at 1 again.',
        'Dragged objects snap their edges and centres to other objects and to the bed, with a guide line. Hold Alt to move freely, Shift to keep to one axis.',
        'Snap to grid (the magnet beside the zoom controls, or G) puts what you draw on the grid: rectangle, ellipse and shape corners, text, pen nodes, dragged path nodes and dragged edges. A dragged selection puts its anchor, the point X and Y show, on a grid point. Click the spacing beside the magnet to change the grid, in mm or inches; it is also in Preferences. Hold Alt to place freely.',
        'Art past the work area is flagged at the top of the canvas. Move in brings it back; switching to a smaller machine does this for you.',
        'Material picks published settings for engraving or cutting. LaserPeckers use their own tables; other lasers use the profile’s laser power. Test on a scrap first.',
        'Menu → Material test grid (or right-click the bed → Material Test Grid) makes a grid of squares that step through two settings, power across and speed down by default (passes and line interval too). Each square gets its own layer with its settings; the values are engraved along the top and left. Pick Engrave to test fills or Cut or score to test lines. It lands in the middle of the bed as one group: move it onto scrap, frame, run, and copy the best square’s settings to your layer.',
      ],
    },
    {
      icon: Image,
      title: 'Photos',
      items: [
        'Images go on an Image layer. Pick a dithering mode and watch the bed preview update.',
        'Line density sets dots per inch. 254 dpi is 0.1 mm per line, a good start for diode lasers.',
        'Grayscale maps brightness to power between Min power and Power.',
        'Rotate images using the angle field or canvas handle. Engraving scanlines follow the image angle.',
        'Turn on Reference image in the Image section (or right-click → Use as Reference) to keep a photo or sketch only as a guide. It shows faded under your art, with its own opacity, and moves to a Reference layer. It never burns, frames or prints. On the bed it is the background: a drag across it draws a selection box around the lines traced over it, and a click selects the reference itself, after which it drags like anything else.',
        'Trace by hand draws over a reference with the pen: click for a corner node, drag for a curve, click the first node to close, Enter or a double-click to end an open path, Backspace to take back a node. The pen stays out for the next outline; Esc cancels a path, and Esc again stops tracing. Hold Space and drag to pan, and use the mouse wheel to zoom in on detail.',
      ],
    },
    {
      icon: Play,
      title: 'Preview and export',
      items: [
        'Preview shows burns shaded by power and travel moves dashed. Press play or drag the slider. In order steps through the job as it runs; All layers steps every layer at once, each drawn to the same share of its moves.',
        'The time is an estimate based on your machine’s acceleration settings.',
        'Export G-code (the G-code icon at the end of the toolbar, or Menu → Export G-code) saves a file for SD cards or other senders.',
        'Pricing, in the side panel in Preview, works out how many pieces fit on a sheet, what each costs to make, a suggested retail price after markup and fees, the profit, and what you earn per hour. Name it and Save to keep it as a product; products stay in this browser.',
        'How a photo engraves is set in Design: select it and the Layers panel shows its layer’s dithering, line density, brightness, contrast, gamma, speed, power and scan direction, and the bed shows the dithered result as you change them. Reset tone puts brightness, contrast, gamma, threshold and invert back. If other images share the layer, Give this image its own settings in the Image section moves it to a copy of the layer.',
        'Bitmap mode (next to Design and Preview) separates colors and shows each photo beside its engraving; the engraving settings stay in Design. Open it on one image by double-clicking the image, pressing Enter with it selected, or clicking Edit image in its settings. Done takes you back to Design.',
        'In Bitmap mode, Separate removes backgrounds and splits a photo into layers. Click colors on the image, or drag across a gradient to pick its whole range. Subtract picks (the Subtract switch, or hold Alt) take colors back out of the selection. Then erase them to transparency, keep only them, or move them to a new layer. Repeat to peel foreground, midground and background apart.',
        'Under the original in Bitmap mode, Colors sets the checkerboard boxes shown behind transparent and erased areas (light, dark, white, black, wood or two colors of your own) and the color of the selection highlight. Pick a backdrop that contrasts with the image so cut-out edges are easy to check.',
        'Depth mode (between Bitmap and Preview) makes depth maps for 3D relief engraving: white stays untouched and black burns deepest. Open it from the tab, from Depth map in an image’s settings, or with Make Depth Map on the right-click menu. Beside the original it shows the depth map, or Relief, a lit picture of the carving it makes.',
        'In Depth mode, start from a style (Photo relief, Soft relief, Dome, Chisel or Terraced) and fine-tune it. Photo tones turns each tone into a height, light or dark tones highest, with Detail from the broad form only up to every detail. Shape raises logos and lettering from their outline: Round domes, Chamfer bevels or V-carves, Cove curves in, over the slope width you set, with optional texture from the image. Raised or Carved, Smoothing, the depth curve and Steps (flat terraces) finish it.',
        'Add to design puts the map exactly over the image, on its own layer engraved in Grayscale, so the laser’s power follows the gray; the original stays hidden underneath unless you turn that off. More passes or a slower speed carve deeper. One undo takes the map back out.',
      ],
    },
    {
      icon: Scan,
      title: 'Run a job',
      items: [
        'Frame traces the job outline with the laser off. Turn on frame power in Machine profiles if you want a faint dot.',
        'Under Frame, pick Selected to trace only the selected objects, and Outline to trace snugly around round or odd shapes.',
        'Start job checks the machine is idle and asks you to confirm safety. Machines with limit switches home before the job and again when it finishes.',
        'Stop, or Esc, halts the laser at once. Pause holds motion and Resume continues.',
        'Overrides change speed and power live while a job runs.',
      ],
    },
    {
      icon: Crosshair,
      title: 'Machine',
      items: [
        'Jog with the pad or arrow buttons. Home runs $H when homing is enabled.',
        'An alarm shows what happened and what to do. Unlock ($X) clears it once the cause is fixed.',
        'The console shows every line sent and received. Download the log when reporting a hardware bug.',
        'Device settings lists $$ values with descriptions and saves a backup file.',
      ],
    },
    {
      icon: Flame,
      title: 'CO₂ lasers',
      items: [
        'Pick your machine in the Machine panel. CO₂ machines burn at constant power (M3) and show speeds in mm/s; change either under Machine profiles.',
        'CO₂ tubes on a GRBL board connect over USB like any other laser, and the safety check adds water cooling.',
        'Ruida controllers (Thunder, Aeon, OMTech and most other CO₂ machines) run exported .rd files: Export .rd, copy it to a USB stick, then load, frame and start it on the laser’s panel.',
        'Ruida jobs use bed positions: the job burns where it sits on screen.',
      ],
    },
    {
      icon: Bluetooth,
      title: 'LaserPecker',
      items: [
        'Pick LaserPecker LP2 or LP3 under Machine, then Connect Bluetooth (or USB with a USB-A to USB-C cable).',
        'The whole job burns as one image at the Power, Depth and Resolution in the panel. Jobs burn where they sit on the bed.',
        'Frame traces the outline with the beam at its lowest power until you stop it. Pick Selected to frame only the selected objects.',
        'If the laser refuses uploads, switch it off and on again.',
      ],
    },
    {
      icon: RotateCw,
      title: 'Rotary and accessories',
      items: [
        'Add your rotary or slide under Machine profiles (LaserPecker presets come with theirs). Then pick it under Setup in the Machine panel.',
        'On a rotary, enter the object’s diameter: the bed becomes its unrolled surface, one turn tall. Y moves are scaled for a roller or chuck, or sent on the A axis.',
        'Each job starts with the mode G-code of its setup, so the machine switches on its own.',
        'Machines with two lasers list them under Machine profiles. Each layer then picks its laser, and the job switches between them with the laser off.',
      ],
    },
    {
      icon: Save,
      title: 'Files',
      items: [
        'Projects autosave in this browser and appear under Recent projects.',
        'Save writes a .olaser file with all images inside. Open it on any computer.',
        'Machine profiles export and import as .json files.',
        'Print template prints the design at actual size for test fits and alignment.',
        'Preferences sets millimetres or inches. Projects, profiles and G-code always store millimetres, so files open the same either way.',
      ],
    },
    {
      icon: Wrench,
      title: 'Troubleshooting',
      items: [
        'Laser stays on between shapes: enable laser mode ($32=1) from the machine panel.',
        'Error 20 or 22: the machine rejected a command. Check the console for the line.',
        'Alarm 1 or 2: a limit was hit. Unlock, home, and check the job fits the bed.',
        'Job looks mirrored: set the origin corner in Machine profiles to match your machine.',
      ],
    },
  ];
</script>

<PageShell title="Help">
  <div class="contact">
    <a class="card" href={ISSUES_URL} target="_blank" rel="noopener">
      <Bug size={20} />
      <span><strong>Report a problem</strong><span class="muted">Open an issue on GitHub</span></span>
    </a>
    <a class="card" href={ISSUES_URL} target="_blank" rel="noopener">
      <MessageCircle size={20} />
      <span><strong>Everything else</strong><span class="muted">Ask a question on GitHub</span></span>
    </a>
    <button
      type="button"
      class="card"
      onclick={() => {
        route.go('app');
        ui.tourOpen = true;
      }}
    >
      <Compass size={20} />
      <span><strong>Take the tour</strong><span class="muted">A visual walk through every feature</span></span
      >
    </button>
  </div>

  {#each topics as topic (topic.title)}
    <section>
      <h2><topic.icon size={18} />{topic.title}</h2>
      <ul>
        {#each topic.items as item (item)}<li>{item}</li>{/each}
      </ul>
    </section>
  {/each}

  <section id="machine-not-showing-up" data-testid="help-connect">
    <h2><Unplug size={18} />Machine not showing up</h2>
    <ConnectTroubleshooter />
  </section>

  <section>
    <h2><Keyboard size={18} />Keyboard shortcuts</h2>
    <dl class="keys">
      {#each LISTED_SHORTCUTS as s (s.label)}
        <div>
          <dt>{s.label}</dt>
          <dd>
            {#each s.keys as k (k)}<kbd class="kbd">{formatCombo(k)}</kbd>{/each}
          </dd>
        </div>
      {/each}
    </dl>
  </section>
</PageShell>

<style>
  .contact {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
    margin-bottom: 36px;
  }

  .card {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    padding: 16px;
    border-radius: var(--ol-radius-lg);
    border: 1px solid var(--ol-border);
    background: var(--ol-surface);
    color: var(--ol-text);
    text-decoration: none;
    text-align: left;
    font: inherit;
  }

  .card:hover {
    border-color: var(--ol-border-strong);
  }

  .card :global(svg) {
    color: var(--ol-signal);
    flex-shrink: 0;
  }

  .card span {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  section {
    margin-bottom: 28px;
  }

  h2 {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: var(--ol-fs-xl);
    font-weight: 600;
    margin-bottom: 10px;
  }

  h2 :global(svg) {
    color: var(--ol-text-muted);
  }

  ul {
    margin: 0;
    padding-left: 20px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: var(--ol-text-2);
    line-height: 1.55;
    font-size: 14px;
  }

  .keys {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 4px 24px;
    margin: 0;
  }

  .keys div {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 4px 0;
    border-bottom: 1px solid var(--ol-border);
  }

  dd {
    margin: 0;
    display: flex;
    gap: 4px;
  }
</style>
