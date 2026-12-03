/**
 * What Frame sends: the whole job or just the selected objects, traced as the box around them or
 * as their outline (the convex hull, like a rubber band around the parts). Pure, so it is tested
 * without a machine.
 */
import { areaWarning, type MoveList, type Rect } from 'libopenlaser/cam';
import { apply, boundsOfPoints, convexHull, flattenPaths, type Vec2 } from 'libopenlaser/geometry';
import { buildFrameGcode, buildOutlineFrameGcode } from 'libopenlaser/machine';
import { burnsInJob, isReference } from 'libopenlaser/project';
import type { Id, MachineProfile, Project, SceneObject, YAxisMapping } from 'libopenlaser/project';
import type { FrameShape } from '$lib/storage/preferences';

/** The compiled job, as Preview hands it to Frame and Start. */
export interface FrameJob {
  bounds: Rect | null;
  moves: MoveList;
  /** Where the design sits relative to the bed while the job runs. */
  offset: Vec2;
  yAxis: YAxisMapping | null;
}

export interface FrameSelection {
  project: Project;
  ids: ReadonlySet<Id>;
}

export type FramePlan =
  | {
      lines: string[];
      /** True when the frame covers the whole job, so the pre-flight can say it was framed. */
      wholeJob: boolean;
    }
  | { error: string };

/**
 * The frame G-code for the job, or for the selected objects as they will burn in it. A frame that
 * would leave the work area (`area`, the bed unless an accessory brings its own) is refused: it
 * would drive the head into the machine's frame.
 */
export function planFrame(
  job: FrameJob,
  profile: MachineProfile,
  shape: FrameShape,
  selection: FrameSelection | null,
  area: { width: number; height: number } = { width: profile.bedWidth, height: profile.bedHeight },
): FramePlan {
  if (!job.bounds) return { error: 'Nothing to frame yet.' };
  if (selection) {
    const coords = selectionCoords(selection.project, selection.ids, job.offset);
    if (!coords.length) {
      const picked = selection.project.objects.filter((o) => selection.ids.has(o.id));
      if (picked.length && picked.every(isReference))
        return {
          error: 'Reference images never burn. Select the art traced from it, or frame the whole job.',
        };
      return { error: 'Nothing selected burns. Turn on output for its layer, or frame the whole job.' };
    }
    const outside = offBed(boundsOfPoints(pairs(coords)), area);
    if (outside) return { error: outside };
    return { lines: frameLines(coords, shape, profile, job.yAxis), wholeJob: false };
  }
  // The outline is the hull of what burns, so it stays inside the job's box.
  const outside = offBed(job.bounds, area);
  if (outside) return { error: outside };
  if (shape === 'outline') {
    const { coords, power, rapid, count } = job.moves;
    const hull = convexHull(coords.subarray(0, count * 4), (pair) => {
      const move = pair >> 1;
      return rapid[move] === 0 && power[move] > 0;
    });
    if (hull.length >= 3) return { lines: buildOutlineFrameGcode(hull, profile, job.yAxis), wholeJob: true };
  }
  return { lines: buildFrameGcode(job.bounds, profile, job.yAxis), wholeJob: true };
}

function frameLines(
  coords: number[],
  shape: FrameShape,
  profile: MachineProfile,
  yAxis: YAxisMapping | null,
): string[] {
  if (shape === 'outline') {
    const hull = convexHull(coords);
    if (hull.length >= 3) return buildOutlineFrameGcode(hull, profile, yAxis);
  }
  return buildFrameGcode(boundsOfPoints(pairs(coords))!, profile, yAxis);
}

function pairs(coords: number[]): Vec2[] {
  const points: Vec2[] = [];
  for (let i = 0; i < coords.length; i += 2) points.push({ x: coords[i], y: coords[i + 1] });
  return points;
}

/** Why a frame around `box` cannot run, or null when it stays on the bed. */
function offBed(box: Rect | null, area: { width: number; height: number }): string | null {
  const warning = areaWarning(box, area, 'The frame goes');
  return warning && `${warning.message} Move the design onto the bed, then frame again.`;
}

/**
 * Bed points (interleaved x,y) of the selected objects that burn, moved by the job's offset so they
 * land where the job puts them. Vector and text objects give their flattened outlines, images their
 * four corners. Hidden objects, reference images and objects on layers with output off are left
 * out, as in the job.
 */
export function selectionCoords(project: Project, ids: ReadonlySet<Id>, offset: Vec2): number[] {
  const output = new Set(project.layers.filter((l) => l.output).map((l) => l.id));
  const coords: number[] = [];
  for (const object of project.objects) {
    if (!ids.has(object.id) || !burnsInJob(object) || !output.has(object.layerId)) continue;
    for (const p of objectPoints(object)) coords.push(p.x + offset.x, p.y + offset.y);
  }
  return coords;
}

function objectPoints(object: SceneObject): Vec2[] {
  switch (object.kind) {
    case 'vector':
    case 'text':
      return flattenPaths(object.paths, object.transform).flatMap((polyline) => polyline.points);
    case 'image':
      return [
        { x: 0, y: 0 },
        { x: object.width, y: 0 },
        { x: object.width, y: object.height },
        { x: 0, y: object.height },
      ].map((corner) => apply(object.transform, corner));
  }
}
