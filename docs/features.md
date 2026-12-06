# Current features and future work

This inventory describes the current source of **Laser Forge native**, the portable app-window
build for Windows x64, Linux x64 and Raspberry Pi ARM64 and ARM32. The
[README](../README.md#development-downloads-and-getting-started) links the latest release.
Changes reach portable downloads with each verified four-platform release.

## Available now

| Area                      | Features in source                                                                                                                                                                                                                                                                                                | Boundaries                                                                                                                                                                                                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Application and platforms | Browser-based Canvas renderer; offline PWA; portable launchers and update popup; light/dark themes; millimetres or inches (Preferences); workspace fits windows down to 800 × 480 (the Raspberry Pi 7-inch touchscreen)                                                                                           | Portable targets: Windows x64, Linux x64, Raspberry Pi ARM64 and ARM32. Machine access depends on browser APIs. Projects, profiles and G-code always store millimetres. Narrower windows scroll sideways.                                                                                              |
| Import                    | SVG, DXF, raster images, drag-and-drop; existing G-code sender; "Ink only mode" (Import a drawing, Ctrl+Alt+I) turns a photo of a pen or marker sketch into clean black ink on transparency; Scan art with phone imports photos from a phone on the same Wi-Fi, with the same ink only switch                     | SVG text should be converted to paths before import. DXF text and hatches require outlines. Phone scanning needs the portable launcher, which opens a camera page on the local network (port 5191) only while its dialog is open.                                                                      |
| Drawing and vectors       | Rectangles, ellipses, parametric shape library, pen paths with corner and curve nodes, node and Bézier-handle editing, group node moves, node insertion, deletion and joining, polyline and Bézier simplification of whole paths or picked nodes, selection outline; reference images traced by hand with the pen | Compatible Bézier segments merge within the requested tolerance. Open paths remain open.                                                                                                                                                                                                               |
| Canvas editing            | Cut, Copy, Paste, Duplicate, Delete; selection-aware right-click menu; keyboard navigation and shortcuts, with a key for every tool (V, N, B, H, R, E, S, T, M, O); ? lists them all                                                                                                                              | Paste uses the editor clipboard. Locked operands cannot be changed by Boolean actions. While a menu or dialog is open it keeps plain keys to itself; Ctrl shortcuts and Esc to stop a job still work.                                                                                                  |
| Boolean geometry          | Union, Subtract, Intersect, Exclude (XOR); multiple operands, transformed paths, compound holes and disconnected regions; images without tracing                                                                                                                                                                  | Requires at least two visible, unlocked closed shapes, text or images. Subtract uses selection order: the first object is the base. An image first stays an image, clipped by Intersect or cut by Subtract; otherwise images count as their frame. Empty results remove operands in one undoable edit. |
| Text                      | In-place text editing; Google, uploaded and installed fonts; complex-script shaping; text-to-paths; editable text on a linked path; signed arc text slider                                                                                                                                                        | Text-to-paths needs complete outlines. New path text follows guide edits; deleting a guide retains the last baseline. Old snapshots remain compatible.                                                                                                                                                 |
| Text effects              | Editable curve and warp effects (arch, inverted arch, wave, bulge, squeeze, perspective, slant); Weld Letters; text as a Boolean operand                                                                                                                                                                          | Convert to Path, Weld Letters and text Booleans wait for complete glyph outlines. Curve parameters are edited in the inspector, not with canvas handles.                                                                                                                                               |
| Placement and layout      | Numeric position, dimensions and angle; anchor picker; smart guides; measurement; alignment and distribution; mirroring horizontally and vertically; rectangular and circular arrays                                                                                                                              | Alignment can target selection bounds, the last-selected object or the bed.                                                                                                                                                                                                                            |
| Groups and arrangement    | Nested groups with scoped editing, rename and breadcrumbs; Smart Arrange, Auto Nest, grid/circular/equal-gap layouts and Fit to Material with preview and atomic apply                                                                                                                                            | Nesting is heuristic. Open paths and images use conservative footprints. Cutout nesting needs one line layer with inner-before-outer ordering. Projects with groups use schema 2, which older versions cannot open.                                                                                    |
| Layers and CAM            | Line cutting/scoring, fill engraving, image engraving, speed/power/passes, kerf, cross-hatch, overscan, material presets, labelled material test grids, image tracing, dithering and depth maps for 3D relief engraving                                                                                           | Image rotation is supported; raster scan direction is relative to the image. Test material settings on scrap.                                                                                                                                                                                          |
| Bitmap mode               | Color separation: pick colors or drag across a range, then erase them, keep only them or move them to a new layer; add and subtract picks with their own tolerance and softness; Select background                                                                                                                | Applying writes new image assets, so tolerance cannot be retuned afterwards: undo and pick again. Engraving settings (dithering, density, tone) stay on the layer in Design.                                                                                                                           |
| Shadow Box                | Depth tab, Shadow box side: split a photo by local depth estimation (or by hand) into depth zones and hand-picked focal points; wand, lasso and brush with undo; one sheet layer each with frame, holes, number, back panel, spacers and bridges; per-sheet or bed-layout job export                              | The depth model (27 MB) downloads once from Hugging Face, or loads from a file; the photo never leaves the computer. Depth is estimated on a copy of at most 1 MP (0.5 MP on 2 GB devices) and kept with the project; outlines are traced at full size.                                                |
| Preview and output        | Burn/travel preview, playback and scrubbing, time estimates, G-code export, Ruida .rd export, 1:1 vector printing                                                                                                                                                                                                 | Ruida support is file export; direct live Ruida control is not implemented. Estimates depend on machine settings.                                                                                                                                                                                      |
| Pricing calculator        | Preview side panel: pieces per sheet with layout preview, cost per piece, suggested retail with fees, profit and hourly; machine profiles (OMTech K40 Plus default) and product presets                                                                                                                           | Same-orientation grids, no nesting. Cut time is the whole-design estimate or manual. Profiles and presets stay in this browser.                                                                                                                                                                        |
| Machines and jobs         | GRBL-family Web Serial control, virtual machine, machine detection/presets, LaserPecker connections, rotary/slide setup, laser-source selection, framing (whole job or selection, box or outline), pause/resume/stop, overrides, jog/home, console, device settings backup                                        | LaserPecker capabilities vary by model and connection. Bluetooth and LP2/LP3 USB line layers engrave rather than cut.                                                                                                                                                                                  |
| Project and recovery      | .olaser projects with assets, autosave/session restore, undo/redo, machine profiles, preflight and alarm help                                                                                                                                                                                                     | Browser autosave and font storage belong to that browser/profile.                                                                                                                                                                                                                                      |

## New in v3.0.23

- **Menus keep their keys.** With a menu open, Delete no longer deletes the selection behind
  it, letters jump to menu items, and Escape closes the menu. Ctrl shortcuts still work.
- **T and S** pick the Text and Shapes tools, as their buttons always said. Both are in the
  shortcut list.
- **Small windows.** The workspace fits down to 800 × 480. The machine pill keeps its icon and
  state, Menu and Connect laser turn to icons below 1,024 px, panels slim down below 1,100 px,
  and below 900 px the Machine panel opens over the bed. Wide windows are unchanged.
- **Trace and Depth Apply** no longer raise a script error as Design reopens.
- **Tour and registry** now cover the pricing calculator, color separation, ink only mode,
  millimetres or inches, and small screens.

## History before the native edition

Laser Forge native began at 3.0.0. The browser-tab Laser Forge before it added the canvas
menu and Boolean operations in
[v0.2.7](https://github.com/gnomecatstudios/LaserForge/releases/tag/v0.2.7) (Union, Subtract,
Intersect and Exclude on Ctrl+Shift+U, D, I and X, with the first-selected object as the
subtraction base), then text effects, Weld Letters, groups, Smart Arrange and Auto Nest. Project
files that contain groups are saved as schema 2, which v0.2.8 and older cannot open. All of these
are in the table above.

## Updates and verification still needed

These are follow-ups and open questions, not missing features.

| Follow-up                          | Status / next action                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm library publication            | Last recorded status (v0.2.8, not rechecked since): libopenlaser 0.1.3 publication failed with registry E404/permissions. An npm package owner must configure publishing access/trusted publishing for this repository, then rerun the existing publish workflow. The portable packages embed the library source either way.                                                                               |
| Real-machine and target validation | Run the [manual hardware checklist](progress.md#manual-test-checklist-real-grbl-laser) and native launch/update checks on all four supported platforms. Automated packaging checks do not establish physical-machine behavior.                                                                                                                                                                             |
| Switching machines while connected | Owner decision. Picking another machine profile keeps the open connection (by design, so Stop never disappears), but jobs compile with the selected profile. Connected to a GRBL laser with a LaserPecker profile picked, a job would use the LaserPecker settings on the GRBL machine. Options: disconnect or ask first when the controller changes, or keep the connected controller's profile for jobs. |
| Documentation maintenance          | Keep this inventory, the README, feature registry and tour aligned when features ship. A unit test keeps the registry and tour in step; nothing checks the README or this file. Older packaging decisions are historical; use the current README for downloads and platform support.                                                                                                                       |

## Proposed future work

No approved, scheduled product roadmap or open GitHub issues were found during this
review. The following proposals address observed limitations; they are not delivery
commitments. Priority is suggested, with no assigned release dates.

| Suggested priority | Proposal                     | What would need implementation and validation                                                                                            |
| ------------------ | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Explore            | Direct Ruida machine control | A separate transport/protocol integration, connection lifecycle and physical hardware validation. Existing .rd export remains available. |

No native desktop renderer work or additional platform targets are included here.

## Verification baseline

Checked on December 2, 2026 for v3.0.23: 1,391 unit tests in
148 files and all 170 Playwright end-to-end tests passed, with type checks and lint clean; the
portable Python tests ran 30 tests with one platform-specific skip. Most features in the table
were also exercised in the production build (drawing, text, Boolean operations, imports,
Bitmap, Trace and Depth, export, save and reopen, the virtual GRBL machine, Ruida export,
material tests and the tour), and the layout was checked from 800 to 1920 pixels wide.
Portable packaging, parity and branding checks, the native launchers on Windows and Raspberry
Pi, and real lasers were not part of that check.

## Advanced design tools

See [implementation and validation report](advanced-design-implementation.md) for
text Boolean support, editable text modifiers, scoped groups, arrangement previews,
contour placement, test evidence and the remaining acceptance checklist.
