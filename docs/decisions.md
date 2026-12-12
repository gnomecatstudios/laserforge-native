# Decisions

Append-only log of architecture and product decisions. Newest entries go at the end of each section.

## Product and naming

- **Name.** The app is `openlaser` (domain `openlaser.app`), replacing the "Kerfwright" working name. `APP_NAME` lives in `src/lib/config/app.ts`.
- **Project files use `.olaser`.** The design handoff proposed `.olp`; the owner chose `.olaser`. A project file is a zip with `project.json` and `assets/<id>.<ext>`. Plain JSON with base64 assets is also accepted on open.
- **Machine profiles save as `.json`** (`{ format: "openlaser-machine", version: 1, profile }`). A bare profile object also imports.
- **License: MIT**, matching the owner's other open-source projects. The spec listed GPL-3.0-or-later as an option.
- **Units: millimetres only in v1.** Inch display is deferred.
- **Shape tools ship early.** Rectangle, ellipse and measure are in the design's tool rail, so they ship with v1. Text (and the font picker it needs) stays in M8+.
- **Hosting.** The build uses a relative base (`./`) so it runs from a GitHub Pages project path or a custom domain. Pages and help/about use hash routes (`#/help`, `#/about`).
- **Units: millimetres or inches** (supersedes "millimetres only in v1"). Preferences pick the display; projects, profiles and G-code always store millimetres and mm/min, and `src/app/lib/units.ts` converts at the fields. Nudges stay 1 mm and 10 mm in either system.

## Dependencies

- **Svelte 5, Vite 8, TypeScript strict, Vitest 5, Playwright** per the spec. pnpm 10 is pinned through `packageManager` (Corepack).
- **bits-ui** (headless, tree-shakeable) for dialogs, alert dialogs, dropdown menus and popovers. Native `alert`/`confirm`/`prompt` are never used.
- **@lucide/svelte** for icons, imported per icon (`@lucide/svelte/icons/<name>`). Lucide has no brand icons, so the GitHub mark is an inline SVG.
- **@fontsource/geist-sans and @fontsource/geist-mono** self-host Geist (OFL) so the PWA works offline. Only the Latin subsets in weights 400/500/600 (sans) and 400/500 (mono) are bundled.
- **clipper2-ts** (BSL-1.0): a maintained pure-TypeScript port of Clipper2. It tree-shakes and needs no WASM loading, which suits workers. `geometry/clipper.ts` scales to integer µm (×1000) and hides that from callers. `clipper2-js` was rejected: unmaintained since 2024 and it declares Angular peer dependencies.
- **idb** for IndexedDB, **fflate** for `.olaser` archives, **nanoid** for ids, **fast-check** for property tests, **fake-indexeddb** and **jsdom** for tests.

## Project layer

- **Undo/redo uses immutable snapshots.** Every operation in `project/operations.ts` returns a new Project, so a history entry is a reference and assets (Blobs) are shared. History is capped at 200 steps. Drags and scrubs coalesce into one step by key.
- **Imported art is centred on the bed and kept upright on screen.** On origins other than bottom-left the screen mirrors bed space, so the importer pre-flips art so it reads correctly on screen and on the material.
- **Layers are never empty.** A layer exists only while it holds objects: every commit (and every project opened) drops empty layers, so deleting the last object on a layer removes the layer, and undo brings both back. New layers are created in the same step as the objects that go on them; the + button makes a new layer from the selection.
- **Clicking a layer selects everything on it** (and makes it active), so its objects show on the bed with the selection box and size. Hovering a layer row makes its objects glow. Rows offer "Move selection here" when other objects are selected.
- **Cut and paste keep layers:** the clipboard carries the copied objects' layers, so a layer removed by Cut comes back with its settings on paste.
- **Trace layers group by power** (5 % steps, darkest first). A layer is a set of burn settings, so colors that burn alike share one; a 24-color photo trace lands on a handful of layers.
- **Layers persist and hold objects (supersedes "Layers are never empty").** A layer is a set of burn settings that stays until deleted, so + adds an empty layer and deleting the last object keeps its layer. The Layers panel lists each layer's objects under it; objects drag from one layer to another, and object rows select, hide and glow on the bed like layer rows. Deleting a layer with objects asks where they go (`deleteDestinations`: layers that fit every object, same mode first, nearest in run order first); only when no other layer fits does the dialog say the objects go too. Images fit image layers, vectors and text fit line and fill layers. A trace that replaces its photo still removes the photo's layer when that empties it.

## CAM (vector)

- **Fill region:** each object is resolved with even-odd, so compound paths and text keep their holes. Objects then merge with non-zero, so overlapping objects stay filled where they overlap.
- **Fill scanlines** are computed by direct even-odd crossings on the merged region. This is exact in floating point and fast. Lines sit on a global grid at (k + ½)·interval in the rotated frame, so separate jobs and cross-hatch passes line up. 0°, 90°, 180° and 270° are exact. Bidirectional fills alternate per non-empty scanline.
- **Kerf offset:** each closed contour is offset on its own. Outlines grow and holes shrink for a positive kerf, judged by nesting depth. Contours that collapse are dropped.
- **Ordering** applies to line layers only. Greedy nearest-neighbour where a path becomes available only after every path it contains is done; open paths inside a closed shape count as contained. Ties go to the lower index. The first layer starts from 0,0; later layers start where the previous ended.
- **Layer `visible` is display-only.** `output` decides whether a layer is in the job; `object.visible` decides whether an object is.
- **Mismatched objects are skipped:** images on line/fill layers and vectors on image layers. The layer settings panel says so.
- **Origin anchors follow the screen.** `anchorPoint` uses the profile's origin corner, so "top" means the top as drawn. The anchor is taken from laser-on bounds. A missing machine position or user origin falls back to 0,0 so export still works; starting such a job is blocked in the UI.
- **Warnings:** one blocking `out-of-bounds` per job (covers overscan and travel); `missing-asset` and `empty-job` are blocking; `speed-exceeds-max` (once per layer), `text-unsupported` and `open-path-fill` are not. `out-of-bounds` cannot be overridden on a live machine (see "Jobs and frames stay on the bed").
- **Emitter:** M4 is set once in the header. Toolpaths marked constant switch with `M3 S0` and back with `M4 S0`. S0 stays modal from the header. Zero-length moves are skipped in both optimized and unoptimized output so the two stay comparable. Positions track rounded values so there is no drift. Debug comments use `; <layer name>`.
- **Stats:** burn distance counts G1 with S > 0; travel counts G0 plus laser-off G1.
- **Time estimate:** trapezoid per move with GRBL-style junction-deviation corner speeds and backward/forward planner passes. Defaults when limits are unknown: G0 at 3000 mm/min, 500 mm/s² per axis, junction deviation 0.01 mm. G1 feeds are capped only when $110/$111 are known.

## CAM (raster) and importers

- **Rotated images are rejected** with a blocking `rotated-image` warning and no runs. Mirroring (negative scale) works. The angle field is disabled for selections containing images.
- **Grayscale before resampling** (both linear, a quarter of the cost). Downsampling averages areas; upsampling is bilinear on pixel centres.
- **Transparency** is kept through resampling and composited over white after tone adjustments, so transparent areas never burn, even inverted.
- **Tone:** brightness ±2.55 × value; contrast 259(c+255)/255(259−c); gamma `out = in^(1/gamma)`. Order: brightness, contrast, gamma, invert.
- **Dithering:** error diffusion thresholds at 128 with serpentine scanning; Atkinson keeps its 6/8 error; ordered is Bayer 8×8.
- **Pass-through** skips tone and dithering but still resamples to the DPI grid, then thresholds at 128 (or maps linearly for grayscale).
- **Grayscale power:** levels 1–255 map linearly onto minPower–power; white is power 0.
- **Raster runs:** one run per burned scanline; in-row gaps stay as power-0 segments; overscan is power-0 segments; bidirectional alternates over burned lines only. compileJob repeats passes.
- **SVG colour mapping:** a stroked shape goes to its stroke colour as a line group, even with a fill; fill-only shapes go to fill groups. Closed paths end with an explicit `L` back to the start.
- **SVG styles:** presentation attributes, then `<style>` rules (simple compound selectors), then `style`. Gradients become their first stop colour; patterns their fallback or black. `text`, `use`, `foreignObject`, `clip-path`, `mask` and `filter` are counted and reported after import.
- **Embedded SVG images:** raster `data:` URIs only.
- **G-code preview parser** assumes G17 with incremental I/J (GRBL default); G4/G10/G28/G30/G38.x/G92 axis words are parameters; arcs flatten at 0.05 mm. `splitGcodeLines` strips comments only; lines of 80+ characters are reported and never rewritten.
- **Image DPI metadata** comes from PNG pHYs, JPEG JFIF and EXIF; values outside 10–10000 dpi are ignored; default 254 dpi, shrunk to fit the bed.
- **Palette names:** the last three palette colours are named Coral, Sky and Bone.

## UI

- **Canvas** is Canvas 2D. Vector objects cache an object-space `Path2D` and are transformed with `addPath`, so strokes keep a constant pixel width. The toolpath preview batches moves into bed-space `Path2D` chunks of 16k moves per power shade, so million-segment jobs redraw with a few dozen stroke calls.
- **A fitted bed follows the window.** After Fit bed, a new project or an opened one, the bed is
  fitted again whenever the canvas changes size (the app window maximizing after it opens, the
  Machine panel docking, a smaller screen), so it never stays small or cut off. Zooming, panning
  or Zoom to item ends that; from then on a resize keeps the zoom and keeps what was in the middle
  in the middle. The canvas buffer is drawn at the display scaling it was sized for, and is sized
  again when the scaling changes without a resize (a window dragged to a screen with another
  scale), so the bed is never drawn too large for its canvas.
- **Image previews** are dithered in a worker at up to 1.5 MP, tinted in the layer colour and cached per object and settings. The raw image shows faintly while a preview computes.
- **Two workers:** compile on one (a newer compile restarts it), parsing and image previews on the other, so a long photo compile never blocks previews.
- **Esc stops a job from anywhere,** including text fields. Every other shortcut stays out of text fields (SPEC §9.6) and out of open dialogs.
- **Browser shortcuts are remapped:** ⌘/Ctrl+N, O, S, ⇧S, I, E, P, Z, ⇧Z, Y, C, X, V, D, A, 0, =, −. Digits match by physical key so Shift+1/Shift+2 work on any layout. `P` toggles Design and Preview (Tab stays for focus navigation).
- **Printing:** the template is a true vector SVG in millimetres (curves stay curves), with corner marks and a 50 mm scale bar. Actual size or fit to page.
- **Error boundaries** (`<svelte:boundary>`) wrap every region: top bar, tools, canvas, each side panel, console, status bar, dialogs, tour and pages. A failure shows a compact retry card in place of that region only.
- **First-run tour** is stored as a flag in `localStorage` (`openlaser.tour.v1`). Its last step picks a machine profile, which covers the spec's onboarding step. Every entry in `src/app/features.ts` must appear in a tour step; a unit test enforces it.
- **Stop stays visible on Help and About** while a machine is connected (a sticky Stop strip), so navigating away never hides it.
- **`machine.svelte.ts` is kept as one file (~500 lines)** so the safety-critical start, frame and stop flow reads top to bottom. Wake lock and console batching live in `machine-support.ts`.
- **Machine presets** (`packages/libopenlaser/src/project/machine-presets.ts`): 55 GRBL lasers researched from manufacturer and retailer pages (October 2026), plus three generic sizes. Sizes are working travel, which can be smaller than the honeycomb or frame (the Two Trees TS3 is 300 × 200 mm on a 300 × 300 bed). Air assist is preset only where the maker documents M8. Stock non-GRBL machines (xTool D1, Jinsoku app firmware, Snapmaker, LaserPecker) are left out. Presets are searchable and grouped by brand in the tour and in Machine profiles.
- **Aspect lock is off by default** so W and H edit independently, as typed. The chain button turns it on; Shift still keeps aspect while dragging a corner handle.
- **New text and library shapes are placed upright on every origin corner.** On beds homed at the top or right the screen mirrors bed space; imports already pre-flipped for that, but the Text tool and drawn library shapes placed object space as is, so text came out upside down on top-left machines (LaserPecker) and mirrored on Ruida's top-right. They now take the same flip (`uprightIn`, `uprightTextAt` in `src/app/lib/placement.ts`), with the click as the text's top-left on screen. Text made before the fix keeps its old transform.
- **Shape tools are one-shot:** drawing a rectangle or ellipse returns to the Select tool with the new shape selected.
- **Open menus keep their plain keys.** A bits-ui dropdown exists in the page only while open (`[role="menu"][data-state="open"]`), so while one is, shortcuts without Ctrl/⌘ stand aside: arrows, Enter and letters (type-ahead) go to the menu and Escape closes it. Before, Delete deleted the selection behind the Menu, E picked the Ellipse tool and Escape cleared the selection with the menu still open. Ctrl/⌘ shortcuts still run, so Ctrl+S saves and never reaches the browser, and Esc still stops a job first.
- **Every key the tool rail shows is a shortcut.** T picks Text and S picks Shapes (the shape last chosen in its menu, a star until then); the buttons had shown both keys with nothing behind them. A unit test reads `ToolRail.svelte` and fails if a key it shows has no shortcut.
- **Small windows, down to 800 × 480** (the Raspberry Pi 7-inch touchscreen), replacing a fixed 1100 px minimum. Width tiers, all in CSS: below 1350 px the machine pill drops the bed size (it is in the tooltip); below 1250 px it shows only its icon, state and chevron, the autosave note shows only when it warns, and a long project name truncates first (near 1100 px the pill used to squeeze to an empty outline with its state spilling over the view buttons); below 1100 px the side panel is 300 px, the Machine panel 270 px, the selection fields narrower, and layer rows drop the idle move button and rename pencil (double-click and F2 still rename); below 1024 px Menu and Connect laser keep only their icons (Connect's label stays for screen readers); below 900 px the Machine panel opens over the left of the bed so the bed keeps its width. Windows of 1350 px and up are unchanged. An e2e test checks the top bar at 800, 1024, 1100, 1101, 1200, 1280 and 1440 px.
- **Keyboard-opened file choosers in e2e** go through `chooserFromKeys` (`tests/e2e/helpers.ts`). Playwright turns on chooser interception without waiting for it, so a lone key press could reach the page first and the chooser opened unseen (about 1 run in 25 under load). One round trip to the page before pressing closes the race; clicks were never affected.

## Text and shapes (from curvesmith)

- **Text objects cache their outlines.** CAM is pure and cannot load fonts, so a `TextObject` stores `paths` (Y-up mm) next to its text and style. Edits commit at once; the outlines follow as a silent update to the same undo step. Text without outlines (font not loaded) is a blocking CAM warning, so a job never silently drops it.
- **Fonts:** the Google Fonts catalogue (`public/fonts/google-fonts.json`, from Fontsource via `pnpm fonts:update`), single-face TTFs from the Fontsource CDN cached in IndexedDB, outlines via opentype.js (lazy-loaded). Picker rows preview with Google's css2 `&text=` subset. Workbox caches fonts and previews so they work offline once seen. Default font: Geist 500 (bundled, monolinear, sturdy at small sizes).
- **Text block anchoring:** new text puts its top-left at the click; when outlines change size the top-left stays fixed.
- **Shape library** ported from curvesmith (28 shapes). Shapes are stretched to fill their box exactly so the drawn size is the cut size. A vector made with the Shapes tool keeps a `shape` spec (kind, params, box) so its parameters stay editable.
- **Console placement:** always visible at the bottom of the right column, next to the machine controls, with a draggable height.
- **Enter in picker search** picks the first result and calls `preventDefault`, so the keypress cannot reopen the popover through its trigger.

## Image tracing (from curvesmith)

- **Engine** ported from curvesmith (`src/lib/trace`): OKLab palette, speckle merge, contour loops, staircase removal, Schneider curve fitting and corner detection, in a module worker. A new trace restarts the worker so the live preview follows the settings.
- **Laser defaults:** every preset sets `stacked: false`. Stacked colour layers overlap underneath each other, which a laser would burn twice.
- **White means no burn:** traced regions lighter than 92% luminance (the paper background) never become layers.
- **Placement:** one fill (or line) layer and vector object per traced colour, using the image's own transform, so the trace sits exactly over the photo. The image is removed (and its layer when emptied), or kept hidden underneath. With colour and gray traces, layer power scales with darkness.
- **Size:** images are downscaled to 1,600 px on the long side before tracing, which keeps the live preview responsive and is finer than a diode laser's spot at typical sizes.
- **Shortcut:** Shift+T. ⌘/Ctrl+Shift+T is reserved by Chrome (reopen closed tab) and never reaches the page.
- curvesmith's AI background removal and upscaling (onnxruntime) are not ported yet.
- **Stepper carets** on every number field. Click steps once, holding repeats after 400 ms, Shift ×10, Alt ×0.1; a press-and-hold is one undo step.
- **Power presets:** on power fields (layer power, min power, frame power) the unit itself ("% ⌄") opens a dropdown of common levels, so there is only one set of carets; typing any value still works.
- **Selection size on the bed:** a width × height pill (mm, one decimal) sits under the selection box and follows drags and edits.

## Framing and the pre-flight

- **Framing has its own section,** pinned above Start job: Frame once, Frame until stopped, laser off or low power (0.1–5 %, the spec's cap), and frame speed. A loop runs frame passes back to back through the job runner, so Stop behaves the same; "Finish this pass" ends the loop gently. Turning low power on asks for confirmation (eye protection).
- **Frame all or the selection, as a box or an outline** (v3.0.13). Two toggles above Laser and Speed: Objects (All, Selected) and Shape (Box, Outline). Selected frames only the selected objects that burn (visible, on an output layer), moved by the job's origin offset so the trace lands where those parts burn within the job; it falls back to All when the selection is cleared and is kept for the session only. Outline traces the convex hull of what burns (a rubber band around the parts), which shows whether round or odd pieces fit on scrap; Box is the previous rectangle and stays the default. The shape is a preference. For the whole job the hull comes from the compiled laser-on moves; for a selection from the objects' flattened outlines and image corners. `convexHull` (`geometry/hull.ts`) drops points inside the octagon of eight extreme points before Andrew's monotone chain, so a raster job with millions of moves stays fast. `buildOutlineFrameGcode` traces any ring with the same speed, power cap and rotary mapping as the box, and the box is now that ring with four corners (identical G-code). Only a frame of the whole job marks it "Framed" in the pre-flight, and the pre-flight's "Frame first" always frames the whole job.
- **LaserPecker frames rectangles only** (its preview command takes a rectangle), so it offers Objects but no Shape. Selected encodes only the selected objects to get their rectangle; jobs burn at bed positions, so that is where they burn in the job.
- **The pre-flight shows on every job start,** stricter than SPEC §11.7. It shows the hazards with illustrations, the job's size, time, peak power and layers, and whether this outline was framed (with "Frame first"). The first job of a session needs one checkbox ticked, which confirms every hazard on the list (one tick instead of four, or five on CO₂); later jobs show it pre-ticked for a one-click start.
- **Frame panel layout:** two slim unlabeled toggles (Objects: All or Selected; Shape: Box or Outline), two equal fields (Laser 0–5 %, where 0 is off, with presets; Speed) and one Frame button with an attached Repeat toggle; it reads "Frame selection" when Selected is on. The toggles have no labels so the pinned controls stay short on 600 px Pi screens. Turning the laser on for framing asks for confirmation.
- **The Frame section folds,** as the console does: a chevron on its "Frame" heading folds it to that one line, keeping the status on the right (Laser stays off, Tracing, Homing…), so Start job and Stop sit higher on short screens. Folded, it hides the toggles, fields and the Frame button; a running frame loop still shows "Stop after this pass". The choice is kept in the browser (`openlaser.frame.open`); it starts open. The pre-flight's "Frame first" still frames when folded.
- **Stop is enabled only when there is something to stop** (a job, a frame, or a Run/Jog/Home/Hold/Door/Check state); it stays visible while connected. This departs from DESIGN §7 ("never disabled") at the owner's request: an always-live Stop at idle sent a feed hold that stranded the machine in Hold.
- **Job ghost.** While a job or frame runs from a user or current origin, the design view draws a faint copy of the output layers moved by the job's origin offset (`JobPlan.offset`, captured at start so a current-origin ghost does not follow the head). Absolute jobs have a zero offset and draw nothing extra.
- **Burning layer.** The emitter records each layer's first G-code line (`layerStarts`); the machine store maps the runner's acked line count onto it, and the layer's row shows a pulsing "Burning" tag with a red border. Frames show none.
- **The pass counter follows the head.** It counts the planner queue in moves (one GRBL block each; lines that do not move, such as M5, take none) and takes it off the moves of the acknowledged lines, using Bf when reports carry it and 15 blocks when not. GRBL 1.1 leaves Bf out by default ($10=1), and once every line is acknowledged the count stops while the planner still holds the last 15 moves, so a short last layer (a cut square's passes are 4 lines each) or the last passes of a layer never showed. So the reported head position is also matched against the moves GRBL has taken (`src/app/lib/head-follow.ts`, 0.05 mm), from the furthest move reached: the earliest match wins, so a pass that retraces the one before is counted late, never early. The first move runs from where the head stood at start. A-axis rotaries skip the match (their Y does not move); Y rotaries divide the head's Y by the scale.
- **Toasts go by the clock.** Each toast stores its wall-clock expiry; one timer sweeps the next expiry and the Toaster sweeps again on `visibilitychange` and `focus`, since hidden tabs throttle timers and left toasts up long after their ring had drained. A repeat of a message already showing folds into it (×N) and restarts its time; toasts with actions and other tones stay separate.
- **Stop outside a job:** a jog is ended with jog-cancel (machine returns to Idle); other manual motion gets feed hold then soft reset, so nothing queued resumes later. Any hold outside a job shows a banner with Resume (`~`) and Clear (reset).
- **Import formats:** SVG; DXF (ASCII); PNG, JPEG, WebP, AVIF, BMP, GIF (first frame); G-code (.gcode, .nc, .gc, .ngc, .txt); .olaser. AVIF decodes natively in Chromium; TIFF and HEIC would need bundled decoders and are left out.
- **Two ways in:** the Image tool (in the tool rail with the drawing tools, ⌘I) takes SVG, DXF and raster images; Open (⌘O) takes .olaser projects and G-code. Dropping files on the canvas accepts all of them. A file that lost its extension is sniffed on Open: a zip or openlaser JSON is a project, anything else is G-code.
- **Console auto-scroll** follows the newest line (keyed on the last entry, since the line count stops changing once the 2,000-line view is full). A header toggle and a preference turn it off.

## DXF import

- **ASCII DXF only.** Binary DXF is rare and gets a message asking for ASCII.
- **Entities:** LINE, LWPOLYLINE and POLYLINE (with bulges), CIRCLE, ARC, ELLIPSE, SPLINE and INSERT (nested, rotated, scaled, arrayed). Arcs and ellipses become exact cubics; splines are evaluated as NURBS and sampled 24 times per knot span; fit-point-only splines become Catmull-Rom cubics. Planar entities with extrusion (0,0,-1) are mirrored as AutoCAD does.
- **Skipped and reported:** text, dimensions and leaders, hatches, solids and meshes, entities on off or frozen layers. Paper space is ignored.
- **Units:** `$INSUNITS` (in, ft, mm, cm, m); unset means mm. The import dialog switches units.
- **Colors:** true color, then ACI, then BYLAYER, with BYBLOCK and layer 0 inheriting from the INSERT. ACI 7 shows black. Each color becomes a line layer through the SVG mapping, so the dialog and layer matching are shared.
- **Chaining:** open pieces of one color whose endpoints meet (within 1e-4 drawing units) are joined, and a chain that returns to its start becomes a closed shape so fills and kerf offsets work on CAD outlines.
- **Bed contrast:** the canvas draws each layer in an ink mixed toward white (dark bed) or black (light bed) until it reaches 4.5:1 against the bed (`src/app/canvas/ink.ts`). The layer keeps its own color, so color matching on later imports still works.

## Connection help

- **“Laser not showing up?”** opens a four-step walkthrough (power, USB or Bluetooth, driver, last checks) from the Machine panel and the start screen, and as a Help section. Closing the port picker without a choice shows a toast that links to it.
- **Driver steps follow the user agent** (Windows, macOS, Linux, ChromeOS) with tabs for the others. Links go to the chip makers: WCH for CH340/CH341, Silicon Labs for CP210x. Linux covers the dialout group and brltty grabbing CH340 ports.
- **Bluetooth:** the port picker runs without filters, so paired Bluetooth serial ports (Chrome 117+) are listed. Wi-Fi is out of scope.

## Analytics

- **Google Analytics on the public site only.** `scripts/gtag.ts` injects the gtag snippet at build time when `OPENLASER_GTAG_ID` is set, which only the Pages workflow does. Dev, CI, e2e and self-hosted builds carry no tag. The ID is validated so nothing else can be injected.

## Outline tool

- **One outline around the selection, always.** Each object's area is taken even-odd (as it burns), all objects are merged non-zero, then offset with Clipper2. Open lines join as strokes as wide as the offset; unloaded text counts as its frame.
- **Pictures count by their opaque area.** A cut-out, a photo clipped by Intersect and a depth map made from one are outlined by their shape, not their rectangular frame. The picture's alpha is read at up to 1600 px on its long side, pixels at least half opaque are traced (`opaqueArea`: the pixel-crack tracer and the trace's curve fit, specks under 3 × 3 px dropped) and kept per picture and size. A fully opaque picture, or one that can't be read, counts as its frame, as before. Apply waits for the reading; the preview shows the frame until it is in.
- **Separate parts are bridged.** When the offset leaves more than one outer edge, the outline is closed morphologically (grow, then shrink, round joins) with the smallest radius that leaves one edge, found by doubling and bisection, then eased ×3 so bridges are broad curves. Parts too far apart for that fall back to the convex hull. The outline never comes closer to any object than the offset.
- **Defaults:** 3 mm, round corners, outer edge only (holes dropped: key-ring blanks and sticker cuts). Negative offsets inset.
- **Result:** one vector object in bed coordinates on an "Outline" line layer, created when missing and reused after that. Preview is drawn dashed in the cut colour while the options are open.

## Local fonts

- **Uploaded fonts** (TTF, OTF, WOFF, TTC) are parsed with opentype.js and stored in IndexedDB (`openlaser-user-fonts`), so they come back on the next visit. WOFF2 is refused: opentype.js cannot read it.
- **System fonts** use the Local Font Access API (Chrome and Edge). The first listing asks permission from a click; afterwards they load at startup when the permission is already granted. Faces are read on demand. Collections (.ttc, common on macOS) are split in `sfnt.ts` and the face matching the PostScript name is used.
- **Precedence:** a local family wins over a Google family with the same name. Text keeps its outlines in the project, so a project still burns on a machine without the font; editing that text there falls back to the cached outlines until the font is available.

## Text position

- **Text keeps its top edge across edits.** Re-outlining shifts the object by the difference in block height (line boxes from the font's ascender and descender). The height the current outlines were made for is stored as `TextObject.blockHeight`; measuring the tallest glyph instead made text creep down by the ascender gap on every edit. Text saved before the field existed uses the glyph measure once.
- **Fonts without the letters.** A font that lacks the text's characters outlines to nothing but still has a block height. That height is stored like any other and anchors the transform (the size estimate is only for text never outlined), and text outlined to nothing is not re-outlined until it changes: before, the two together moved such text by the difference on every pass, forever. The outliner reports the missing characters (`charToGlyphIndex` = 0); see the font fallback below for what the user sees.
- **Editing in place.** A textarea is laid over the text object with a CSS matrix built from the bed transform and the object transform (`text-edit.ts`), so it pans, zooms and rotates with the outlines. The canvas skips drawing that object while it is edited; the textarea shows the live text in the layer's ink, and outlines update underneath as you type. CSS centres glyphs in the line box while the outliner puts the first baseline one ascender down, so the box is shifted by half the difference. Esc, Ctrl/⌘+Enter or a click elsewhere ends editing; text left empty is deleted.
- **The editor draws the outlined font file.** `ensureFont` registers the same Fontsource file the outlines are cut from, bundled faces included, and the textarea names that family first. The bundled `@fontsource/geist-sans` copy is a different Geist release with wider spacing (about 3% at weight 500), so drawing with it made text grow when editing began; it stays second in the list as the stand-in while the file loads, and offline.

## Aspect ratio

- **Proportions are kept by default** for text, images and imported or traced art (SVG, DXF, traces, outlines): their proportions are the design. Rectangles, ellipses (`VectorObject.drawn`) and library shapes are drawn to size and stretch freely. The chain button overrides the default for the current selection only; Shift while dragging a handle flips the setting for that drag.
- **Overlapping glyph contours are merged.** Fonts fill by the non-zero rule, so contours may overlap (the bar of a "t" over its stem). Burned even-odd that overlap was a hole, and in line mode it added cuts inside the letter. `textToPaths` outlines glyph by glyph and merges any glyph whose contours overlap (Clipper2 non-zero union, 0.005 mm flattening); glyphs without overlaps keep their curves. `TEXT_OUTLINE_VERSION` (stored as `TextObject.outlineVersion`) re-outlines older text once on open, in place.

## CO₂ lasers

- **Profiles carry `laserType` (diode, co2), `controller` (grbl, ruida), `constantPower` and `speedUnit`.** Choosing CO₂ turns on constant power (M3: M4 drops power at corners, below where a tube fires), mm/s speeds and air assist. Older profiles load with diode GRBL defaults.
- **GRBL CO₂** keeps the normal connect and detection flow. Detection never guesses a CO₂ preset from bed size alone: a GRBL handshake looks the same from a tube and a diode, so CO₂ presets need their name in the firmware text. The pre-flight check adds water cooling. Layers under 10 % power show a hint that tubes rarely fire there.
- **Ruida** controllers run jobs from their own panel. Their profiles hide connect, console and job origin, and Export writes an `.rd` file (`packages/libopenlaser/src/cam/ruida`), ported from MeerK40t's rdjob.py (MIT): the same header, per-layer settings, absolute moves in µm, checksum and 0x88 swizzle. Encoders are tested against vectors produced by MeerK40t's own functions. Jobs compile with an absolute origin, so they burn where they sit on screen. Live Ruida control (USB or UDP) is out of scope for now: browsers cannot open UDP sockets, and USB needs testing on hardware.
- **Presets:** generic Ruida sizes, Thunder Laser Nova 24/35/51/63, Aeon Mira 5/7/9, OMTech 16×24, 20×28, 24×40, a generic GRBL CO₂ and a K40 with a GRBL board. Sizes from the makers' spec pages, checked 2026-10.
- **Smoothieware reads power as S0 to S1.0** (the OMTech K40+, whose owners report Smoothieware boards; LightBurn forum, checked 2026-12). Every S word was a whole number, so on a scale of 1 each gray was S0 or S1: a grayscale depth map on a K40+ burned as one solid oval at full power, and Max S could not fix it. `MachineProfile.maxS` stays the S that means 100 %; on scales under 100 S words get decimals, enough for about 1000 steps (S0.553 on 1, `project/power-scale.ts`), in jobs and frames alike. Scales from 100 up (GRBL's 1000, 255) are whole numbers as before. The K40+ preset sets 1. A K40+ profile still on 1000 takes 1 once when profiles load (`presetSScaleFor`, settings key `profilesSScaleFixed`), and only once, so a K40+ with a GRBL board keeps the $30 it reports on connect. A renamed profile keeps its scale.

## LaserPecker

- **Source and licence.** The only protocol source is the LaserPecker protocol notes by nerdocs (`docs/protocol.md` in nerdocs/pyrograph). That repository's code is GPL-3.0, so nothing else in it, nor the `laserpecker` PyPI package, was read. openlaser's implementation is written from the notes alone and stays MIT; the README, About page and each protocol module credit the notes. Test vectors are built by hand.
- **An adapter like the others.** The protocol, BLE transport, driver, virtual device and raster encoder live in `packages/libopenlaser/src/machine/laserpecker`, `packages/libopenlaser/src/machine/transport/web-bluetooth.ts` and `packages/libopenlaser/src/cam/laserpecker`. `LaserPeckerConnection` meets the machine contract (a job is the file plus power, depth, passes and position; a frame is a rectangle and resolution step), `laserpecker` in `ENCODERS` builds the file in the CAM worker, and the app adapter (`src/app/machines/laserpecker`) adds the panel, pinned controls, status badge and session. No shared UI checks for LaserPecker. Its connect, Stop and controls follow the connected machine, so picking another profile while it is connected leaves them on screen.
- **Transports.** Bluetooth first (Web Bluetooth, `WebBluetoothTransport`), USB second through the existing Web Serial transport at 460800 baud. The BLE transport tries the three bridge services in the order the notes give, writes without response in 179-byte chunks at least 100 ms apart, and reports `gattserverdisconnected` as a disconnect. Splitting and joining of replies is done by the protocol's `FrameReader`, so serial and BLE share it. The CP210x dongle (AT commands) and Wi-Fi are out of scope.
- **Requests one at a time.** Several queries answer with the same function code and no sub-command echo, so the link sends one request at a time and gives the next frame its matcher accepts to it. Frames nobody waits for (the device acknowledges uploads on its own) are logged and dropped. Status polls every second; five missed polls in a row count as a lost link. Polling pauses during an upload, because the device reads anything sent then as file data.
- **Upload.** Ask for stored file ids; when the job's id is already there, skip the upload. Otherwise: exit, announce the byte count (header included), write the header and image raw (2048 bytes every 50 ms over USB, BLE pacing in the transport), wait for the stored acknowledgement, then start. Nothing is sent after the raw data. A refusal that answers with the exit code is a stuck device: the user is told to switch it off and on.
- **File id from content.** The device keeps a file per id and ignores a re-upload under a known id, so the id is a 32-bit FNV-1a hash of the header's geometry fields (tag, size, step, position, dpi) and the image. The name is left out: renaming a project does not re-upload. Zero is never used.
- **Raster only.** The job becomes one 1-bit bitmap on the device grid: image layers go through `processRaster` at the device DPI (grayscale becomes Floyd–Steinberg, since the device has no grey levels); line and fill layers are drawn from their toolpaths, a pixel wherever a burning segment passes. A point on the far edge of the bounds belongs to the last pixel. Images are packed 1 bit per pixel when the firmware is known to take it (LP2 version ranges from the notes), else 1 byte per pixel. G-code and vector uploads are not implemented: their payloads are undocumented.
- **One power per job (superseded below).** The device burns a file at one power and depth; the panel first held its own Power, Depth and Passes.
- **Positions.** LaserPecker presets home top-left. CAM maps bed mm to the device frame (top-left, y down) from the profile's origin corner, and jobs always use bed positions (the job origin setting is hidden).
- **Safety.** Stop is on screen whenever a LaserPecker is connected, live whenever the driver is busy or the device reports a job or frame (also one started from its own button), and sends print stop, preview stop and exit without waiting. Stop during an upload abandons it before the start command. Nothing starts or resumes on its own; a dropped link fails the job. Framing traces the outline at preview power 1 and asks for confirmation once per session; it runs until Stop framing or Stop. The pre-flight checklist is shared with GRBL.
- **Models.** LP2: 100 × 100 mm, 1K / 1.3K / 2K. LP3: 115 × 80 mm (an oval area per LaserPecker's spec page) with 1K / 2K / 4K; the 4K step code and the LP3's limits are guesses until checked on a device. Unknown firmware gets every step.
- **Virtual LaserPecker.** An in-process device (`VirtualLaserPecker`) answers like an LP2 3.16. Unit tests drive the driver against it on a virtual clock, the shared adapter contract runs on it, the panel offers it for dry runs and e2e uses it.

## Machine adapters

- **Every controller is an adapter.** The owner wants new machines added without touching the shared UI, so machine support is three layers, one folder each, plus registry lines: a machine-layer connection (`MachineConnection` in `packages/libopenlaser/src/machine/adapter.ts`), a CAM encoder (`ENCODERS` in `packages/libopenlaser/src/cam/encoders.ts`) when G-code is not enough, and an app adapter (`MachineAdapter`, listed in `src/app/machines/registry.ts`). Steps in `docs/adding-a-machine.md`.
- **The UI asks the registry.** Stop, Esc, the Help/About Stop strip, the pre-flight, leaving the page, the reload prompt, the machine switcher, the top bar's connect and export, the Machine panel and the console all go through `connectedSession()`, `activeAdapter()` or `shownAdapter()` and the adapter's capabilities (`jobOrigin`, `console`, `gcode`). Nothing outside an adapter checks a controller id. The Machine panel shows the connected machine, else the selected one, so Stop and the controls never vanish when the profile changes.
- **Connections are opaque to payloads.** `run(job)` and `frame(frame)` take whatever that controller's encoder produces; the machine layer still knows nothing about projects or CAM. Common status: connection, activity (idle, framing, sending, running, paused, stopping, busy), progress and error.
- **GRBL is wrapped, not rewritten.** `GrblConnection` holds the existing `GrblDriver` and `JobRunner`; `machine.svelte.ts` builds them through it and its Stop delegates to it (the jog-cancel / hold-then-reset logic moved there unchanged). The rest of the GRBL UI (jog pad, console, overrides, device settings, framing loop) is the GRBL adapter's panel and controls. The existing unit and e2e tests pass unedited.
- **Ruida is an adapter without a live link.** Its encoder is `ruidaEncoder` (absolute origin, MeerK40t-derived emitter); its panel is the USB-stick steps. `compileJob` no longer checks for Ruida: `CompileInput.absoluteOrigin` is set by the preview for adapters without `jobOrigin`.
- **`profile.controller` is a registered adapter id** (`LaserController = string`). `parseMachineProfile` takes the registered ids and falls back to the first; `adapterFor` falls back to GRBL for profiles naming an adapter that is gone.
- **Contract tests.** `tests/unit/machines/contract.test.ts` checks every registered adapter (unique ids, complete description, machine-file round trip) and drives every live one over its virtual device through a droppable mock transport: connect idle, run to completion, stop mid-job, pause and resume, frame and stop, a dropped link fails the job and fires `onLost`, disconnect is quiet.

## Accessories, rotary and laser sources

- **Hardware lives in the machine profile.** LightBurn makes LaserPecker users press console M-code buttons to change laser or mode and retype the work area for each mode. openlaser keeps it in the profile: `laserSources` (label, wavelength, select G-code, device code), `accessories` (rotary or slide: work area, start G-code, rotary setup) and `flatModeGcode`. Profiles from older versions load with none. Machine files keep them and drop malformed entries.
- **One switch per job.** The Machine panel's Setup (`AccessoryPicker`, shown for every adapter whose profile has accessories) picks Flat bed or an accessory, stored in the project's job settings with the object diameter, so it is undoable and travels with the design. Everything else follows from it in `packages/libopenlaser/src/project/accessories.ts`: the work area (canvas, bounds check, preview), the mode G-code at the start of every job (flat or accessory), and the rotary's axis mapping. The choice locks while a job runs.
- **Rotary maths.** A rotary unrolls the object: the work area is the rotary's width by one circumference (π × diameter), capped by the most the rotary turns through. Roller: controller units per surface mm = units per turn ÷ (π × roller diameter), whatever the object. Chuck: units per turn ÷ (π × object diameter). On the A axis the units are degrees and Y words go out as A. Machines that convert surface mm themselves (LaserPecker's own protocol) take positions unscaled (`deviceScales`). The emitter applies the mapping as it writes each move, so toolpaths, bounds, stats and the preview stay in surface mm; the preview parser reads A or scaled Y back the same way; framing uses the same mapping. The head position GRBL reports is converted back to surface mm for the current-position origin; an A-axis rotary starts at its current angle.
- **Laser per layer.** With two or more sources a layer picks one (first by default). G-code jobs switch with the laser off (`M5 S0`, the select G-code, then the layer's laser mode again) whenever the next layer's laser differs, in layer order; layers are not reordered. LaserPecker's own protocol burns one file at one laser type, so its encoder builds one file per laser in order of first use, each at its first layer's power, and the connection runs them back to back as one job. A stopped or failed part ends the job.
- **LaserPecker accessories on its own protocol.** The print start and the rectangle preview carry the object diameter (× 100); a rotary frame uses the rotary preview mode. Before a job the connection reads the device settings and, when the rotary or slide flag differs, writes them back with only that flag changed (every other byte as read, per the protocol notes). Unverified on hardware.
- **LP4 and LP5 on the G-code path.** LaserPecker's LightBurn guides run them as GRBL devices with M-codes: M3010/M3011 pick the 450 nm or 1064 nm laser, M3030/M3031/M3032 select normal, slide and rotary modes, max S 255. Their presets are GRBL profiles carrying those as laser sources, flat-mode and accessory G-code, with the numbers from LaserPecker's own LightBurn device files (`LP4.lbdev`, `LP5 Regular Mode.lbdev`, `LP5 Slide Extension Mode.lbdev`, read 2026-11): 460800 baud, S 255, origin top left (their Mirror Y). LP4 160 × 120 mm, slide 160 × 300, rotary a chuck on Y at 256 mm per turn, up to 628 mm around; LP5 120 × 160 mm, slide 300 × 160 (LightBurn does not drive the LP5 rotary). LP2 presets carry a slide (100 × 300) and a rotary (up to 628 mm around), the LP3 its electric roller (65 × 65); those sizes need confirming on devices.

## Complex scripts (Bangla and others)

- **Subsets on demand.** Fontsource serves each Google font as one file per subset. The catalogue now lists each family's non-latin subsets (`google-fonts.json` field 6, numbered CJK slices left out; 113 → 160 KB), and the loader fetches, caches and registers a subset face (`{id}-{subset}-{weight}-{style}`, with its `unicode-range` so the editor draws it) only when a text has characters from it. Latin faces keep their old cache keys. `src/lib/fonts/scripts.ts` maps characters to subsets.
- **HarfBuzz for everything outside latin.** opentype.js cannot reorder or combine Indic glyphs (ি before its consonant, ো around it, conjuncts such as ক্ষ, reph). Each line is split into runs: latin characters stay on the primary face through opentype.js, byte for byte as before; other scripts go to HarfBuzz (harfbuzzjs 1.6.3, MIT, 441 KB WASM loaded on first use) with that subset's face, or the whole file for uploaded and system fonts, which carry every script in one file. Spaces and joiners (ZWJ, ZWNJ) stay inside their run so a word is never split. Glyph outlines come from HarfBuzz and pass through the same path conversion and overlap merge. Letter spacing goes between clusters, never between a consonant and its marks. Runs are laid out left to right: a line that is all Arabic or Hebrew shapes correctly, mixed right-to-left and left-to-right lines are not reordered.
- **Outline version 3.** Text saved earlier re-outlines once on open (in place); text an older outliner drew as nothing (Bangla before this) gets its outlines then.
- **Offline.** The WASM is in the PWA precache; subset faces join the Fontsource runtime cache and IndexedDB like latin ones. Vite does not pre-bundle harfbuzzjs in dev, so it finds its WASM next to itself.
- **Picker.** When the text is mostly one non-latin script, the font picker opens filtered to fonts that have it (a chip named for the script, e.g. "Bangla", toggles the filter).
- **Tests** use Noto Sans Bengali's latin and bengali subset files (OFL-1.1, licence in `tests/fixtures/fonts`): ি order, the ক্ষ conjunct, the ো split, reph advance, spacing per cluster, mixed lines, Latin output unchanged, and an e2e that types Bangla, picks the font through the filter and burns it.

## LaserPecker on hardware (LP3, first runs)

- **The LP3 advertises "LaserPecker-III<id>".** Bluetooth names map the roman numeral to the model (longest first, since the id is hex): "LP3-109BFB". Firmware ranges are known only for the LP2, so the panel takes the model from the name for the rest.
- **The LP3 sends every reply twice** over Bluetooth. A frame identical to the one just received within 250 ms is dropped before matching (`DUPLICATE_WINDOW_MS`), and the settings read accepts no frame with the status reply's length. Without these, a request sent right after a status poll could take the repeated status as its answer. For the settings read that meant writing status bytes back as device settings. A flat-bed job whose settings cannot be read leaves them alone; only accessory jobs need them.
- **The LP3 ran a job without firing:** status showed engraving (mode 1), progress to 99 % and a finished pass, but nothing burned. It is a 1064 nm fiber laser. The print start said laser type 0 (blue) with pulse frequency 0. The LP3 preset now carries one infrared laser (laser type 1), and the panel has a pulse-frequency field for infrared lasers (Auto = 0, or 26–60 kHz). Which of the two the LP3 needs is not confirmed yet.

## LaserPecker burn settings live on the layers

- **One set of settings.** The panel's own Power, Depth and Passes sat next to the layer's and confused. Layers now carry them for LaserPeckers too; the panel keeps only what belongs to the machine (resolution, infrared pulse frequency).
- **Depth is a speed unit.** Profiles can show speeds as `depth` (1–100), LaserPecker's own measure. LaserPecker's LightBurn guide gives the scale: depth 1–100 = 24000–240 mm/min, so speed = 24000 / depth and layers still store mm/min (`packages/libopenlaser/src/project/depth.ts`). Every LaserPecker preset uses it, the G-code LP4 and LP5 included, where it matches LightBurn's mapping.
- **Different settings in one job.** The device takes one laser, power, depth and pass count per file, so the encoder makes one file per distinct setting, in layer order, and the connection burns them back to back after one Start. Layers that share a setting share a file.
- **No scan settings on the bitmap path.** On LaserPecker's own protocol the job is one bitmap at the device resolution: fills are rasterised solid at that pitch, and fill interval and angle, overscan, direction, cross-hatch, image line density and min power are hidden (`scanSettings` capability) and ignored by the encoder.

## Font fallback

- **Letters the chosen font lacks come from a fallback, quietly.** As browsers and other apps do: for each script in the text that the chosen font cannot draw, the script's Google Noto family loads at the nearest weight (`FALLBACK_FAMILIES` in `src/lib/fonts/scripts.ts`: Noto Sans Bengali for Bangla, Noto Sans Devanagari, Noto Sans Arabic, …; Noto Sans for Greek, Cyrillic, Vietnamese and extended Latin). The chosen font's own glyphs always win; only uncovered letters fall back, so a Latin font with Bangla text keeps its Latin letters. No toast.
- **Only what nothing can draw is reported.** Characters no face could draw (offline before the fallback was cached, or scripts without a fallback such as CJK and emoji) are stored on the text (`missingGlyphs`). Start job then warns, non-blocking, which letters will not burn; text with no outlines at all stays a blocking warning, and the canvas label says no font could draw it.
- **Export and Start recompile when the design changes mid-compile** (outlines arriving from a font, say), up to three times, so they no longer fail with "Nothing to export yet" right after a font change.

## Connecting: one button, detected machine

- **One Connect button** (`ConnectButton`, in the top bar, start screen and Machine panel): the click uses the last method, its menu offers USB and Bluetooth. Virtual machines keep their own buttons.
- **Detection is part of the adapter contract.** A live adapter may offer `probe(transport, profile)`: open the picked port, ask in its own protocol, close it, and say the baud rate that answered (and the model when the reply names it). On USB the selected machine's adapter probes first, then the others in registry order. GRBL: a soft reset and `$I`, answered by "Grbl…", "FluidNC" or `[VER:`, tried at the profile's rate, 115200, then 460800 (LaserPecker LP4 and LP5). LaserPecker: a version query at 460800, answered by an AA BB frame (model from the firmware version). Probes send nothing that moves a machine. Bluetooth reaches LaserPeckers only, and the advertised name gives the model.
- **Then the profile follows.** The selected profile when it fits; else an existing profile of that kind (same model when known); else a new one from the model's preset, or the adapter's defaults; with the baud rate that answered (`chooseProfile`). A switch says "Found <profile>". The adapter's session then connects over the transport already picked (`connectTransport`), so GRBL's own model detection still runs after the handshake.
- **LP3 firmware.** One LP3 reported firmware 5515; 5500–5599 is taken as LP3 (1K, 2K, 4K) until more units are seen.

## Switching machines keeps the design upright

- **The project records the home corner it was laid out for** (`Project.designCorner`). When the active machine's corner differs (switching from a bottom-left GRBL laser to a top-left LaserPecker, or editing the profile's origin), the whole design is mirrored about its own centre in machine space (`packages/libopenlaser/src/project/orientation.ts`). The screen mirrors too, so the art reads the same way up with the same layout; it keeps its machine position, so art by the home corner stays by the home corner; and switching back restores the exact coordinates, whatever the bed sizes. The re-layout is not an undo step: undoing restores an older snapshot, which is then re-laid out for the current machine the same way.
- **Projects without a recorded corner** are taken as laid out for the machine they are open on and are never moved; the corner is recorded from then on. (Guessing from the profile a project was created with was wrong whenever art was added after a switch.)
- **Connect button:** the method's own icon (USB or Bluetooth) on the button, and a menu of icon, name and a check on the method in use. **Machine picker:** the whole machine card opens it.
- **Electric Roller on the LP4: not in the preset yet.** It fits the LP4 as well as the LP3, but LaserPecker's LightBurn files cover only the Rotary Extension, so its mode and scaling are unknown. It returns once it can be tried on a device. The Setup switch shortens LaserPecker's names ("Rotary", "Roller") and keeps the full name in the title.
- **Imported images are placed upright too.** Image imports used a plain offset, so on machines homed at the top (LaserPecker; Ruida's top-right) they showed upside down, unlike SVG, DXF, text and shapes, which were already flipped to match the screen. They now go through the same upright placement (`imagePlacement`); images cannot rotate but may mirror, and CAM, the canvas and the LaserPecker raster all handle mirrored images. Images placed before the fix keep their transform: re-import them.

## Material presets

- **One picker on each layer** (`MaterialPicker`, under the layer's settings) with Engrave and Cut kept apart; image layers see engraving only. A cut preset makes the layer a line layer. Picking one sets power, speed, passes, the fill interval or image DPI, air assist when the source states it, and the laser on two-laser machines. The layer shows the preset's name only while its numbers still match.
- **What a machine gets.** LaserPeckers get their own model's table (matched by the profile name), with depth turned into speed and filters for the laser (450 / 1064 nm) and resolution. Other machines are matched by their laser and optical power (`MachineProfile.laserWatts`, filled from the model name when it has one rating): the nearest class at or below it among diode 5/10/20/40 W and CO₂ 40/60/80/100 W. Without a wattage the picker asks for one and saves it to the profile.
- **Data and sources.** Every row keeps its source URL and maker (`brand`), since several makers publish values for the same material and class. LaserPecker: its published per-model tables. Diode: Creality, Ortur, xTool, AtomStack and Sculpfun charts. CO₂: Thunder Laser, Boss Laser, AEON and OMTech charts (midpoints where a range is given). Where no pass count is published, one pass. Fetched 2026-11; the tables are data files under `packages/libopenlaser/src/project/materials/`, one per model or wattage class.
- **PVC and vinyl are never offered**: burning them releases chlorine gas, which harms people and machines. LaserPecker's LP4 table lists PVC; those rows are dropped.
- **Presets are starting points.** The picker says so; values vary with the exact machine, focus and material batch.

## LP4 over Bluetooth

- **An LP4 speaks LaserPecker's own protocol over Bluetooth**, on the FFF0 bridge (write FFF2, replies on FFF1; it also sends other frames on FFF3, which are not read). It answered the version and status queries and ignored G-code (2026-11). Its advertised name is "LP4-…" and it reported firmware 656, taken as LP4 for 600–699 until more units are seen.
- **So Bluetooth gets its own profile, "LaserPecker LP4 Bluetooth"**: the LaserPecker protocol, 160 × 120 mm, both lasers (450 nm as laser type 0, 1064 nm as 1), 1K/2K/4K, and its material tables. USB keeps the G-code profile. Accessories are left out of the Bluetooth profile until the protocol's flags are tried on an LP4.
- **A weak link says so.** Chrome cannot read signal strength, so a connection that fails or drops while the services are listed is reported as a weak signal. "Not a LaserPecker" only when the link held and no bridge was found; it lists the services seen. Besides LaserPecker's three bridges, common BLE serial services are asked for, and any with a write and a notify characteristic is used.

## Keeping the design on the bed

- **A smaller machine brings the design along.** On a switch to a machine (or a profile edit) with a smaller work area, the objects that were on the old bed are scaled down if they have to be and moved as little as possible onto the new one, as one group so the layout holds (`packages/libopenlaser/src/project/fit.ts`). It is one undo step and a toast says so. Objects already off the old bed stay where they are. Fitting an accessory (rotary, slide) changes the work area without refitting.
- **Art past the work area is flagged on the canvas** ("1 object is outside the work area") with Show (select and zoom to it) and Move in (the same fit for just those objects). Framing and jobs cover the whole design, so a stray object made the frame larger than the art.
- **Smart guides while moving** (`src/app/canvas/guides.ts`). A dragged selection's left, centre and right (and top, middle, bottom) snap to those of every other visible object and of the bed, within 6 screen pixels, nearest first; a line in the signal colour spans what lines up. Alt drags freely; with Shift the locked axis does not snap. Scaling and rotating do not snap to objects; scaling snaps to the grid (below).
- **Snap to grid** (`src/app/canvas/grid.ts`). Off by default; the magnet beside the zoom controls, G, or Preferences turns it on. The spacing (10 mm by default, the grid the bed always showed; 0.1–200 mm) also sets the grid drawn on the bed, which runs from the machine's origin with a bolder line every fifth line, or every inch when the spacing is a whole fraction of an inch (1/16, 1/8, 1/4, 1/2 in). Both are preferences, kept across projects.
  - **A dragged selection puts its anchor on the grid**: the point the X and Y fields show, picked with the 9-point anchor (bottom left by default). It moves in whole grid steps and the fields read round numbers. Snapping whichever edge or centre is nearest was considered and dropped: a selection whose size is an odd number of steps would stop at half steps, so a 10 mm square moved in 5 mm jumps on a 10 mm grid.
  - **The grid wins over smart guides.** Nearby objects do not pull the selection off the grid (with several objects about, they would most of the time); a guide still shows what it lands in line with. Alt drags freely, with neither.
  - **A dragged handle puts its edge on the grid line nearest the pointer** on the same side of the opposite edge, so snapping alone never flips a selection or collapses it (dragging past the opposite edge still mirrors it); near the opposite edge it waits a step away. With the aspect locked, the axis that grows more lands on the grid.
  - **Drawn points land on grid points**: rectangle, ellipse and shape corners, a text's corner, pen nodes (a click on a node's grid point closes the path or presses that node again) and dragged path nodes. Curve handles stay free. A small cross marks where a click will land and the status bar shows its position.
  - **Scaling pivots on the selection's own edges.** It used to pivot on the dashed box a few pixels out, so the edge across from the dragged handle crept by a fraction of a millimetre; the dragged edge now moves exactly as far as the pointer.

## LaserPecker jobs on the LP4, first run (2026-11)

- **Uploads wait for the whole transfer.** The "stored" reply comes once the file is in, so its wait now includes the transfer itself (twice the paced time, plus a minute). It used to be a flat minute from the start, and a box outline, sent as a one-byte-per-pixel bitmap at about 1.8 KB/s over Bluetooth, timed out before it was in.
- **A second after an upload before print start.** Straight after an upload the LP4 burned with the previous job's laser; a rerun of the stored file used the right one. Whether the pause fixes this is still to be seen on a device.
- **Line layers engrave as a bitmap on LaserPecker's own protocol**, scanned row by row: they mark lines but cannot cut. The job says so for each line layer. The protocol has G-code and path file types, but only their headers are described, not their contents. On an LP4, USB with the G-code profile follows the lines.

### Planned: vector line jobs over Bluetooth (LP4, LP5)

Tracked in [theanam/openlaser.app#1](https://github.com/theanam/openlaser.app/issues/1).

What is known: an LP4 speaks LaserPecker's protocol over Bluetooth (FFF0 bridge), answers its version (firmware 656) and status queries, and ignores G-code sent as text. The protocol notes list file types beside bitmaps, G-code (tag `0x20`: width, height, file id, G-code line count, origin and DPI in the header) and path data (`0x30`), but say nothing about their contents. Bitmap uploads are slow over Bluetooth (one byte per pixel at about 1.8 KB/s), and right after an upload the LP4 once burned with the previous job's laser.

The plan, step by step on a device, each step framed first and at low power:

1. Send a 10 mm square as a `0x20` file holding plain G-code in mm, relative to the file's origin, and see whether the LP4 stores it, traces it, and in what scale and position.
2. Depending on the result, try power as `S` (0–255 and 0–1000) and the laser type from print start, then two lasers in one job.
3. If G-code files work, send line layers that way and keep bitmaps for fills and images; else try path data.
4. Try the bit-packed bitmap (`0x60`) on the LP4, an eighth of the upload.
5. Check whether the one-second pause after an upload settles the laser switch.

Until then, line layers on LaserPecker's protocol warn that they cannot cut, and LP4 and LP5 cut over USB on G-code.

## Setting up Bluetooth and USB in the browser

A method the browser can't use yet stays in the Connect menu, marked "Set up", and opens a picture guide. `connect/browser-check.ts` works out what is missing from the user agent, `userAgentData` brands, `navigator.brave` and whether `navigator.bluetooth` or `navigator.serial` exists:

- **A browser setting.** Chromium on Linux keeps Web Bluetooth behind "Experimental Web Platform features"; Brave has its own "Web Bluetooth API" flag. The guide gives the flags address for that browser (`chrome://`, `edge://`, `opera://`, `brave://`, `vivaldi://`) to copy, since pages cannot open those addresses, then shows the flag row and Relaunch.
- **Bluetooth off or blocked.** When the device picker fails with an adapter or permission error, or `getAvailability()` says false, the guide shows how to turn Bluetooth on for that OS, plus the macOS and Android permissions for the browser. An unknown availability counts as on, so a working setup is never stopped.
- **Another browser or device.** Firefox and Safari: install Chrome or Edge. iPhone and iPad: use a computer. Android over USB: use a computer, or Bluetooth for a LaserPecker. An older Chromium without Web Serial: update it.

Every step has a small illustration of what to look for, because many users of the app follow pictures more easily than text.

## libopenlaser

- **Everything reusable is a library**, `packages/libopenlaser`, in a pnpm workspace beside the app, published to npm as `libopenlaser`: geometry, project, CAM, machine, the importers, fonts, shapes and tracing. None of it imports the app or Svelte. Storage, UI primitives, the CAM worker glue and app identity stay in `src/lib`.
- **One entry point per module**: `libopenlaser/geometry`, `/project`, `/cam`, `/machine`, `/import`, `/fonts`, `/shapes` and `/trace`. The app imports only those (ESLint enforces it); deep paths stay private so files can move without breaking users. The library's own tests may import deep paths.
- **The app builds from the library's source** through a Vite alias and a tsconfig path, so a change shows up at once with no build step. `pnpm lib:build` produces the published ES modules and `.d.ts` files.
- **Name clashes are renamed, never hidden.** The project entry exports every module, so `presetName` became `machinePresetName` and `materialPresetName`.
- **`defaultLayer` and the layer palette moved into `project`** (`layer-defaults.ts`): they are part of the document model, and CAM tests need them.
- **File extensions the importers accept** (`GCODE_EXTENSIONS`, `IMAGE_EXTENSIONS`) live in `import`; `src/lib/config/app.ts` re-exports them.
- **The font catalogue stays an app file** (`public/fonts/google-fonts.json`). `loadCatalog` fetches it from the page base as before; `setCatalogUrl` points other hosts at their own copy, and without one they get the bundled faces.
- **The trace worker ships with the library**, emitted beside the modules and loaded relative to them.
- **Every library change is a release.** The commit bumps the version, and a push to `main` that touches `packages/libopenlaser` publishes it with npm trusted publishing (`.github/workflows/publish-lib.yml`), then tags it `libopenlaser-v<version>`. The run fails when the version was already released, so a change cannot ship unreleased. The first version went up by hand, since trusted publishing needs the package to exist; the workflow then only tags it.
- **The library README is its examples.** Each guide in `packages/libopenlaser/README.md` is a file in `packages/libopenlaser/examples/`, typechecked and run by `test/examples.test.ts`, which also fails if the README's copy differs from the file. The examples ship in the npm package.

## Node drawing and editing

- **Draw path (B)** places line nodes in bed millimetres. Clicking within 10 screen pixels of the first node closes a path with at least three nodes; Enter finishes an open path with at least two. Esc cancels the unfinished path. Finishing creates one undoable vector and switches to Nodes (N).
- **Nodes (N)** edits selected, visible, unlocked vectors. Anchors carry their adjacent Bézier controls; controls drag independently. Screen positions map through the machine origin and inverse object transform. Each drag is one undo step. Editing a library shape removes its parametric shape metadata so later parameter changes cannot overwrite node edits.
- **Unite** replaces two or more selected closed vectors with their geometric union on the first selected object's layer in one undo step. Each object's even-odd holes resolve before the non-zero union. Curves flatten at the geometry library's default tolerance. Open paths, text, images, hidden and locked objects are excluded by disabling the control.

- **Double-click a vector** selects it and opens Nodes; double-clicking text keeps in-place text editing. Locked vectors do not enter node editing.
- **Portable setup:** Linux ZIPs include a Python installer that checks ELF architecture, installs for the current user, and adds menu/desktop shortcuts. Debian installers add a system menu entry for x64, ARM64 and ARM32. `scripts/build-portable.py` embeds the latest production build and regenerates packages and checksums.

- **Boolean operations (v0.2.7)** add Subtract, Intersect and Exclude (XOR) alongside Union. The first-selected object supplies the base layer/properties; Subtract removes all later selections from it. Each edit is one undo step, and an empty result removes operands with an explanatory notification. The canvas context menu reuses editor actions and central shortcuts (Ctrl+Shift+U/D/I/X). See [current features and follow-ups](features.md).

## Portable update downloads

- The source repository stays private. `gnomecatstudios/LaserForgeDownloads` hosts public binary releases, documentation, logo and licenses. No source ZIP is published. The browser checks GitHub’s latest stable release API without credentials or project/machine data.
- Native packages embed their exact platform in `portable-platform.json`. The app checks once at startup on a loopback origin; web/source builds offer a manual platform choice. Checks time out after ten seconds and background failures stay quiet. Stable three-part versions are compared numerically; only exact ZIP URLs in the downloads repository are accepted.
- The popup waits until no machine is connected and onboarding is closed. Manual checks while connected ask the user to disconnect. It never reloads, installs, or touches machine state; downloads open separately. Existing PWA reload handling remains separate.
- A new app version in `package.json` must be built and released under the same `vX.Y.Z` tag. The publishing script validates embedded platform/version metadata, excludes source archives and source maps, stages assets in a draft release, and publishes only after every upload succeeds. Older packages need one manual upgrade to gain the popup.

- The public downloads repository is `gnomecatstudios/LaserForgeDownloads`. Version 0.2.1 corrects the feed and package URLs; earlier packages require a manual upgrade because their update checks used the uncreated repository name.
- **Update checks avoid GitHub's REST API.** Anonymous `api.github.com` requests are limited to 60 an hour per IP address. Shared networks ran out, so checks and downloads failed with 403. The native launcher and `update.py` now read the newest stable tag from the `github.com/<repo>/releases/latest` redirect, which also skips drafts and prereleases. They fetch `SHA256SUMS.txt` and the package from that tag's download URLs. The SHA-256 check is unchanged. The app asks the launcher (`POST /api/portable-update?action=check`) instead of calling the API itself. Only builds without the native launcher still use the API. Packages up to v3.0.2 still use the API and need one manual upgrade if it stays rate-limited.

## Layout tools and editable text baselines

Object alignment uses bed-space bounds and supports selection bounds, the last selected object, or the bed. Screen-facing left/top commands account for the machine's origin corner. Distribution keeps the two outer objects fixed and supports equal centre spacing or equal edge gaps. Locked objects remain fixed.

Rectangular and circular arrays treat a multi-object selection as one repeat unit. Counts include the original. Rectangular spacing is the gap between selection bounds; a full circular sweep excludes a duplicate endpoint, while a partial sweep includes both ends. Copies preserve layers and assets and receive fresh IDs only when applied. Previews are canvas-only and never enter the project, CAM, autosave, or undo history. An array is limited to 1,000 resulting objects. Circular rotation is disabled for selections containing images because the existing image workflow does not support arbitrary rotation.

Converting text to paths replaces its object kind in place and preserves the ID, layer, transform, contours, and Bézier segments. It requires complete, current outlines and is one undo step. No font data remains on the vector.

Text on a path stores an optional `pathLayout` baseline snapshot in text-local coordinates, plus arc-length offset, normal offset, and direction. Fonts, wording, alignment, and spacing remain editable. The original guide remains separate; changes to it do not change the snapshot. The guide's layer output must be disabled if it should not burn. Glyphs are shaped normally, then individually positioned and rotated by arc length, preserving their outlines and holes. Closed baselines wrap; open ones extend along the end tangent. This is an additive optional field with no migration required for existing schema-1 documents; cached outlines preserve the appearance on load. Double-click/Enter editing of path text uses the inspector rather than the straight-text overlay.

## Supported platforms

Per owner preference, native packages target Windows x64, Linux x64, and Raspberry Pi OS ARM64/ARM32. macOS package targets, application bundles, icon generation, download entries, and platform-specific setup instructions are removed. OS detection remains only to identify macOS as unsupported and avoid presenting Linux driver advice. Historical Mac assets are ignored by the update parser. Existing published releases are not changed by this source update.

## Arc lettering, rotated engraving and live guide curves

The following supersedes the earlier rotation and copied-baseline limits. Image angle fields,
canvas handles and circular arrays now permit rotation. Raster CAM processes a physical-size
local grid and transforms complete runs, preserving power, mirrors and laser-off overscan.
LaserPecker output inverse-maps device pixel centers into the processed image, leaving the
area outside its rotated rectangle blank.

Editable text stores an optional signed `arcAngle` in degrees. Glyphs retain their outlines and
rotate rigidly around a circular baseline; zero gives the original straight layout. An explicit
path layout takes precedence over the arc setting. New attachments store an optional `guideId`.
Editor commits synchronize the baseline in text coordinates after guide edits or transforms,
and clear outdated outlines until fonts regenerate them; CAM blocks text with no ready outlines.
Undo restores the guide, baseline and cached text together. Deleting a guide keeps the last snapshot;
detaching returns to straight text. Legacy layouts without `guideId` remain independent snapshots.

Bézier simplification merges adjacent compatible cubics by reversing de Casteljau subdivision.
The maximum transformed control-point discrepancy bounds deviation over both pieces. Accumulated
error is carried through merges, so it stays within the requested tolerance in bed millimetres.
Cusps and line/curve transitions remain unchanged; the existing preview and undo workflow applies.

## Advanced design tools: evaluated outlines and logical group frames

The Canvas2D browser renderer, PWA, worker CAM, controller encoders, and portable
browser launcher remain the application architecture. No native renderer is added.

Text Boolean operations consume the same shaped, cached glyph paths used by the
workspace and CAM. Pending or incomplete font outlines cannot be converted or
clipped. Boolean replacement is atomic and retains the first-selected operand's
laser layer. Results explicitly become vectors, without retaining text properties.

Ordered curve and warp modifiers evaluate after existing typography and baseline
layout. Nonlinear deformations subdivide both straight and curved outlines;
transformed control points alone would not describe a nonlinear warp. Source text
and parameters remain separate from cached evaluated paths. Typography changes
mark the cache stale immediately. The last valid display geometry retains stable
selection bounds while fonts load, but stale caches are blocked from Boolean
operations, conversion, arrangement, print SVG and CAM. Multi-object modifier additions are one history
transaction; numeric previews coalesce. Existing path-layout references still
synchronize through the existing linked-text mechanism.

Groups are logical ID containers over existing objects, with optional bed-space
frames in memory. A rigid edit composes the same affine change onto every leaf and
its group frames. The renderer and CAM continue using evaluated bed-space leaf
transforms, preserving individual layer settings. Schema 2 archives store group
frames relative to their parents and leaf transforms relative to their owning
groups; load composes them back into the existing runtime cache. Schema 1 files
migrate without changing geometry. Group validation rejects cycles, duplicate
ownership, duplicate IDs, missing children and nonfinite group matrices.

Arrangement uses the existing bounds, affine transforms, alignment, distribution,
polygon union, offset and intersection helpers. Complete groups are rigid units by
default. Workers return proposals rather than editing the document. Apply checks
that both the project and settings still match the preview and records one history
step. Cancellation terminates the worker. Spatial hashing provides broad-phase
filtering; final placement checks use inflated contours and polygon intersection.
Open geometry and images use explicit conservative rectangular footprints.

The contour placer compares bounded deterministic trials; it is a heuristic, not
an optimal nesting solver. The current limit is 1,000 selected objects and 100,000
candidate evaluations per trial. Spacing inflation includes layer kerf allowances
and a small flattening/rounding guard. Unplaced originals remain identifiable;
placements colliding with them are withheld before partial application. Optional
cutout nesting requires one line layer and optimized inner-before-outer ordering.

## Color separation in Bitmap mode

Bitmap mode's Separate panel keys colors out of an image: erase them to transparency, keep only
them, or move them to a new layer. Repeating it splits a photo into foreground, midground and
background layers.

- **Engraving settings live in Design, not Bitmap mode.** Dithering, line density and tone are
  layer settings, edited in the Layers panel, and the bed shows the dithered result as they change.
  Bitmap mode has no Engrave tab: it is only for separating, and shows the processed engraving
  beside the original as a read-only preview. While it is open the Layers panel leaves out
  dithering, line density and tone (keeping speed, power and scan settings) and links to Design. The per-image parts of the old Engrave tab, the
  low-resolution warning and "Give this image its own settings", are in Design's Image section.

- **New pixels, not a stored mask.** A separation writes new PNG assets (cropped to what each
  part keeps) and updates or adds image objects. The project format, CAM, canvas and archives
  need no changes, because they already treat alpha 0 as no burn. Undo restores the old asset.
  The trade-off is that tolerance can't be retuned after applying; you undo and pick again.
- **Parts stack back into the original.** Each pixel's alpha is split between the selection and
  the rest in proportion to how strongly it matches, so soft edges add up exactly. Every part is
  placed through the image's own transform, so rotated and mirrored images separate correctly.
- **Matching in weighted OKLab.** Lightness counts half as much as hue and chroma, as in chroma
  keyers, so a shadow across a backdrop still matches it. A drag picks a spectrum: every color
  near the path through the sampled colors in OKLab, so a gradient sky keys as one range.
- **Preview small, apply full.** Picking and the highlight run on a copy of at most 1 MP on the
  main thread. Applying runs at full resolution on the preview worker, which also encodes the PNGs.
- **Select background** clusters the colors around the image edge and limits the match to areas
  connected to the edge, so the same color inside the subject stays.
- **Add and subtract picks.** The selection is `union(add) − union(subtract)`. Each union is the
  strongest match per pixel, flood-filled from its own picks' points when connected. Partial
  subtract matches scale the add weight down. Invert comes last, and only subtract picks select
  nothing. Each mode has its own tolerance and softness. Per-pick masks are cached on the preview,
  so adding, removing or switching one pick doesn't re-measure the others. Pick changes have their
  own undo history, used before the project's while Bitmap mode is open. Applying a separation
  clears it.
- **View colors belong to the viewer.** The checkerboard boxes behind transparent pixels and the
  selection highlight take their colors from the preferences (`bitmapView`), set with the Colors
  button under the original. They only change how the original is drawn, never the project or the
  engraving, so they are not saved in the file. The Highlight/Selection/Rest switch sits beside
  them, under the image it changes, rather than among the separation settings.

## Reference images and tracing by hand

A reference image is a photo or sketch kept on the bed only as a guide to redraw by hand with
the pen. `ImageObject.reference` (`{ opacity }`) marks it; `project/reference.ts` holds the
operations.

- **The object field decides, wherever the image sits.** `layerJobObjects` drops references, so
  G-code, Ruida `.rd`, LaserPecker jobs and job bounds all leave them out from one place. Framing a
  selection, the print template, the job ghost, the job summary's layer count and the off-bed
  warning skip them too. A reference on a line layer is not flagged as misplaced.
- **Tagging also moves it to a Reference layer with output off.** The panel then groups the
  references and shows they don't burn. It also keeps older app versions, which ignore the
  field, from engraving them, so the optional field needs no schema bump. New art never lands on
  that layer (`Editor.layerFor` skips it). Untagging moves the image to the first image layer
  with output on (or a new one) and removes the Reference layer once it is empty.
- **Drawn as the photo, under everything.** The canvas shows the source image smoothed at the
  reference's opacity, with no dither preview, and draws references before all other objects
  whatever their z-order, so traced lines stay on top. Hit testing follows the same order.
- **The pen places corner and curve nodes.** A click is a corner; a drag pulls out a smooth
  node's outgoing handle, with the incoming one mirrored. A straight close stays implicit, as
  before; a curved close gets an explicit segment ending exactly on the start, which the node
  editor already treats as closed. Backspace takes back the last node and Esc drops the path
  (Stop the job still wins Esc). In tracing mode the pen stays out after each shape, with nothing
  selected, until Esc or another tool. A double-click ends an open path and never opens what is
  under it (the reference, which would end the tracing); pressing the last node again adds no
  duplicate and keeps its handle. Only Select and Nodes open things on a double-click.
- **The reference is the background in Select.** A box selection never picks it up, and a drag
  that starts on it (unselected) draws a box over the traced lines; it would otherwise slide out
  from under them. A plain click selects it, and once selected it drags as usual. Bitmap mode
  shows a note in place of an engraving preview, since a reference never engraves.

## Material test grids

Menu → Material test grid (also on the canvas right-click menu) builds a block of squares that step through two settings, one across
and one down, with the values engraved along the top and left. `src/app/lib/material-test.ts`
builds it; `src/app/state/material-test.svelte.ts` holds the dialog's settings and adds it.

- **A layer per square.** Burn settings live on layers and objects have none of their own, so
  each square gets its own layer, named for its settings (`40% · 3000 mm/min`), and the labels
  share one fill layer. The squares then preview, frame, estimate, export and run like any other
  art, and a winning square's layer already holds the settings to copy. Each axis is capped at
  ten steps, so a test is at most a hundred layers. Layer colors run from amber to dark brown by
  how hard each square burns (power × passes ÷ speed, ÷ line interval for fills).
- **Any two of power, speed, passes and line interval.** Line interval is offered only for fill
  tests on machines with scan settings (not LaserPecker). Steps are spaced in the units the user
  sees (mm/s, in/min, LaserPecker depth) and rounded there, so labels read 100, 200, 300 rather
  than 99.99; values that round together appear once. Defaults follow the laser type and speed
  unit: CO₂ tests start gentler and faster than diode tests, cut tests slower than engraves.
- **Labels are ordinary text in the default font.** Their outlines are made before the grid is
  built, so column values centre on their squares, row values right-align beside theirs and the
  side title turns to read upward. Without the font (offline before it was ever fetched) they
  are laid out from an estimate and outlined once it loads, like any text; until then they block
  the job, so a warning offers to remove the label layer and run the squares alone.
- **One group, one undo step, upright on any home corner.** The grid is laid out Y-up and placed
  in the middle of the work area with `placeCentered`, which mirrors it on top- or right-homed
  beds so it reads the right way on screen and on the material. The dialog keeps its settings for
  the session and starts afresh when the machine's speed unit, laser type or the unit system
  changes.

## Depth maps in Depth mode

Depth mode, a tab between Bitmap and Preview, makes depth maps for relief ("3D") engraving. A
map is a grayscale image: white is the untouched surface and black the deepest burn. The engine
is `cam/raster/depth.ts`; it runs on the preview worker.

- **A map is an ordinary image on a Grayscale layer.** Add to design writes a PNG asset and an
  image object with the original's box and transform, on a new layer (a copy of the original's,
  named "Depth map") set to Grayscale with neutral tone. CAM, the canvas, archives and every
  machine's export need no changes, because grayscale engraving already maps darker pixels to
  more power. The original is hidden underneath by default so another map can be made from it;
  hidden objects never burn. One commit, so one undo removes the map and its layer.
- **No learned depth estimation.** Monocular depth models would need tens of megabytes of weights
  and a runtime in an app that works offline on a Raspberry Pi. Two transparent methods instead:
  _Photo tones_ (a tone is a height, with Detail blending a heavily blurred copy for the broad
  form) and _Shape_ (height rises with the distance in from the subject's edge along a round,
  chamfer or cove profile). Presets cover the common results.
- **Millimetres, not pixels.** Slope width and smoothing are measured on the placed image, so the
  capped preview (1.2 MP) and the full-size map (up to 6 MP, at most 20 px/mm) look the same.
  The worker keeps the preview's gray working copy while only settings change.
- **Transparent is white paper**, as everywhere in CAM. A photo's map keeps the source's alpha in
  the PNG everywhere, so a cut-out or clipped photo burns only inside its shape and outlines by it:
  the broad-form blur and smoothing used to spread light grays past the edge, made opaque, which
  burned a faint halo and turned the map's outline into a rounded box. A shape's map keeps the alpha
  only where the surface is untouched; a background sunk to the floor burns, so it is opaque.
- **Sub-pixel edges.** Shape distances follow Gustavson's anti-aliased distance transform: edge
  pixels' coverage and gradient place the edge within a pixel, seeding exact Felzenszwalb
  transforms (one through the pixels inside the edge, one outside) that track the nearest seed.
  Whole-pixel distances left ridges running in from slanted edges that the relief's shading showed
  as streaks. Hard-edged art, with no partial pixels to read, keeps the half-pixel rule.
- **The relief preview is shaded from unrounded heights**, so 8-bit steps don't show as contour
  bands; deeper areas also darken, like char.
- **Engraving settings stay in Design**, as in Bitmap mode: while Depth mode is open the Layers
  panel shows speed, power and scan settings and links to Design for the rest.

## Job origin: Absolute and User only, automatic homing

- **The Current job origin is gone from the app.** It started the job wherever the head sat, which
  User covers (jog there, Set origin here) without a job silently moving when the head is bumped.
  Projects saved with it open as Absolute. libopenlaser still compiles `current-position`.
- **"Home before framing" is gone.** With only Absolute and User left, both measured from machine
  home, nobody would turn it off. Frame now homes only when the machine has not homed since it
  connected or reset (Absolute or G-code jobs, firmware `$22=1`); once homed, frames start at once.
  The stored preference is dropped on load.
- **The User origin block says each thing once.** Set origin here no longer toasts the
  coordinates the row beside the select already shows, and no longer switches the origin to User
  (it only appears under User). Go to origin goes to the user origin only, and is disabled until
  one is set rather than falling back to machine 0,0. The block is hidden while a job runs, so its
  buttons need no running check of their own.

## Jobs and frames stay on the bed

- **Start job refuses a job that leaves the bed,** with no "Start anyway". The head would run into
  the machine's frame, so there is nothing to gain by going ahead. Other blocking warnings still
  ask first. The message gives the job's reach and says to move the design onto the bed.
- **Frame checks the bed too.** It used to trace the job's box as it was, so a design hanging off
  the edge (or put there by a User origin) drove the head past it. A frame of the whole job checks
  the job's box, a frame of the selection checks the selection's, against the fitted accessory's
  work area or the bed. A refused frame does not home first.
- **G-code files are checked as well.** Every move counts, travel included, since the file runs as
  written. The Preview bar shows the warning and Start refuses the file.
- **The OMTech K40+ stays 300 × 200 mm,** OMTech's published 8 × 12 in engraving area (checked
  again 2026-12). A job that ran off its bed came from the old Current origin or an unchecked
  frame, not from the profile size.
- **A K40+ profile never grows past 300 × 200 mm.** Its case stops the head there, so the preset is
  marked `fixedBed`. A saved K40+ profile showed 500 × 300 mm (19.69 × 11.81 in), the kind of size
  a controller's stock $130/$131 put in a profile through "Use machine size" or the machine picker.
  Profiles named after a fixed-bed preset are cut back to it, axis by axis, when they load and
  whenever they are saved; a smaller usable area stays. On connect, a controller claiming more
  travel than the bed gets a warning with "Fix controller", which writes the bed to $130/$131 so
  homing and soft limits agree, instead of the offer to adopt its size. The bed fields stop at the
  case and say so. A renamed profile is free of the rule, for a modified machine. The profile
  list shows sizes with their unit, in mm or in as set in Preferences, rather than bare mm.

## Homing before and after every job

- **Start job homes first, every time,** when the firmware homes (`$22=1`). Jobs are placed in
  machine coordinates (Absolute and User origins), so homing first puts the burn where it shows
  on the bed even if the head was bumped, pushed by hand or lost steps. This replaces the
  "Machine not homed. Start anyway?" question, which now only appears when the app cannot home.
- **Homing waits for the safety check.** The head only moves once the user has confirmed; Cancel
  or Frame first in the pre-flight do not home.
- **It homes again when the job finishes,** ready for the next one. Not after Stop, a failure or an
  alarm: the head stays where it stopped, so the user can see what happened, and nothing moves on
  its own after Stop.
- **Stop during that homing** ends it quietly and the job does not start.
- **Never with a rotary fitted.** A rotary takes the Y axis's place without a limit switch, and its
  object sits under the head where it was set up. Frame skips its first homing then too. Machines
  without homing (`$22=0`) are unchanged.
- **No setting for it.** Homing takes seconds on a desktop laser, and an option to turn it off
  would bring back the not-homed question.
- **Stopping a frame homes the machine,** ready for the job: Stop during any frame, or "Stop
  after this pass" on a repeating one. Unlike a job, nothing burned, so there is nothing to look
  at where the head stopped, and Stop's reset out of the hold usually leaves GRBL in ALARM:3 with
  its position lost, which homing clears. A single frame that ends on its own stays at the frame,
  and a failed frame stays put. The same rules apply: `$22=1`, no rotary, Stop ends the homing.
- **Homing starts from Alarm at once.** GRBL takes `$H` in Alarm, so the app waits only for
  moves to finish, not for Idle, which an alarmed machine never reaches.

## Boolean operations on images, without tracing

- **An image takes part by its frame**, its rectangle on the bed. Its pixels are never traced:
  an outline from the pixels would be tracing, which the Trace tool already offers.
- **The first-selected object still decides the result.** A shape or text first gives a vector,
  with images counting as their frames (cut a photo-sized window out of a plate, say).
- **An image first stays an image.** Its frame is combined with the other operands, and pixels
  outside the result turn transparent, which CAM never burns (even inverted). The image is
  then cropped to what is left, in place, as Ink only mode does; edge pixels keep the share of
  their area inside, so curves stay smooth. Only Subtract and Intersect can do this: Union and
  Exclude would need pixels outside the frame, so they are off with a reason in their tooltip.
- **The pixels are worked out on the preview worker** (`maskRaster`), so a large photo does not
  stall the editor. If an operand changes meanwhile, nothing is committed and a notice asks to
  try again. When the shapes leave the image whole, it keeps its file and no worker runs.
- **Nothing else changes.** The result is an ordinary image (a PNG, for its transparency), so the
  canvas, CAM, every machine's export, archives and Bitmap and Depth modes need no new code.
  Other operands are used up, as in every Boolean operation; one undo brings everything back.

## Job sounds at full volume

- **Every note plays at full scale and holds it.** The cues used to peak at gain 0.18 (0.063 for
  the failure buzz) and start fading the moment they peaked, so they were 22 to 30 dB quieter
  than the computer could play them and hard to hear over a fan. Now each note fades in over
  10 ms, holds full level and fades out over its last 40 ms, so it never clicks.
- **The computer's volume is the only volume control.** Web Audio plays through the system mixer,
  so turning the computer up or down changes the cues. There is no slider in the app, and
  Preferences says so under the sound buttons.
- **Notes in a cue never overlap**, so full-scale notes never add up past full scale and clip.
  Each note now ends where the next begins; the onsets, and so the rhythms, are unchanged.

## Shadow Box layers

The Shadow Box view splits one photo into stacked sheets for a layered shadow box: depth zones
from a depth model, focal points picked by hand, one cut layer per sheet. The library half is
`libopenlaser/shadowbox`; the view, session and workers are under `src/app/shadowbox`.

- **It lives in the Depth tab.** A switch at the top of the tab picks Relief map or Shadow box,
  and the tab reopens on the side used last. Both start from a photo's depth, so they sit
  together; a tab of its own crowded the view switcher.
- **A learned depth model, for this view only.** Splitting a scene into planes needs real depth,
  which photo tones cannot give (a dark coat is not far away). The owner asked for Depth
  Anything, so the Shadow Box runs Depth Anything V2 Small (8-bit, 27 MB) with
  `onnxruntime-web` in a worker, one thread, on the CPU. Depth mode keeps its transparent
  methods: "No learned depth estimation" still holds there.
- **Downloaded once, never bundled.** The model is fetched on first use from a pinned Hugging Face
  revision, checked against its SHA-256 and kept in Cache Storage (`laserforge-models-v1`), so it
  works offline after that and portable packages stay small. "Load model file…" takes a copy
  from disk; an unknown file is accepted as a custom model and forgotten if it fails to run.
  Without a model the zones can be painted by hand, and depth can be added later.
- **The ONNX Runtime wasm is cached on use, not precached.** It is 15 MB; precaching it would
  make every install and update download it whether or not the Shadow Box is used.
- **Work on a small copy, cut at full size.** Depth is estimated once per photo on a copy of at
  most 1 MP (0.5 MP and a 364 px model input when `navigator.deviceMemory` is 2 GB or less, for
  a Raspberry Pi), and cached in IndexedDB by content hash, model and size. Every tool and
  preview works on that copy. Making layers rebuilds each sheet's material at full resolution
  (up to 2400 px a side), snapping its edges to the photo, before tracing.
- **Each pixel has exactly one owner.** A focal point's pixels leave their zone, so nothing is
  cut twice. Brush and lasso edits are kept as maps (zone and focal point per pixel) next to
  the depth; with none, a pixel's zone comes from depth and the cutoffs. Deleting a zone leaves
  its area out; deleting a focal point gives its area back to the zones.
- **Extra layers need approval.** Gaps in a zone's depth histogram are offered as suggested
  splits. Nothing is added until Add layer is pressed, and No thanks is remembered.
- **The wand is color and depth, no segmentation model.** It compares Oklab color and depth,
  weighted by Depth, from the clicked pixel, contiguous by default, and fills holes in the
  result. Shift adds and Alt subtracts, as do the lasso and brush.
- **Exact sheets by default.** Each sheet holds only its own part. "Fill behind" makes each sheet
  continue as plain material under the sheets in front, so no gaps show when they are spaced.
- **Sheets are ordinary line layers.** One layer per sheet, named "3 · Deer", holding its frame,
  alignment holes and traced outline, plus the sheet's picture as a reference image (never
  burned). One shared low-power "Sheet numbers" layer runs first and engraves each number in
  the bottom of the frame, spread out so stacked numbers do not overlap. Back panel and
  spacers are layers too. The photo's image is replaced, in one undo step.
- **The split is kept with the project** (`Project.shadowBox`): the photo, depth and edit maps as
  PNG assets, the zones, focal points, stack, cut and box settings, and which layer each sheet
  made. Reopening restores the split without running the model again. Making layers again keeps
  each layer's power, speed and passes and where the box was moved to.
- **Export goes through the normal job path.** One job per sheet, numbered back to front in a
  ZIP, or every sheet (spacers counted) laid out on as few beds as they fit, turned 90° when
  that fits more. Each job uses its own layer's settings and the selected machine's format.
- **Undo inside the view.** While the Shadow Box view is open, undo and redo step through the
  split (40 steps; slider drags and a run of key presses on a cutoff are one step each) before
  the project's history.

## Editable Boolean parts

- **The result keeps its operands** (`VectorObject.boolean`: operation and parts, transforms
  relative to the result). `paths` is still the burned geometry and is recalculated from the parts
  on every part edit, so CAM, export, hit-testing and rendering never see the parts. Optional
  field, no migration.
- **Shapes and text only.** An image operand clips pixels into a new asset, which can't be undone
  part by part, so those results stay plain. Text parts keep their outlines, not their font.
- **Parts mode is editor state, not a group.** Double-click opens it; the canvas box, handles,
  drags, nudge, mirror and delete act on the picked parts. Esc, Done, another tool or view, or
  selecting something else closes it. A result left empty is removed when it closes (undoable).
- **Editing the outline another way drops the parts** (`dropStaleParts` in `Editor.commit`):
  when `paths` changes without `boolean` changing (nodes, contour), the parts no longer match.

## Relief depth limit

- **`DepthSettings.maxDepth`** (1–100 %, default 100) raises the depth map's floor so black
  becomes that share of full depth; the surface stays white. Styles keep the limit: it is about
  the material, not the look.
- **The material sets the limit in mm** (`Preferences.depthMaterial`: thickness, max depth and
  how deep full power burns, 0 when not set). With the max depth and full power depth both
  known, the map's limit is max depth ÷ full power depth (capped at 100 %), and editing the
  percent writes the max depth back, so the two never disagree; otherwise the percent is set by
  hand. Without the full power depth a max depth can't be held, since only the laser, the
  layer's speed and passes and the material decide how deep black burns: the panel says so.
- **Remembered in Preferences, not the project.** It describes the stock and the machine, like
  units, so the next relief on the same board holds to the same depth. Depth mode warns when the
  deepest point comes within 10 % of the back, and Max depth can't be set deeper than the
  material.

## Default layer power

- **New layers start at 75 % power or less.** A laser run below full power lasts longer, so a
  new Cut layer starts at 75 % instead of 100 %. Fill (40 %) and Image (55 %) were already
  under it. This sets only where a new layer starts: power can still be raised to 100 % by hand,
  and material presets keep their own values. Layers in saved projects keep their power.

## Scale multipliers

- **The selection bar scales by a multiplier.** A × field after the angle scales the selection
  about the anchor: 2 doubles it, 0.5 halves it. The chain button that links W and H also links
  the multipliers: unlinked, the field splits into W× and H× for each axis. It sits last so the
  bar's other fields keep their places when it splits; narrow windows scroll to it.
- **Counted from the size when selected.** The field shows how far it has scaled this selection,
  so typing 1.5 after 2 gives 1.5 times the first size, not 3, and 1 puts it back. A new
  selection, or a size change made another way (handles, W and H, undo), shows 1 again; a move
  does not. The single field also shows 1 after the axes were scaled apart, and then scales the
  current size. Locked objects do not scale, so their factors stay.

## Skipped segments

- **The laser skips a line; the design keeps it.** In the Nodes tool, D (or right-click › Skip
  Segment) marks the line between the picked nodes `skip`, in one undo step: a gap in a ring where
  a letter passes over it. The line stays on the canvas, faint and dashed, with its nodes, and
  D again (Burn Segment) takes the mark off. An earlier build deleted the line instead; the owner
  wants it kept and only left out of the job.
- **Which stretch is marked.** Two nodes on one path: the stretch between them. Neighbours mark
  the segment between them; otherwise, round a closed path, the shorter way, measured on the bed,
  so a gap can straddle a node of the shape's own (a circle's quarter nodes) without picking it.
  Three or more nodes on one path: every segment between two picked neighbours. Each path is
  worked on its own, so pairs picked on several shapes are marked in the same step.
- **The mark lives on the segment.** `Segment.skip` travels with the line through saving, node
  moves, Join and Mirror. A node added on a skipped segment leaves both halves skipped; deleting
  a node between two segments keeps the mark only if both had it. Simplify works on skipped and
  burned stretches apart, so no line changes from one to the other. A closed path's implicit
  closing line is written out as a segment to carry the mark. Boolean results are new outlines
  and start with every line burning. Parametric shapes become plain paths, as with every node edit.
- **Only line layers skip.** Cut and score layers burn each marked path as the open stretches
  between its skipped segments (G-code, Ruida, LaserPecker, preview and estimates all come from
  that toolpath), so those stretches take no kerf offset. A fill fills the area inside the whole
  shape, which a skipped edge does not change. Prints show every line.
- **Invert Skip swaps each line's mark.** Shift+D (or right-click › Invert Skip) skips every
  burned line and burns every skipped one, in one undo step, so Shift+D again turns it back. Each
  line flips on its own, unlike D, which marks the whole stretch one way: that is what lets a
  shape with a gap burn only the gap. In the Nodes tool with nodes picked it inverts the lines
  between them, found as D finds them, and the nodes stay picked. Otherwise (no nodes picked, or
  any other tool) it inverts every line of each selected, unlocked vector, the implicit closing
  line written out, so a plain shape becomes all skipped: a guide kept in the design, dashed, that
  leaves the job. Locked shapes are left alone, and text must be converted to a path first, since
  its outlines are rebuilt from the font. On a fill layer a toast says the shape still fills.
