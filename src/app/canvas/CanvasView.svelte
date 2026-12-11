<script lang="ts">
  import { groupLeaves, hasParts, isReference } from 'libopenlaser/project';
  import type { BooleanOperation } from 'libopenlaser/project';
  import {
    commitPartTransforms,
    leaveParts,
    openParts,
    partsOwner,
    releaseOpenParts,
    selectedParts,
    setOperation,
  } from '../parts-actions';
  import { currentBed } from '../state/work-area';
  import { onMount, untrack } from 'svelte';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import Maximize from '@lucide/svelte/icons/maximize';
  import ScanSearch from '@lucide/svelte/icons/scan-search';
  import { IDENTITY, apply, multiply, rotationAbout, translation } from 'libopenlaser/geometry';
  import type { Mat2D, Rect, Vec2 } from 'libopenlaser/geometry';
  import { setObjectTransforms, transformObjects } from 'libopenlaser/project';
  import { makeId } from 'libopenlaser/project';
  import type { Id, SceneObject } from 'libopenlaser/project';
  import { editor } from '../state/editor.svelte';
  import { canvas } from '../state/canvas.svelte';
  import { preview } from '../state/preview.svelte';
  import { machine } from '../state/machine.svelte';
  import { boundsOf, resizeAbout, selectedObjects } from '../lib/selection';
  import { bedRectToScreen, bedToScreen, screenToBed, zoomAt, type BedFrame } from './viewport';
  import {
    drawBed,
    drawDashedRect,
    drawLaserHead,
    drawJobGhost,
    drawObjectHighlight,
    drawObjects,
    drawRulers,
    readPalette,
    screenPath,
  } from './scene-render';
  import { drawGuides, drawMeasure, drawSelection, drawShapeGhost, drawSnapMarker } from './overlays';
  import { SNAP_PX, snapMove, translateRect, type Guide } from './guides';
  import { gridStep, snapHandle, snapPoint } from './grid';
  import { hitObject } from './hit-test';
  import { drawPreview, drawPreviewRanges, headAt, layerProgress, previewGeometry } from './preview-render';
  import {
    angleAround,
    handlesFor,
    hitHandle,
    normalizeRect,
    oppositeHandle,
    scaleFromDrag,
    selectionBox,
    snapAngle,
    type Handle,
    type HandleId,
  } from './handles';
  import { ImageLooks } from './image-cache';
  import { cursorFor, marqueeHits, shapeObject, type DrawnShape } from './tools';
  import { textOutlines } from '../state/text.svelte';
  import { ui } from '../state/ui.svelte';
  import TextEditOverlay from './TextEditOverlay.svelte';
  import NodeEditor from './NodeEditor.svelte';
  import { pathNodes } from './node-edit';
  import { editableVectors, nodeSelection } from '../state/nodes.svelte';
  import PenOverlay from './PenOverlay.svelte';
  import { pen } from '../state/pen.svelte';
  import { canClose, HANDLE_MIN_PX, type PenNode } from './pen-path';
  import CanvasContextMenu from './CanvasContextMenu.svelte';
  import BedWarning from './BedWarning.svelte';
  import SnapControl from './SnapControl.svelte';
  import ErrorBoundary from '$lib/ui/ErrorBoundary.svelte';
  import { zoomToSelection } from '../actions';
  import { preferences } from '../state/preferences.svelte';
  import { fromLength, lengthNumber, lengthUnit } from '../lib/units';

  const system = $derived(preferences.value.units);
  const unitName = $derived(system === 'imperial' ? 'inches' : 'millimeters');

  let host: HTMLDivElement;
  let el: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  /** Device pixels per CSS pixel the canvas buffer was sized for; drawing must use the same. */
  let pixelRatio = 1;
  let frame = 0;
  let spaceHeld = $state(false);
  let hoverHandle = $state<HandleId | null>(null);

  const images = new ImageLooks(() => invalidate());

  // A fitted rotary or slide brings its own work area.
  const bed: BedFrame = $derived(currentBed());

  type Drag =
    | { kind: 'pan'; x: number; y: number; offsetX: number; offsetY: number }
    | {
        kind: 'move';
        start: Vec2;
        originals: Map<Id, Mat2D>;
        moved: boolean;
        /** The selection's box at the start, and what it can line up with. */
        box: Rect | null;
        targets: Rect[];
      }
    | {
        kind: 'scale';
        handle: Exclude<HandleId, 'rotate'>;
        /** Where the press began: the dragged edge moves as far as the pointer has from here. */
        press: Vec2;
        /**
         * The selection's own edges, not the dashed box a few pixels out from them: the opposite
         * one (`pivot`) stays exactly where it is, the dragged one (`start`) follows the pointer.
         */
        pivot: Vec2;
        start: Vec2;
        originals: Map<Id, Mat2D>;
      }
    | { kind: 'rotate'; center: Vec2; startAngle: number; originals: Map<Id, Mat2D> }
    | {
        kind: 'marquee';
        start: Vec2;
        current: Vec2;
        additive: boolean;
        /** Node tool: the box picks path nodes; a plain click with `clearOnClick` deselects. */
        nodes?: { clearOnClick: boolean };
        /** A reference image under the press: a plain click selects it, a drag boxes what is over it. */
        pick?: Id;
      }
    | { kind: 'shape'; shape: DrawnShape; start: Vec2; current: Vec2 }
    /**
     * Pen: dragging out a handle. `target` is the node placed by this press (the last one), the
     * last node pressed again, or the first node when closing on it. `original` is that node as it
     * was before the press, restored while the drag stays within a few pixels.
     */
    | { kind: 'pen'; start: Vec2; target: 'first' | 'last'; original: PenNode | null; closing: boolean }
    | { kind: 'measure' };

  let drag = $state.raw<Drag | null>(null);
  let guides = $state.raw<Guide[]>([]);

  /** Tools whose click places a point (a node, a corner, a text): with Snap to grid, on the grid. */
  const PLACING = new Set(['pen', 'rect', 'ellipse', 'shape', 'text']);
  /** The grid step this pointer event snaps to, 0 for none (snapping off, or Alt held). */
  const stepFor = (event: { altKey: boolean }) => gridStep(preferences.value, event);

  const designing = $derived(editor.view === 'design' && editor.project !== null && editor.gcode === null);
  // With a Boolean's parts open, the picked parts are what the box, handles and drags act on.
  const selection = $derived(
    editor.project && designing
      ? editor.partsOf
        ? selectedParts()
        : selectedObjects(editor.project, editor.selection)
      : [],
  );
  const parts = $derived(designing && editor.partsOf ? openParts() : []);
  const OPERATIONS: { id: BooleanOperation; label: string }[] = [
    { id: 'union', label: 'Union' },
    { id: 'subtract', label: 'Subtract' },
    { id: 'intersect', label: 'Intersect' },
    { id: 'exclude', label: 'Exclude' },
  ];
  const selectionBounds = $derived(boundsOf(selection));
  const sizeBox = $derived(
    selectionBounds ? selectionBox(bedRectToScreen(canvas.view, bed, selectionBounds)) : null,
  );
  const canResize = $derived(selection.length > 0 && selection.every((o) => !o.locked));

  /** The size pill's text for a length in mm, in the display unit. */
  const sizeText = (mm: number) => lengthNumber(mm, system, 3);

  function editSize(event: Event, axis: 'width' | 'height') {
    const input = event.currentTarget as HTMLInputElement;
    const value = fromLength(Number(input.value), system);
    const bounds = selectionBounds;
    if (!bounds || !canResize) return;
    const old = axis === 'width' ? bounds.maxX - bounds.minX : bounds.maxY - bounds.minY;
    if (!Number.isFinite(value) || value < 0.01 || old <= 0) {
      input.value = sizeText(old);
      return;
    }
    if (Math.abs(value - old) < 1e-9) return;
    const matrix = resizeAbout(bounds, editor.anchor, { [axis]: value }, editor.keepAspect);
    if (editor.partsOf)
      commitPartTransforms(new Map(selection.map((o) => [o.id, multiply(matrix, o.transform)])));
    else editor.commit((p) => transformObjects(p, editor.selection, matrix));
    editor.sealHistory();
  }

  function sizeKey(event: KeyboardEvent, current: number) {
    event.stopPropagation();
    const input = event.currentTarget as HTMLInputElement;
    if (event.key === 'Escape') {
      input.value = sizeText(current);
      input.blur();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    }
  }

  const rotatable = $derived(selection.length > 0);
  /** Objects that glow because their row in the Layers panel is hovered. */
  const highlighted = $derived.by((): ReadonlySet<string> => {
    if (ui.hoverObjectId) return new Set([ui.hoverObjectId]);
    const layerId = ui.hoverLayerId;
    if (!layerId || !editor.project) return new Set();
    return new Set(editor.project.objects.filter((o) => o.layerId === layerId).map((o) => o.id));
  });

  function invalidate() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  $effect(() => {
    // Everything the picture depends on; reading it registers the dependency.
    void [
      editor.project,
      editor.selection,
      editor.partsOf,
      editor.partSelection,
      editor.view,
      editor.gcode,
      canvas.view,
      canvas.size,
      canvas.measure,
      canvas.outlinePreview,
      canvas.layoutPreview,
      canvas.editingTextId,
      bed,
      drag,
      guides,
      system,
      preferences.value.gridSpacingMm,
      preferences.value.snapToGrid,
      canvas.snapCursor,
    ];
    void [
      preview.result,
      preview.scrub,
      preview.allLayers,
      machine.headPosition,
      machine.jobOffset,
      hoverHandle,
      highlighted,
    ];
    invalidate();
  });

  function selectionHandles(): Handle[] {
    if (!selectionBounds) return [];
    return handlesFor(selectionBox(bedRectToScreen(canvas.view, bed, selectionBounds)), rotatable);
  }

  /** Sizes the canvas buffer for its CSS size at the current display scaling. */
  function sizeBuffer(width: number, height: number) {
    pixelRatio = window.devicePixelRatio || 1;
    el.width = Math.max(1, Math.round(width * pixelRatio));
    el.height = Math.max(1, Math.round(height * pixelRatio));
  }

  function draw() {
    // `el` is unbound when the view closes (Trace or Depth Apply returns to Design); a frame
    // queued just before must not read the theme from a canvas that is gone.
    if (!ctx || !el) return;
    const { width, height } = canvas.size;
    // Display scaling changed (the window moved to another screen): size the buffer for it first.
    if ((window.devicePixelRatio || 1) !== pixelRatio) sizeBuffer(width, height);
    const dpr = pixelRatio;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const palette = readPalette(el);
    bedColor = palette.bed;
    drawBed(ctx, canvas.view, bed, palette, canvas.size, preferences.value.gridSpacingMm);

    const project = editor.project;
    const moves = editor.gcode?.moves ?? (editor.view === 'preview' ? preview.result?.moves : undefined);
    if (editor.view === 'preview' || editor.gcode) {
      if (moves) {
        const geometry = previewGeometry(moves);
        const colors = { burnLow: palette.signalSoft, burnHigh: palette.signal, travel: palette.beam };
        if (preview.scrub !== null && preview.steppingLayers) {
          // All layers at once: each layer drawn to the same share, with a head on each.
          const { ranges, heads } = layerProgress(preview.layerSpans, preview.scrub, preview.steps);
          drawPreviewRanges(ctx, geometry, ranges, canvas.view, bed, colors);
          for (const index of heads) {
            const at = headAt(moves, index);
            if (at) drawLaserHead(ctx, bedToScreen(canvas.view, bed, at), palette);
          }
        } else {
          const upTo = preview.scrub ?? moves.count;
          drawPreview(ctx, geometry, upTo, canvas.view, bed, colors);
          if (preview.scrub !== null) {
            const at = headAt(moves, upTo);
            if (at) drawLaserHead(ctx, bedToScreen(canvas.view, bed, at), palette);
          }
        }
      }
    } else if (project) {
      drawObjects(
        ctx,
        project,
        canvas.view,
        bed,
        (object, layer) => images.look(object, layer, project.assets[object.assetId]),
        palette,
        canvas.editingTextId,
      );
      if (canvas.layoutPreview.length) {
        ctx.save();
        ctx.globalAlpha = 0.45;
        drawObjects(
          ctx,
          { ...project, objects: canvas.layoutPreview },
          canvas.view,
          bed,
          (object, layer) => images.look(object, layer, project.assets[object.assetId]),
          palette,
          null,
        );
        ctx.restore();
      }
      const offset = machine.jobOffset;
      if (offset && (offset.x !== 0 || offset.y !== 0))
        drawJobGhost(ctx, project, offset, canvas.view, bed, palette);
      if (highlighted.size) drawObjectHighlight(ctx, project, highlighted, canvas.view, bed, palette);
      if (parts.length) {
        // The open Boolean's parts: dashed outlines, the picked ones solid.
        ctx.save();
        ctx.strokeStyle = palette.signal;
        for (const part of parts) {
          const picked = editor.partSelection.has(part.id);
          ctx.setLineDash(picked ? [] : [5, 4]);
          ctx.lineWidth = picked ? 1.6 : 1.1;
          ctx.globalAlpha = picked ? 1 : 0.8;
          ctx.stroke(screenPath(part, canvas.view, bed));
        }
        ctx.restore();
      }
      if (selectionBounds && editor.tool !== 'node') {
        const box = selectionBox(bedRectToScreen(canvas.view, bed, selectionBounds));
        drawSelection(ctx, box, selectionHandles(), palette);
      }
    }

    drawGuides(ctx, canvas.view, bed, guides, palette.signal);
    if (drag?.kind === 'marquee')
      drawDashedRect(ctx, normalizeRect(drag.start, drag.current), palette.beam, 0.08);
    if (drag?.kind === 'shape') {
      if (typeof drag.shape === 'string')
        drawShapeGhost(ctx, canvas.view, bed, drag.shape, drag.start, drag.current, palette.signal);
      else {
        // Library shapes preview with their real outline.
        const ghost = shapeObject(drag.shape, normalizeRect(drag.start, drag.current), '', '', bed);
        if (ghost) {
          ctx.strokeStyle = palette.signal;
          ctx.lineWidth = 1.4;
          ctx.stroke(screenPath(ghost, canvas.view, bed));
        }
      }
    }
    if (canvas.outlinePreview?.length) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = palette.signal;
      ctx.lineWidth = 1.5;
      ctx.stroke(screenPath({ paths: canvas.outlinePreview, transform: IDENTITY }, canvas.view, bed));
      ctx.restore();
    }
    if (canvas.measure)
      drawMeasure(ctx, canvas.view, bed, canvas.measure.from, canvas.measure.to, palette, system);
    if (designing && canvas.snapCursor && preferences.value.snapToGrid && PLACING.has(editor.tool))
      drawSnapMarker(ctx, bedToScreen(canvas.view, bed, canvas.snapCursor), palette.signal);

    const head = machine.headPosition;
    if (head && preview.scrub === null) drawLaserHead(ctx, bedToScreen(canvas.view, bed, head), palette);
    drawRulers(ctx, canvas.view, bed, palette, { width, height }, system);
  }

  // ---------------------------------------------------------------- input

  function local(event: { clientX: number; clientY: number }): Vec2 {
    const r = el.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  }

  function hitAt(screen: Vec2): SceneObject | null {
    if (!editor.project || !ctx) return null;
    const scoped = editor.groupScope
      ? { ...editor.project, objects: editor.project.objects.filter((o) => editor.inScope(o.id)) }
      : editor.project;
    return (
      hitObject(ctx, scoped, canvas.view, bed, screen) ??
      (editor.groupScope ? hitObject(ctx, editor.project, canvas.view, bed, screen) : null)
    );
  }

  /** Boxes a moved selection lines up with: the other visible objects and the bed. */
  function snapTargets(): Rect[] {
    const others = editor.partsOf
      ? openParts().filter((p) => !editor.partSelection.has(p.id))
      : (editor.project?.objects ?? []).filter((o) => o.visible && !editor.selection.has(o.id));
    const boxes = others.flatMap((o) => boundsOf([o]) ?? []);
    return [...boxes, { minX: 0, minY: 0, maxX: bed.width, maxY: bed.height }];
  }

  function originals(): Map<Id, Mat2D> {
    return new Map(selection.filter((o) => !o.locked).map((o) => [o.id, o.transform]));
  }

  function commitTransforms(source: Map<Id, Mat2D>, matrix: Mat2D) {
    const next = new Map<Id, Mat2D>();
    for (const [id, t] of source) next.set(id, multiply(matrix, t));
    if (editor.partsOf) commitPartTransforms(next, 'canvas-drag');
    else editor.commit((p) => setObjectTransforms(p, next), { coalesce: 'canvas-drag' });
  }

  function onpointerdown(event: PointerEvent) {
    el.focus({ preventScroll: true });
    const screen = local(event);
    const bedPoint = screenToBed(canvas.view, bed, screen);
    const panning =
      event.button === 1 || spaceHeld || editor.tool === 'pan' || (!designing && editor.tool !== 'measure');
    if (event.button !== 0 && event.button !== 1) return;
    el.setPointerCapture(event.pointerId);
    if (panning) {
      drag = {
        kind: 'pan',
        x: event.clientX,
        y: event.clientY,
        offsetX: canvas.view.offsetX,
        offsetY: canvas.view.offsetY,
      };
      return;
    }
    // Where a click with a drawing tool lands: on the grid while Snap to grid is on.
    const step = stepFor(event);
    const placed = snapPoint(bedPoint, step);
    if (editor.tool === 'pen') {
      // A click places a corner; a drag pulls out a curve handle. On the first node, it closes.
      const px = (node: PenNode | undefined) =>
        node ? Math.hypot(node.point.x - bedPoint.x, node.point.y - bedPoint.y) * canvas.view.zoom : Infinity;
      /** On the grid, a click that lands on a node's grid point is a click on that node. */
      const onGridAt = (node: PenNode | undefined) =>
        step > 0 && !!node && node.point.x === placed.x && node.point.y === placed.y;
      const first = pen.nodes[0];
      const last = pen.nodes.at(-1);
      const closing = canClose(pen.nodes) && (px(first) < 10 || onGridAt(first));
      // Pressing the last node again (the second click of a double-click, say) adds no duplicate.
      const again = !closing && (px(last) < HANDLE_MIN_PX || onGridAt(last));
      if (!closing && !again) pen.add(placed);
      pen.shaping = true;
      drag = {
        kind: 'pen',
        start: screen,
        target: closing ? 'first' : 'last',
        original: closing ? first : again ? last! : null,
        closing,
      };
      return;
    }
    if (editor.tool === 'node') {
      const hit = hitAt(screen);
      const editing = hit?.kind === 'vector' && !hit.locked && editor.selection.has(hit.id);
      if (hit?.kind === 'vector' && !hit.locked && !editing) {
        editor.select([hit.id], event.shiftKey ? 'toggle' : 'replace');
        nodeSelection.clear();
        return;
      }
      // Empty space or the shape being edited: drag a box to pick its nodes.
      drag = {
        kind: 'marquee',
        start: screen,
        current: screen,
        additive: event.shiftKey,
        nodes: { clearOnClick: !editing },
      };
      return;
    }
    if (editor.tool === 'measure') {
      canvas.measure = { from: bedPoint, to: bedPoint };
      drag = { kind: 'measure' };
      return;
    }
    if (editor.tool === 'rect' || editor.tool === 'ellipse' || editor.tool === 'shape') {
      const shape: DrawnShape = editor.tool === 'shape' ? { library: editor.shapeKind } : editor.tool;
      drag = { kind: 'shape', shape, start: placed, current: placed };
      return;
    }
    if (editor.tool === 'text') {
      // Keep the browser from focusing the canvas on mouse-down, which would steal the caret.
      event.preventDefault();
      el.releasePointerCapture(event.pointerId);
      canvas.editText(textOutlines.create(placed, bed), true);
      editor.tool = 'select';
      return;
    }
    const handle = hitHandle(screen, selectionHandles());
    if (handle && selectionBounds) {
      if (handle.id === 'rotate') {
        const center = {
          x: (selectionBounds.minX + selectionBounds.maxX) / 2,
          y: (selectionBounds.minY + selectionBounds.maxY) / 2,
        };
        drag = { kind: 'rotate', center, startAngle: angleAround(center, bedPoint), originals: originals() };
      } else {
        const id = handle.id as Exclude<HandleId, 'rotate'>;
        const edges = handlesFor(bedRectToScreen(canvas.view, bed, selectionBounds), false);
        const edge = (which: HandleId) => {
          const found = edges.find((h) => h.id === which)!;
          return screenToBed(canvas.view, bed, found);
        };
        drag = {
          kind: 'scale',
          handle: id,
          press: bedPoint,
          pivot: edge(oppositeHandle(id)),
          start: edge(id),
          originals: originals(),
        };
      }
      return;
    }
    if (editor.partsOf && editor.project && ctx) {
      // Parts open: a click picks a part (Shift adds), a drag moves it. A click off the result
      // and its parts closes them, and then works as usual.
      const open = openParts();
      const part = hitObject(ctx, { ...editor.project, objects: open }, canvas.view, bed, screen);
      if (part) {
        if (event.shiftKey) editor.selectParts([part.id], 'toggle');
        else if (!editor.partSelection.has(part.id)) editor.selectParts([part.id]);
        drag = {
          kind: 'move',
          start: bedPoint,
          originals: originals(),
          moved: false,
          box: selectionBounds,
          targets: snapTargets(),
        };
        return;
      }
      const owner = partsOwner();
      const area = boundsOf(owner ? [owner, ...open] : open);
      const inside =
        area &&
        bedPoint.x >= area.minX &&
        bedPoint.x <= area.maxX &&
        bedPoint.y >= area.minY &&
        bedPoint.y <= area.maxY;
      if (inside) {
        editor.selectParts([]);
        return;
      }
      leaveParts();
    }
    const hit = hitAt(screen);
    if (hit && !editor.inScope(hit.id)) {
      editor.exitGroup();
      return;
    }
    if (!hit && editor.groupScope && editor.project) {
      const ids = new Set(groupLeaves(editor.project, editor.groupScope));
      const bounds = boundsOf(editor.project.objects.filter((o) => ids.has(o.id)));
      if (
        !bounds ||
        bedPoint.x < bounds.minX ||
        bedPoint.x > bounds.maxX ||
        bedPoint.y < bounds.minY ||
        bedPoint.y > bounds.maxY
      ) {
        editor.exitGroup();
        return;
      }
    }
    // A reference photo is the background being traced: a drag across it boxes the lines over it
    // (it would otherwise slide out from under them), and a plain click selects it. Once selected,
    // it drags like anything else.
    if (hit && isReference(hit) && !editor.selection.has(hit.id)) {
      if (!event.shiftKey) editor.clearSelection();
      drag = { kind: 'marquee', start: screen, current: screen, additive: event.shiftKey, pick: hit.id };
      return;
    }
    if (hit) {
      if (event.shiftKey) editor.select([hit.id], 'toggle');
      else if (!editor.selection.has(hit.id)) editor.select([hit.id]);
      drag = {
        kind: 'move',
        start: bedPoint,
        originals: originals(),
        moved: false,
        box: selectionBounds,
        targets: snapTargets(),
      };
    } else {
      if (!event.shiftKey) editor.clearSelection();
      drag = { kind: 'marquee', start: screen, current: screen, additive: event.shiftKey };
    }
  }

  function onpointermove(event: PointerEvent) {
    const screen = local(event);
    const bedPoint = screenToBed(canvas.view, bed, screen);
    canvas.cursor = bedPoint;
    const d = drag;
    const step = stepFor(event);
    // While hovering or drawing a shape; a pen drag pulls out a curve handle, which stays free.
    canvas.snapCursor =
      step && designing && PLACING.has(editor.tool) && (!d || d.kind === 'shape')
        ? snapPoint(bedPoint, step)
        : null;
    if (!d) {
      hoverHandle =
        designing && editor.tool === 'select' ? (hitHandle(screen, selectionHandles())?.id ?? null) : null;
      return;
    }
    switch (d.kind) {
      case 'pan':
        canvas.view = {
          ...canvas.view,
          offsetX: d.offsetX + event.clientX - d.x,
          offsetY: d.offsetY + event.clientY - d.y,
        };
        break;
      case 'move': {
        let dx = bedPoint.x - d.start.x;
        let dy = bedPoint.y - d.start.y;
        if (event.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        if (!d.moved && Math.hypot(dx, dy) * canvas.view.zoom < 3) return;
        d.moved = true;
        // Alt moves freely; otherwise edges and centres snap to the other objects and the bed, or
        // with Snap to grid on, the anchor (the point X and Y show) lands on the grid.
        const snap =
          d.box && !event.altKey
            ? snapMove(
                translateRect(d.box, dx, dy),
                d.targets,
                SNAP_PX / canvas.view.zoom,
                { x: event.shiftKey && dx === 0, y: event.shiftKey && dy === 0 },
                step ? { step, anchor: editor.anchor } : undefined,
              )
            : null;
        guides = snap?.guides ?? [];
        dx += snap?.dx ?? 0;
        dy += snap?.dy ?? 0;
        commitTransforms(d.originals, translation(dx, dy));
        break;
      }
      case 'scale': {
        // The dragged edge moves as far as the pointer has and, with Snap to grid, lands on it.
        const moved = { x: d.start.x + bedPoint.x - d.press.x, y: d.start.y + bedPoint.y - d.press.y };
        const to = snapHandle(d.handle, d.pivot, moved, step);
        // Shift flips the selection's aspect setting for this drag.
        const keepAspect = editor.keepAspect !== event.shiftKey;
        commitTransforms(d.originals, scaleFromDrag(d.handle, d.pivot, d.start, to, keepAspect));
        break;
      }
      case 'rotate': {
        let delta = angleAround(d.center, bedPoint) - d.startAngle;
        if (event.shiftKey) delta = snapAngle(delta);
        commitTransforms(d.originals, rotationAbout(delta, d.center.x, d.center.y));
        break;
      }
      case 'marquee':
        drag = { ...d, current: screen };
        break;
      case 'shape': {
        const corner = snapPoint(bedPoint, step);
        drag = { ...d, current: event.shiftKey ? square(d.start, corner) : corner };
        break;
      }
      case 'pen': {
        // Back within a few pixels of where the drag began, the node is as it was before the
        // press: a corner when it was just placed, its old handle when it was pressed again.
        const far = Math.hypot(screen.x - d.start.x, screen.y - d.start.y) >= HANDLE_MIN_PX;
        const handle = far ? bedPoint : (d.original?.out ?? null);
        if (d.target === 'first') pen.shapeFirst(handle);
        else pen.shapeLast(handle);
        break;
      }
      case 'measure':
        if (canvas.measure) canvas.measure = { from: canvas.measure.from, to: bedPoint };
        break;
    }
  }

  function square(a: Vec2, b: Vec2): Vec2 {
    const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    return { x: a.x + Math.sign(b.x - a.x || 1) * s, y: a.y + Math.sign(b.y - a.y || 1) * s };
  }

  function onpointerup(event: PointerEvent) {
    const d = drag;
    drag = null;
    guides = [];
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    if (!d) return;
    if (d.kind === 'pen') {
      pen.shaping = false;
      if (d.closing) pen.finish(true);
      return;
    }
    if (d.kind === 'move' || d.kind === 'scale' || d.kind === 'rotate') editor.sealHistory();
    if (d.kind === 'marquee' && d.nodes) {
      const box = normalizeRect(d.start, d.current);
      if (box.maxX - box.minX < 3 && box.maxY - box.minY < 3) {
        // A click: off the shapes deselects as before; on the edited shape it drops the picks.
        if (d.additive) return;
        if (d.nodes.clearOnClick) editor.clearSelection();
        nodeSelection.clear();
        return;
      }
      const inside = (p: Vec2) => p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
      nodeSelection.pickMany(
        editableVectors(editor.project).flatMap((object) =>
          pathNodes(object.paths)
            .filter(
              (n) => !n.control && inside(bedToScreen(canvas.view, bed, apply(object.transform, n.point))),
            )
            .map((n) => ({ objectId: object.id, node: { path: n.path, index: n.index } })),
        ),
        d.additive,
      );
      return;
    }
    if (d.kind === 'marquee') {
      const box = normalizeRect(d.start, d.current);
      if (box.maxX - box.minX < 3 && box.maxY - box.minY < 3) {
        if (d.pick) editor.select([d.pick], d.additive ? 'toggle' : 'replace');
        return;
      }
      if (editor.project)
        editor.select(marqueeHits(editor.project, canvas.view, bed, box), d.additive ? 'add' : 'replace');
    }
    if (d.kind === 'shape') createShape(d.shape, normalizeRect(d.start, d.current));
  }

  function groupBreadcrumbs() {
    const groups = editor.project?.groups ?? [];
    const chain = [];
    let group = groups.find((g) => g.id === editor.groupScope);
    while (group) {
      chain.unshift(group);
      const id = group.id;
      group = groups.find((g) => g.children.includes(id));
    }
    return chain;
  }
  function ondblclick(event: MouseEvent) {
    if (!designing) return;
    if (editor.tool === 'pen') {
      // Ends the open path. Its second click added no node; a lone node left by it (after closing
      // a shape on its first node, say) goes. Never opens what is underneath, such as the
      // reference being traced, which would end the tracing.
      if (pen.nodes.length < 2) pen.cancel();
      else pen.finish();
      return;
    }
    // Only Select and Nodes open what was double-clicked; drawing tools keep drawing.
    if (editor.tool !== 'select' && editor.tool !== 'node') return;
    if (editor.partsOf) return;
    const hit = hitAt(local(event));
    if (hit && !editor.inScope(hit.id)) {
      editor.exitGroup();
      return;
    }
    if (hit) {
      const unit = editor.scopeUnit(hit.id);
      if (editor.project?.groups?.some((g) => g.id === unit)) {
        editor.enterGroup(unit);
        return;
      }
    }
    // A Boolean result opens its parts; the Nodes tool still edits its outline.
    if (editor.tool === 'select' && hasParts(hit) && editor.enterParts(hit.id)) return;
    if (hit?.kind === 'vector' && !hit.locked) {
      editor.select([hit.id]);
      editor.tool = 'node';
      return;
    }
    if (hit?.kind === 'text' && !hit.locked) {
      editor.select([hit.id]);
      if (!hit.pathLayout) canvas.editText(hit.id);
      return;
    }
    if (hit?.kind === 'image') editor.editImage(hit.id);
  }

  function createShape(shape: DrawnShape, r: Rect) {
    if (!shapeObject(shape, r, '', '', bed)) return;
    editor.addOnLayer('line', (layerId) => [shapeObject(shape, r, layerId, makeId(), bed)!]);
    // One shape per pick of the tool; back to Select so the new shape can be adjusted right away.
    editor.tool = 'select';
  }

  function onwheel(event: WheelEvent) {
    event.preventDefault();
    const screen = local(event);
    const mouseWheel =
      event.deltaMode !== 0 ||
      (event.deltaX === 0 && Math.abs(event.deltaY) >= 50 && Number.isInteger(event.deltaY));
    if (event.ctrlKey || event.metaKey || mouseWheel) {
      // A wheel notch zooms the same with or without Ctrl; the finer Ctrl rate is for trackpad
      // pinch, which reports small pixel deltas with ctrlKey set.
      const rate = event.deltaMode === 1 ? 0.05 : mouseWheel ? 0.002 : event.ctrlKey ? 0.01 : 0.002;
      const factor = Math.exp(-event.deltaY * rate);
      canvas.view = zoomAt(canvas.view, factor, screen);
    } else {
      canvas.view = {
        ...canvas.view,
        offsetX: canvas.view.offsetX - event.deltaX,
        offsetY: canvas.view.offsetY - event.deltaY,
      };
    }
  }

  const cursor = $derived(
    cursorFor({
      drag: drag?.kind ?? null,
      panning: spaceHeld || editor.tool === 'pan' || (!designing && editor.tool !== 'measure'),
      tool: editor.tool,
      handle: hoverHandle,
    }),
  );

  onMount(() => {
    ctx = el.getContext('2d');
    const resize = () => {
      const r = host.getBoundingClientRect();
      sizeBuffer(r.width, r.height);
      el.style.width = `${r.width}px`;
      el.style.height = `${r.height}px`;
      canvas.resize({ width: r.width, height: r.height }, bed);
      invalidate();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();
    // Display scaling can change while the canvas keeps its CSS size (the window dragged to another
    // screen, the system scale changed), which the ResizeObserver does not report. Redraw, and
    // draw() sizes the buffer for the new scale.
    let scaling: MediaQueryList | null = null;
    const watchScaling = () => {
      scaling?.removeEventListener('change', rescale);
      scaling = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      scaling.addEventListener('change', rescale);
    };
    const rescale = () => {
      invalidate();
      watchScaling();
    };
    watchScaling();
    const keydown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        if (!spaceHeld) spaceHeld = true;
        if (e.target === el || e.target === document.body) e.preventDefault();
      }
    };
    const keyup = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeld = false;
    };
    const theme = new MutationObserver(() => invalidate());
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const scheme = matchMedia('(prefers-color-scheme: light)');
    scheme.addEventListener('change', invalidate);
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    return () => {
      observer.disconnect();
      scaling?.removeEventListener('change', rescale);
      theme.disconnect();
      scheme.removeEventListener('change', invalidate);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      cancelAnimationFrame(frame);
      frame = 0;
      ctx = null;
    };
  });

  // Refit when the bed's size or origin actually changes. `bed` is a fresh object after every edit
  // (it is derived from the project), so key on its values, and leave canvas size out of it.
  const bedKey = $derived(`${bed.width}x${bed.height}:${bed.originCorner}`);
  $effect(() => {
    void bedKey;
    untrack(() => {
      canvas.fitted = false;
      if (canvas.size.width > 0) canvas.fit(bed);
    });
  });

  // Another tool or view closes the parts.
  $effect(() => {
    if (editor.partsOf && (editor.tool !== 'select' || !designing)) untrack(() => leaveParts());
  });

  $effect(() => {
    if (editor.project) images.prune(new Set(editor.project.objects.map((o) => o.id)));
  });

  /** Bed colour from the theme, for the in-place text editor's ink. */
  let bedColor = $state('#121417');

  const empty = $derived(designing && editor.project !== null && editor.project.objects.length === 0);
</script>

<div class="canvas-host" bind:this={host}>
  {#if editor.groupScope}
    <nav class="group-breadcrumb" aria-label="Group breadcrumbs">
      <button
        type="button"
        class="btn ghost"
        onclick={() => {
          editor.groupScope = null;
          editor.clearSelection();
        }}>Workspace</button
      >
      {#each groupBreadcrumbs() as group (group.id)}
        <span>›</span><button type="button" class="btn ghost" onclick={() => editor.enterGroup(group.id)}
          >{group.name}</button
        >
      {/each}
    </nav>
  {/if}
  {#if editor.partsOf && designing}
    {@const owner = partsOwner()}
    {#if owner}
      <nav class="parts-bar" aria-label="Boolean parts">
        <span class="parts-title">Parts of {owner.name}</span>
        <span class="parts-ops" role="group" aria-label="Operation">
          {#each OPERATIONS as op (op.id)}
            <button
              type="button"
              class="btn ghost"
              class:active={owner.boolean.operation === op.id}
              aria-pressed={owner.boolean.operation === op.id}
              onclick={() => setOperation(op.id)}>{op.label}</button
            >
          {/each}
        </span>
        <button
          type="button"
          class="btn ghost"
          title="Separate the parts back into their own shapes"
          onclick={releaseOpenParts}>Release</button
        >
        <button type="button" class="btn" onclick={leaveParts}>Done</button>
      </nav>
    {/if}
  {/if}
  <CanvasContextMenu
    disabled={!designing}
    oncontextmenu={(event) => {
      // Picked nodes stay picked, so the menu can join them.
      if (editor.tool === 'node' && nodeSelection.picked.length) return;
      const hit = hitAt(local(event));
      if (hit && !editor.selection.has(hit.id)) editor.select([hit.id]);
      else if (!hit) editor.clearSelection();
    }}
  >
    <canvas
      bind:this={el}
      tabindex="0"
      aria-label="Machine bed"
      style:cursor
      data-testid="bed-canvas"
      {onpointerdown}
      {onpointermove}
      {onpointerup}
      onpointercancel={onpointerup}
      onpointerleave={() => {
        canvas.cursor = null;
        canvas.snapCursor = null;
      }}
      {onwheel}
      {ondblclick}
    ></canvas>
  </CanvasContextMenu>

  {#if designing && selectionBounds && sizeBox && editor.tool === 'select' && !canvas.editingTextId}
    <div
      class="size-pill"
      role="group"
      aria-label="Selection dimensions in {unitName}"
      style:left={`${Math.max(90, Math.min(canvas.size.width - 90, (sizeBox.minX + sizeBox.maxX) / 2))}px`}
      style:top={`${Math.max(0, Math.min(canvas.size.height - 26, sizeBox.maxY + 8))}px`}
    >
      <input
        aria-label="Selection width in {unitName}"
        data-testid="canvas-size-width"
        type="text"
        inputmode="decimal"
        value={sizeText(selectionBounds.maxX - selectionBounds.minX)}
        disabled={!canResize || selectionBounds.maxX === selectionBounds.minX}
        onfocus={(e) => e.currentTarget.select()}
        onchange={(e) => editSize(e, 'width')}
        onkeydown={(e) => sizeKey(e, selectionBounds!.maxX - selectionBounds!.minX)}
      />
      <span>×</span>
      <input
        aria-label="Selection height in {unitName}"
        data-testid="canvas-size-height"
        type="text"
        inputmode="decimal"
        value={sizeText(selectionBounds.maxY - selectionBounds.minY)}
        disabled={!canResize || selectionBounds.maxY === selectionBounds.minY}
        onfocus={(e) => e.currentTarget.select()}
        onchange={(e) => editSize(e, 'height')}
        onkeydown={(e) => sizeKey(e, selectionBounds!.maxY - selectionBounds!.minY)}
      />
      <span>{lengthUnit(system)}</span>
    </div>
  {/if}

  <ErrorBoundary name="Node editor" compact><NodeEditor {bed} /><PenOverlay {bed} /></ErrorBoundary>
  <TextEditOverlay {bed} {bedColor} />
  <ErrorBoundary name="Bed warning" compact><BedWarning /></ErrorBoundary>

  {#if empty}
    <p class="empty" data-testid="empty-hint">Import art with the Image tool, or drop files here</p>
  {/if}

  <div class="zoom">
    <SnapControl />
    <span class="divider" aria-hidden="true"></span>
    <div class="zoom-group" role="group" aria-label="Zoom">
      <button type="button" class="icon-btn" aria-label="Zoom out" onclick={() => canvas.zoomBy(1 / 1.25)}
        ><Minus size={16} /></button
      >
      <span class="pct mono" data-testid="zoom-percent">{canvas.percent}%</span>
      <button type="button" class="icon-btn" aria-label="Zoom in" onclick={() => canvas.zoomBy(1.25)}
        ><Plus size={16} /></button
      >
      <button type="button" class="btn ghost small" onclick={() => canvas.fit(bed)}
        ><Maximize size={14} />Fit bed</button
      >
      <button
        type="button"
        class="btn ghost small"
        disabled={!selectionBounds}
        data-tip={selectionBounds ? 'Zoom to the selected items · Shift+2' : 'Select something to zoom to it'}
        data-testid="zoom-to-item"
        onclick={zoomToSelection}><ScanSearch size={14} />Zoom to item</button
      >
    </div>
  </div>
</div>

<style>
  .parts-bar {
    position: absolute;
    top: 8px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px 4px;
    background: var(--ol-bg);
    border: 1px solid var(--ol-border);
    width: max-content;
    max-width: calc(100% - 16px);
    flex-wrap: wrap;
  }
  .parts-title {
    padding: 0 6px;
    white-space: nowrap;
  }
  .parts-ops {
    display: flex;
    border-left: 1px solid var(--ol-border);
    border-right: 1px solid var(--ol-border);
    padding: 0 4px;
  }
  .parts-ops .active {
    color: var(--ol-signal);
    font-weight: 600;
  }
  .group-breadcrumb {
    position: absolute;
    top: 8px;
    left: 8px;
    z-index: 3;
    display: flex;
    align-items: center;
    background: var(--ol-bg);
    border: 1px solid var(--ol-border);
  }
  .canvas-host {
    position: relative;
    flex-grow: 1;
    min-height: 0;
    overflow: hidden;
  }

  canvas {
    display: block;
    touch-action: none;
    outline: none;
  }

  .size-pill {
    position: absolute;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 3px;
    padding: 2px 5px;
    border-radius: 5px;
    background: var(--ol-beam);
    color: var(--ol-bg);
    font: 500 11px var(--ol-font-mono);
    white-space: nowrap;
  }
  .size-pill input {
    width: 7ch;
    min-width: 0;
    padding: 1px 2px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: center;
    cursor: text;
  }
  .size-pill input:focus {
    background: var(--ol-bg);
    color: var(--ol-text);
    outline: 1px solid var(--ol-text);
  }
  .size-pill input:disabled {
    cursor: default;
  }

  .empty {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    margin: 0;
    color: var(--ol-text-dim);
    white-space: nowrap;
    pointer-events: none;
  }

  .zoom {
    position: absolute;
    right: 16px;
    bottom: 16px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border-radius: var(--ol-radius-md);
    background: var(--ol-surface);
    border: 1px solid var(--ol-border);
  }

  .zoom-group {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .divider {
    width: 1px;
    align-self: stretch;
    margin: 2px 2px;
    background: var(--ol-border);
  }

  .pct {
    font-size: var(--ol-fs-sm);
    font-weight: 500;
    padding: 0 6px;
    min-width: 48px;
    text-align: center;
  }
</style>
