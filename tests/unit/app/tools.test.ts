import { describe, expect, it } from 'vitest';
import { createProject, rectanglePath } from 'libopenlaser/project';
import { cursorFor, marqueeHits, shapeObject } from '$app/canvas/tools';

describe('canvas tools', () => {
  it('builds shapes at the drag rectangle and ignores tiny clicks', () => {
    const rect = shapeObject('rect', { minX: 10, minY: 20, maxX: 40, maxY: 30 }, 'l', 'o')!;
    expect(rect.transform).toEqual([1, 0, 0, 1, 10, 20]);
    expect(rect.name).toBe('Rectangle');
    expect(shapeObject('ellipse', { minX: 0, minY: 0, maxX: 0.2, maxY: 5 }, 'l', 'o')).toBeNull();
  });

  it('picks cursors', () => {
    expect(cursorFor({ drag: 'pan', panning: true, tool: 'select', handle: null })).toBe('grabbing');
    expect(cursorFor({ drag: null, panning: false, tool: 'rect', handle: null })).toBe('crosshair');
    expect(cursorFor({ drag: null, panning: false, tool: 'select', handle: 'ne' })).toBe('nesw-resize');
    expect(cursorFor({ drag: 'move', panning: false, tool: 'select', handle: null })).toBe('move');
  });

  it('leaves reference images out of a box selection: they are the background it is drawn over', () => {
    const project = createProject();
    const base = { layerId: 'l', locked: false, visible: true, transform: [1, 0, 0, 1, 0, 0] as const };
    project.objects.push(
      {
        ...base,
        id: 'photo',
        name: 'photo',
        kind: 'image',
        assetId: 'a',
        width: 100,
        height: 100,
        transform: [1, 0, 0, 1, 0, 0],
        reference: { opacity: 0.5 },
      },
      {
        ...base,
        id: 'line',
        name: 'line',
        kind: 'vector',
        paths: [rectanglePath(10, 10)],
        transform: [1, 0, 0, 1, 40, 40],
      },
    );
    const view = { zoom: 1, offsetX: 0, offsetY: 0 };
    const bed = { width: 400, height: 400, originCorner: 'tl' as const };
    expect(marqueeHits(project, view, bed, { minX: 0, minY: 0, maxX: 200, maxY: 200 })).toEqual(['line']);
    const untagged = { ...project, objects: project.objects.map((o) => ({ ...o, reference: undefined })) };
    expect(marqueeHits(untagged, view, bed, { minX: 0, minY: 0, maxX: 200, maxY: 200 })).toEqual([
      'photo',
      'line',
    ]);
  });
});
