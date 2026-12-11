<p align="center">
  <img src="public/mark.png" width="88" height="88" alt="Laser Forge logo" />
</p>

<h1 align="center">Laser Forge</h1>

<p align="center">
  <strong>Your laser, one tab away.</strong><br />
  Free, open source laser engraver and cutter control that runs entirely in your browser.
</p>

<p align="center">
  <a href="https://github.com/gnomecatstudios/laserforge-native">Source code</a> ·
  <a href="https://github.com/gnomecatstudios/laserforge-native/releases">Native app downloads</a> ·
  <a href="https://github.com/gnomecatstudios/laserforge-native/issues">Report an issue</a> ·
  <a href="./portable/README.md">Run locally</a>
</p>

## Rendering and desktop launchers

Laser Forge uses the browser Canvas renderer for design editing and job previews on
all supported platforms. The portable desktop launcher embeds the same production
web app, serves it locally, and shows it in its own app window: no browser tabs,
address bar or console window. The window uses the Chrome, Edge or Chromium engine
already on the computer (Edge ships with Windows; Raspberry Pi OS includes Chromium),
so USB and Bluetooth machine control work without extra setup. Close the window to quit.
Desktop shortcuts, offline operation, and the Python-free portable updater remain supported.

## Development downloads and getting started

This is the native app-window edition of Laser Forge. Its [releases and downloads](https://github.com/gnomecatstudios/laserforge-native/releases) are hosted in `gnomecatstudios/laserforge-native`. No GitHub login is required to download the app.

1. Choose a download below, or follow [development setup](#development) to run from source.
2. Extract the portable ZIP and run its launcher. Laser Forge opens in its own window.
3. Create a project, import your artwork, and choose **Connect laser**. Use the virtual machine to practise before connecting hardware.

| Platform | Download |
| --- | --- |
| Windows x64 | [Portable ZIP](https://github.com/gnomecatstudios/laserforge-native/releases/download/v3.0.47/LaserForge-Portable-windows-x64-v3.0.47.zip) |
| Linux x64 | [Portable ZIP](https://github.com/gnomecatstudios/laserforge-native/releases/download/v3.0.47/LaserForge-Portable-linux-x64-v3.0.47.zip) |
| Raspberry Pi OS 64-bit (ARM64) | [Portable ZIP](https://github.com/gnomecatstudios/laserforge-native/releases/download/v3.0.47/LaserForge-Portable-RPi-ARM64-v3.0.47.zip) |
| Raspberry Pi OS 32-bit (ARMv6+) | [Portable ZIP](https://github.com/gnomecatstudios/laserforge-native/releases/download/v3.0.47/LaserForge-Portable-RPi-ARM32-v3.0.47.zip) |

See the [portable setup guide](./portable/README.md) for launch instructions, shortcuts, architecture selection, and troubleshooting. Verify downloads with the [SHA-256 checksums](https://github.com/gnomecatstudios/laserforge-native/releases/download/v3.0.47/SHA256SUMS.txt).

The launcher serves the app locally at `http://127.0.0.1:5190/` and stops when you close the app window. Chrome, Edge or Chromium must be installed; the app window uses its engine with a separate Laser Forge profile, so autosaves from earlier browser-tab versions do not carry over (open your saved `.olaser` files instead). Run `LaserForge-Portable --browser-tab` to use a normal browser tab, `--browser <path>` to pick the browser, or `--no-browser` to serve only. For offline text engraving, import the bundled `Fonts/Geist-500.ttf` or your own font through the font picker. Other Google Fonts need an initial download.


### Windows x64

[Download the Windows portable ZIP](https://github.com/gnomecatstudios/laserforge-native/releases/download/v3.0.47/LaserForge-Portable-windows-x64-v3.0.47.zip). Extract the entire ZIP, then double-click `LaserForge-Portable.exe` in the extracted folder. Laser Forge opens in its own window using Chrome or Edge; no console window stays open. Run `Start-LaserForge.cmd --shortcut` for a desktop shortcut.

### Linux x64

[download the Linux portable ZIP](https://github.com/gnomecatstudios/laserforge-native/releases/download/v3.0.47/LaserForge-Portable-linux-x64-v3.0.47.zip), extract it, and run `chmod +x LaserForge-Portable` followed by `./LaserForge-Portable` in the extracted folder. For menu and desktop shortcuts, run `python3 setup.py` or `python3 setup.py --cli`; Python setup is optional.

### Raspberry Pi OS

Run `uname -m` in Terminal to choose the matching package:

- `aarch64`: [portable ZIP](https://github.com/gnomecatstudios/laserforge-native/releases/download/v3.0.47/LaserForge-Portable-RPi-ARM64-v3.0.47.zip).
- `armv6l`, `armv7l`, or `armv8l`: [portable ZIP](https://github.com/gnomecatstudios/laserforge-native/releases/download/v3.0.47/LaserForge-Portable-RPi-ARM32-v3.0.47.zip).

For a portable ZIP, extract it and use the same launcher commands as Linux. A desktop environment and Chromium (included in desktop Raspberry Pi OS) must already be installed. The workspace fits screens down to 800 × 480, such as the official 7-inch touchscreen. See the [Raspberry Pi guide](./portable/raspberry-pi.md) for architecture and USB access troubleshooting.

### Update popup

Portable builds check for updates on startup. This edition takes updates only from [laserforge-native releases](https://github.com/gnomecatstudios/laserforge-native/releases), never from the browser-tab Laser Forge, so it keeps its app window; until that repository publishes a newer release, no update is offered. The popup waits until the laser is disconnected and offers **Download update** or **Later**. You can also check from About or the project menu. Downloads are public; no GitHub login is required. Save your project and close the app and launcher before installing the new package. Older versions need one manual download to get the popup.

## What it does

See the [current feature inventory and proposed future work](docs/features.md) for shipped capabilities, limitations and remaining updates.

Laser Forge designs, previews and runs jobs on GRBL laser engravers and cutters. Open the app in Chrome or Edge, plug in your laser over USB, and go. No account is needed. The portable version includes the app for offline use.

- **Connect over Web Serial** to GRBL 1.1, grblHAL and FluidNC machines, or practise on the built-in virtual machine.
- **Import art**: SVG and DXF at their real size, PNG, JPEG, WebP, AVIF, BMP and GIF. Drag files anywhere onto the app. **Import a drawing** (Ctrl+Alt+I) cleans a photo of pen or marker lines down to just the ink, and **Scan art with phone** (the QR icon, or the Menu) adds photos taken on a phone on the same Wi-Fi.
- **Layers** in line, fill and image modes, with speed, power, passes, kerf offset, fill angle, cross-hatch and overscan.
- **Material presets** for engraving and cutting: LaserPecker's own tables per model, and published diode and CO₂ settings by laser power.
- **Material test grids** that burn a labelled square for every mix of two settings (power, speed, passes or line interval), to find the right ones for a new material.
- **Image tracing** that turns logos, line art and photos into clean vector layers to cut or engrave, with a live preview.
- **Photo engraving** with Floyd–Steinberg, Atkinson, Jarvis, Stucki, Bayer, threshold and grayscale, previewed live on the bed.
- **Color separation** in Bitmap mode: pick colors on an image, or drag across a range, then erase them, keep only them or move them to a new layer, with their own tolerance and soft edges. Select background keys out the backdrop; repeat to split a photo into foreground and background layers.
- **Depth maps for 3D relief engraving** in Depth mode, between Bitmap and Preview: turn a photo's tones into heights, or raise a logo from its outline as domes, bevels or V-carved lettering, with smoothing, a depth curve and terraces. A lit relief preview shows the carving before it burns, and Add to design puts the map over the image on its own Grayscale layer. Enter the material's thickness and the max depth the relief may go into it; with how deep full power burns (measured on a scrap), the map holds its deepest point to that depth, and Depth mode warns before a relief would reach the back. The material is remembered for next time.
- **Shadow Box layers** on the Depth tab's Shadow box side: split one photo into stacked sheets for a layered shadow box. A depth model on your computer (Depth Anything V2 Small, downloaded once, or loaded from a file) splits it into Background, Midground and Foreground, with cutoff sliders, a live tinted preview, and extra layers suggested only when you approve them. The wand (color and depth), lasso and brush lift subjects out as focal points on their own sheets, with nothing doubled. Each sheet is traced into a cut outline with a shared frame, alignment holes, an engraved number, an optional back panel and spacers, and floating parts bridged. Preview one sheet, all flattened or stacked in 3D, then make one layer per sheet with its own power, speed and passes, and export one job per sheet or every sheet laid out on the bed. No photo leaves the computer; without the model, the zones can be painted by hand.
- **Text in any Google Font**, an installed system font or your own TTF, OTF or WOFF files, picked from a searchable list with live previews and burned as clean vector outlines. Bangla, Devanagari, Arabic and other scripts are shaped with HarfBuzz.
- **Outline tool** that draws one cut line around a selection at any offset: a logo and its key-ring hole get a single outline. Cut-outs, photos clipped to a shape and their depth maps are outlined by their shape, not their frame.
- **Node editor**: draw paths node by node (B): click for a corner, drag for a Bézier curve, click the first node to close a shape, Backspace to take back a node. Double-click a vector or use N to adjust endpoints and Bézier handles, and unite selected closed shapes. In node mode, click a segment to insert a node; Bézier curves split without changing shape. Drag a box or Shift+click to pick several nodes, then drag any of them (Shift+drag works too) to move them together, across every selected shape, in one undo step; Delete removes the picked nodes. Pick two nodes of one shape and press J (or right-click › Join Nodes) to join them with a straight line, or merge them if they sit on the same spot. A path joined to itself closes the stretch between the two nodes into a loop, so a closed outline (a Union result, say) splits into two closed outlines along the new line; the ends of open paths link into one path. Press D (or right-click › Skip Segment) and the laser skips the line between two picked nodes: it stays in the design, drawn dashed, and leaves the job, so where a letter crosses a ring you can add a node on the ring either side of the crossing and skip the stretch between them. Neighbours mark the segment between them; round a closed shape the shorter way is marked, so a gap can straddle one of the shape's own nodes, and with three or more nodes picked every segment between two picked neighbours is. D again (or Burn Segment) burns it once more. Shift+D (or right-click › Invert Skip) inverts what the laser skips, each line on its own: burned lines are skipped and skipped lines burn. With nodes picked it inverts the lines between them; with none picked, or from the Select tool, it inverts every line of the selected shapes, so a plain shape becomes a dashed guide that stays in the design but leaves the job, and a shape with a skipped gap burns only the gap. Shift+D again turns it back. Skips apply to Cut and Score layers; a Fill layer still fills the whole shape. With nodes picked, Simplify (toolbar or right-click › Simplify Nodes…) smooths only those nodes and leaves the rest of each path exactly where it is: box-pick a shaky stretch of a trace and straighten it without touching the corners. Enter finishes an open path; Esc cancels.
- **Reference images and tracing by hand**: tag any image as a reference (Image section or right-click) and it shows faded under your art at the opacity you pick, on its own Reference layer. A reference never burns, frames or prints. **Trace by hand** brings out the pen over it and keeps it out from one outline to the next, so you can redraw a photo or sketch as clean cut or score lines, node by node.
- **Canvas context menu and Boolean operations**: right-click for Cut, Copy, Paste, Duplicate, Boolean and Delete. Union, Subtract, Intersect and Exclude (XOR) support transformed closed vectors, text, compound holes and one-step undo. Images work without tracing: Intersect clips a photo to a shape and Subtract cuts shapes out of it. Subtract uses the first-selected object as its base. [Shortcuts and details](#canvas-context-menu-and-boolean-operations).
- **Path simplification** reduces nodes in selected open or closed paths with a tolerance in millimetres, an original/result preview and one-step undo. Sharp polyline corners are retained, and compatible Bézier segments merge while bounding the shape error in bed millimetres. In the Nodes tool with nodes picked, it works on the picked nodes alone. For raster images, Simplify opens image tracing with smoothness and corner controls, a live outline preview, and the original image kept by default.
- **Arc text slider** bends editable text upward or downward from −180° to 180°; 0° restores straight text.
- **Rotated image engraving** follows the image at any angle, with physical DPI and laser-off overscan preserved. Scan direction is relative to the image.
- **Text to paths** converts complete text outlines into node-editable vectors, preserving curves, holes, layers and placement. Undo restores editable text.
- **Layout** aligns objects to selection bounds, the last-selected object or the bed; distributes centres or edge gaps; and previews rectangular and circular arrays before applying them.
- **Mirror** flips the selection in place, horizontally (Shift+H) or vertically (Shift+V), from the Layout panel or the right-click menu. Shapes, text and photos all mirror, so art can be engraved reversed on the back of glass or acrylic, or for stamps and transfers.
- **Text effects**: curve and warp text (arch, inverted arch, wave, bulge, squeeze, perspective and slant) with effects you can toggle, edit, reorder and remove. Weld Letters joins overlapping glyphs into one cut, and text works in Union, Subtract, Intersect and XOR. Right-click text and choose **Modify Text**.
- **Groups**: Ctrl+G groups a selection and Ctrl+Shift+G ungroups one level. Double-click a group to edit inside it and Esc to step out; groups can be nested and renamed.
- **Smart Arrange and Auto Nest** lay parts out on a sheet of material with spacing, margin, rotation and grain limits. Preview the layout right on the canvas, then apply it in one undoable step. Nesting checks real outlines, allows for kerf and reports material use.
- **Text on a path** places editable text on a selected single-path vector, with start/baseline offsets and reverse direction. Text follows edits and transforms to the linked guide; deleting the guide retains its last baseline. Older projects with copied baselines keep their original behavior.
- **Shape library** with stars, gears, arrows, hearts, callouts and more, each with adjustable parameters, plus rectangle, ellipse and measure tools.
- **Exact placement** with X, Y, W, H and angle fields, scale multipliers (×2 doubles the selection, ×0.5 halves it), a 9-point anchor, smart guides that snap dragged art to other objects and the bed, and snap to grid (G) at a spacing you choose in mm or inches.
- **Millimetres or inches**, chosen in Preferences. Projects, machine profiles and G-code always store millimetres.
- **Keyboard shortcuts** for every tool (V select, N nodes, B draw path, H pan, R rectangle, E ellipse, S shapes, T text, M measure, O outline) and the usual commands. Press **?** for the full list.
- **Preview** every burn and travel move, scrub through the job in order or all layers at once, and see a time estimate.
- **Pricing calculator** beside Preview: how many pieces fit on a sheet (with a layout preview), cost per piece, a suggested retail price (cost × markup, plus fees), profit, and what you earn per hour. Pricing machine profiles (an OMTech K40 Plus to start) and product presets stay in this browser.
- **Run jobs** with framing (once or looping, laser off or at low power), a visual pre-flight check, homing before and after each job (and after a stopped frame) on machines with limit switches, pause, resume, live speed and power overrides, and a Stop button that is always on screen (Esc works too).
- **Machine control**: jog pad, homing, set origin, alarm help, an always-visible console of every line sent and received, and a `$$` settings editor with backup and restore.
- **70+ machine presets** from Ortur, Sculpfun, Atomstack, Two Trees, Creality and more, with automatic detection when you connect.
- **CO₂ lasers**: tubes on GRBL boards connect over USB at constant power; Ruida machines (Thunder, Aeon, OMTech and others) get `.rd` job files to run from a USB stick. The OMTech K40+ gets G-code on Smoothieware's S0 to S1 power scale, so grayscale and depth maps keep their grays.
- **LaserPecker engravers** over Bluetooth straight from the browser, or USB. See [LaserPecker](#laserpecker).
- **Rotary, slide and two-laser setups** live in the machine profile: pick the rotary in the Machine panel and the work area, axis scaling and mode switch follow; each layer can pick its laser.
- **Send G-code files** straight to the machine.
- **Projects** autosave in the browser and save to disk as `.olaser` files with their images inside. Machine profiles save as `.json`.
- **Print a 1:1 template** of the design as true vector output.

## Browser support

Machine control needs [Web Serial](https://developer.mozilla.org/docs/Web/API/Web_Serial_API), available in Chrome, Edge, Opera and Brave on desktop. Design, preview and G-code export work in other browsers too.

LaserPeckers also connect over [Web Bluetooth](https://developer.mozilla.org/docs/Web/API/Web_Bluetooth_API) in Chrome and Edge. On Linux and in Brave, Bluetooth sits behind a browser setting; press **Connect laser → Bluetooth** and Laser Forge shows where to switch it on.

If your laser does not show up in the port list, install the CH340 or CP210x USB driver. On Linux, add yourself to the `dialout` group and log in again.

## LaserPecker

Laser Forge drives LaserPecker engravers directly. Pick **Connect laser → Bluetooth** or **USB**; the model is detected and its profile set up.

- **Bluetooth from the browser**, with no LaserPecker dongle: the computer's own Bluetooth is enough. LP2, LP3 and LP4 are supported.
- **USB** at 460800 baud: LP2 and LP3 on LaserPecker's own protocol, LP4 and LP5 on G-code with LaserPecker's M-codes, like LightBurn.
- **Frame, engrave, pause and stop** from the app. Framing traces the job's outline at the lowest power.
- **Burn depth and power** as LaserPecker shows them, with LaserPecker's material settings for each model, resolution (1K to 4K) and laser.
- **Both lasers on the LP4 and LP5**: each layer picks 450 nm blue or 1064 nm infrared.
- **Rotary and slide** from the Machine panel, with the work area following.

Over Bluetooth (and on the LP2 and LP3 over USB), the laser takes each layer as an image, so line layers engrave their lines and cannot cut. To cut on an LP4 or LP5, connect over USB.

Protocol details come from the [LaserPecker protocol notes](https://github.com/nerdocs/pyrograph/blob/main/docs/protocol.md) by nerdocs (see [Credits](#credits)). LaserPecker is a trademark of its owner; Laser Forge is not affiliated with it.

## Safety

The laser fires only when you start a job. Framing runs with the laser off unless you enable a low frame power (5% at most). The first job of each session asks you to confirm a short safety checklist. A job, frame or G-code file that would move the head past the edge of the bed is refused. Always wear eye protection rated for your laser, ventilate the room and stay with the machine while it runs.

## Library

Everything under the interface is a library you can build on: [libopenlaser on npm](https://www.npmjs.com/package/libopenlaser). It connects to GRBL lasers over USB and LaserPecker engravers over Bluetooth, exports Ruida `.rd` files, compiles designs to G-code, and imports SVG, DXF, images and fonts.

```bash
npm i libopenlaser
```

```ts
import { compileJob } from 'libopenlaser/cam';
import { GrblConnection, WebSerialTransport } from 'libopenlaser/machine';

const plan = compileJob({ project, profile, assets: new Map() });
const machine = await GrblConnection.open(await WebSerialTransport.request(), profile);
await machine.run({ lines: plan.gcode });
```

The [library README](./packages/libopenlaser/README.md) has guides for each machine, design tools, presets and safety, with examples the tests run.

## Development

Laser Forge is a static Svelte 5 + TypeScript app built with Vite. There is no backend.

```sh
corepack enable          # provides the pinned pnpm version
git clone https://github.com/gnomecatstudios/laserforge-native.git
cd laserforge-native
pnpm install --frozen-lockfile
pnpm dev                 # http://localhost:5190
```

| Command              | What it does                                                        |
| -------------------- | ------------------------------------------------------------------- |
| `pnpm test`          | Unit, property and golden tests (Vitest)                            |
| `pnpm e2e`           | End-to-end tests against the virtual machine (Playwright, Chromium) |
| `pnpm typecheck`     | `svelte-check` in strict mode                                       |
| `pnpm lint`          | ESLint                                                              |
| `pnpm build`         | Production build in `dist/`, ready for any static host              |
| `pnpm lib:build`     | Build `libopenlaser` into `packages/libopenlaser/dist`              |
| `pnpm golden:update` | Regenerate G-code golden files (review the diff)                    |
| `pnpm screenshot`    | Refresh the README screenshots from a production build              |
| `pnpm icons`         | Render PWA icons and the social preview image                       |
| `pnpm fonts:update`  | Refresh the Google Fonts catalogue from Fontsource                  |

The code is split into layers with one-way dependencies:

- `packages/libopenlaser`: the library the app is built on, published to npm as `libopenlaser`
  - `geometry`: vectors, matrices, paths and polygon offsets
  - `project`: document model, undo history, machine profiles and presets, materials, `.olaser` files
  - `cam`: pure toolpath generation, the G-code emitter and per-controller job encoders
  - `machine`: transports, the machine connection contract, the GRBL and LaserPecker drivers, job streaming and the simulators
  - `import`: SVG, DXF, image and G-code importers
  - `fonts`, `shapes`, `trace`: Google Fonts and text outlines, parametric shapes, image tracing
- `src/lib`: app plumbing: storage, UI primitives, workers and app identity
- `src/app`: the Svelte interface; `src/app/machines` holds one adapter per controller

To support another kind of machine, see [machine integration guide](./docs/adding-a-machine.md).

Design decisions are logged in [design decisions](./docs/decisions.md).

### Deploying

The [Pages workflow](./.github/workflows/pages.yml) builds and deploys pushes to `main` when GitHub Pages is configured to use GitHub Actions. Find a successful deployment’s URL in the repository’s [deployment workflow runs](https://github.com/gnomecatstudios/laserforge-native/actions/workflows/pages.yml). A live Laser Forge URL has not been confirmed yet. The build uses relative paths, so it also works from any other static host.

## Contributing

Bug reports and pull requests are welcome. For hardware problems, open the console, press **Download log** and attach the file to your [issue](https://github.com/gnomecatstudios/laserforge-native/issues). For questions and suggestions, open an issue in this fork.

## Credits

Laser Forge is a fork of [openlaser](https://github.com/theanam/openlaser.app) by Anam Ahmed.

LaserPecker protocol details come from the [LaserPecker protocol notes](https://github.com/nerdocs/pyrograph/blob/main/docs/protocol.md) by nerdocs. Laser Forge implements the protocol independently from that description; no code from pyrograph is included.

## License

[MIT](./LICENSE)

### Canvas context menu and Boolean operations

Right-click the design canvas for Cut, Copy, Paste, Duplicate, Boolean and Delete.
Right-clicking an unselected object selects it; right-clicking a selected object keeps
the group. Empty space clears selection and offers Paste. Use arrows, Enter and Escape
to navigate or dismiss the menu. Boolean actions require at least two visible, unlocked
shapes with closed, nondegenerate paths, text, or images. Hover a disabled Boolean entry for
an explanation. Open paths are never closed implicitly.

Images take part without tracing. When a shape or text comes first, an image counts as its
frame (its rectangle on the bed) and the result is a vector. When an image comes first, it
stays an image: Intersect clips it to the shapes (a photo in a circle, say) and Subtract cuts
them out of it. Pixels outside the result become transparent, which never burns, and the image
is cropped to what is left. Union and Exclude are off with an image first, because an image
can't grow past its frame.

| Operation | Shortcut | Result |
| --- | --- | --- |
| Union | Ctrl+Shift+U | All selected areas combined |
| Subtract | Ctrl+Shift+D | First-selected object minus all later selections |
| Intersect | Ctrl+Shift+I | Area shared by every selection |
| Exclude (XOR) | Ctrl+Shift+X | Areas covered an odd number of times |

Select the subtraction base first, then Shift-select the cutters. The submenu tooltip
names the base. Every operation preserves the base layer and settings, applies object
transforms, and retains holes and disconnected regions as closed compound paths.
The standalone Union tool remains available. Empty results remove the operands and
clear selection, with an explanatory notification. Undo restores all operands in one step.
Results use the existing line, fill, kerf and G-code pipeline and `.olaser` format.
