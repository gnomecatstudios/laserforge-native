/** The nodes picked in the node editor, so Delete removes them rather than the whole object. */
import {
  removeObjects,
  updateObject,
  type PathData,
  type Project,
  type VectorObject,
} from 'libopenlaser/project';
import { toast } from '$lib/ui/toasts.svelte';
import { editor } from './editor.svelte';
import {
  anchorCount,
  anchorPoint,
  anchorsAt,
  deleteNodes,
  joinNodes,
  pathNodes,
  segmentSkipped,
  segmentsBetweenPicks,
  setSkipped,
  simplifyNodes,
  type NodeRef,
  type SegmentRef,
} from '../canvas/node-edit';

export interface PickedNode {
  objectId: string;
  node: NodeRef;
}

/** Selected, unlocked, visible vectors on visible layers: the ones the node tool edits. */
export function editableVectors(project: Project | null): VectorObject[] {
  if (!project || editor.tool !== 'node' || editor.view !== 'design') return [];
  return project.objects.filter(
    (o): o is VectorObject =>
      o.kind === 'vector' &&
      !o.locked &&
      o.visible &&
      editor.selection.has(o.id) &&
      project.layers.some((l) => l.id === o.layerId && l.visible),
  );
}

const same = (a: PickedNode, b: PickedNode) =>
  a.objectId === b.objectId &&
  a.node.path === b.node.path &&
  a.node.index === b.node.index &&
  a.node.control === b.node.control;

class NodeSelection {
  /** Picked anchors. Curve handles can be dragged but never picked. */
  picked = $state<PickedNode[]>([]);

  is(objectId: string, node: NodeRef): boolean {
    return this.picked.some((p) => same(p, { objectId, node }));
  }

  /** Pick one anchor: replace the picks, add to them, or toggle it in or out. */
  pick(objectId: string, node: NodeRef, mode: 'replace' | 'add' | 'toggle' = 'replace') {
    if (node.control) return;
    const entry = { objectId, node: { path: node.path, index: node.index } };
    if (mode === 'replace') this.picked = [entry];
    else if (this.is(objectId, node)) {
      if (mode === 'toggle') this.picked = this.picked.filter((p) => !same(p, entry));
    } else this.picked = [...this.picked, entry];
  }

  /** Pick several anchors at once, as from a box drag. */
  pickMany(entries: PickedNode[], additive: boolean) {
    const anchors = entries.filter((e) => !e.node.control);
    const base = additive ? this.picked : [];
    this.picked = [...base, ...anchors.filter((e) => !base.some((p) => same(p, e)))];
  }

  clear() {
    if (this.picked.length) this.picked = [];
  }

  /** Picked anchors that still exist on an object the node tool is editing, grouped by object. */
  targets(): { object: VectorObject; nodes: NodeRef[] }[] {
    const objects = editableVectors(editor.project);
    return objects
      .map((object) => {
        const anchors = pathNodes(object.paths).filter((n) => !n.control);
        const nodes = this.picked
          .filter((p) => p.objectId === object.id)
          .map((p) => p.node)
          .filter((node) => anchors.some((n) => n.path === node.path && n.index === node.index));
        return { object, nodes };
      })
      .filter((t) => t.nodes.length);
  }

  /** Delete one anchor (Alt+click); returns false when nothing could be removed. */
  remove(object: VectorObject, node: NodeRef): boolean {
    return this.removeAll([{ object, nodes: [node] }]);
  }

  /**
   * Delete anchors in one undo step. A path left with fewer than two anchors goes entirely, and an
   * object left with no paths goes too. Returns false when nothing could be removed.
   */
  removeAll(targets: { object: VectorObject; nodes: NodeRef[] }[]): boolean {
    const changes = new Map<string, VectorObject['paths']>();
    for (const { object, nodes } of targets) {
      const paths = deleteNodes(object.paths, nodes);
      if (paths !== object.paths) changes.set(object.id, paths);
    }
    if (!changes.size) return false;
    const emptied = new Set([...changes].filter(([, paths]) => !paths.length).map(([id]) => id));
    editor.sealHistory();
    editor.commit((p) => {
      let next = p;
      for (const [id, paths] of changes)
        if (paths.length) next = updateObject(next, id, { paths, shape: undefined });
      return emptied.size ? removeObjects(next, emptied) : next;
    });
    editor.sealHistory();
    this.picked = [];
    return true;
  }

  removeSelected(): boolean {
    return this.removeAll(this.targets());
  }

  /** Why the picked nodes can't be joined, or null when two nodes of one shape are picked. */
  joinIssue(): string | null {
    const targets = this.targets();
    if (targets.reduce((count, t) => count + t.nodes.length, 0) !== 2)
      return 'Pick two nodes to join: click one, then Shift+click the other.';
    if (targets.length !== 1) return 'Pick two nodes on the same shape to join them.';
    return null;
  }

  /**
   * Join the two picked nodes with a straight line, or merge them if they sit on the same spot,
   * in one undo step (see `joinNodes`). The joined spots stay picked, every copy of them, so a
   * drag moves the join as one. Returns why nothing was joined, or null.
   */
  join(): string | null {
    const issue = this.joinIssue();
    if (issue) return issue;
    const [{ object, nodes }] = this.targets();
    const [a, b] = nodes;
    const paths = joinNodes(object.paths, a, b);
    if (paths === object.paths) return 'Those nodes are already joined.';
    const spots = [anchorPoint(object.paths, a)!, anchorPoint(object.paths, b)!];
    editor.sealHistory();
    editor.commit((p) => updateObject(p, object.id, { paths, shape: undefined }));
    editor.sealHistory();
    this.picked = anchorsAt(paths, spots).map((node) => ({ objectId: object.id, node }));
    return null;
  }

  /** The segments between the picked nodes of each object (see `segmentsBetweenPicks`). */
  private skipTargets(): { object: VectorObject; refs: SegmentRef[] }[] {
    return this.targets()
      .map(({ object, nodes }) => ({
        object,
        refs: segmentsBetweenPicks(object.paths, nodes, object.transform),
      }))
      .filter((t) => t.refs.length);
  }

  /**
   * What D does with the picked nodes: `issue` says why it can do nothing, and `burn` is true
   * when every line between them is skipped already, so D burns it again.
   */
  skipState(): { issue: string | null; burn: boolean } {
    if (this.targets().reduce((count, t) => count + t.nodes.length, 0) < 2)
      return {
        issue: 'Pick two nodes to skip the line between them: click one, then Shift+click the other.',
        burn: false,
      };
    const targets = this.skipTargets();
    if (!targets.length)
      return {
        issue: 'Pick two nodes on the same line, or nodes next to each other, to skip the line between them.',
        burn: false,
      };
    const burn = targets.every(({ object, refs }) => refs.every((r) => segmentSkipped(object.paths, r)));
    return { issue: null, burn };
  }

  /**
   * The laser skips the line between the picked nodes, or burns it again when all of it is
   * skipped already, in one undo step (see `setSkipped`). The line stays in the design, drawn
   * dashed, and the nodes stay picked, so D again undoes it. Returns why nothing changed, or null.
   */
  toggleSkip(): string | null {
    const { issue, burn } = this.skipState();
    if (issue) return issue;
    const changes = new Map<string, VectorObject['paths']>();
    for (const { object, refs } of this.skipTargets()) {
      const paths = setSkipped(object.paths, refs, !burn);
      if (paths !== object.paths) changes.set(object.id, paths);
    }
    if (!changes.size) return null;
    editor.sealHistory();
    editor.commit((p) => {
      let next = p;
      for (const [id, paths] of changes) next = updateObject(next, id, { paths, shape: undefined });
      return next;
    });
    editor.sealHistory();
    return null;
  }

  /**
   * The picked nodes simplified within `tolerance` mm (see `simplifyNodes`), without changing
   * anything: each object with picked nodes, its paths after, and how many of its anchors go.
   */
  simplified(
    tolerance: number,
  ): { object: VectorObject; nodes: NodeRef[]; paths: PathData[]; removed: number }[] {
    return this.targets().map(({ object, nodes }) => {
      const paths = simplifyNodes(object.paths, nodes, tolerance, object.transform);
      const anchors = (list: PathData[]) => list.reduce((sum, p) => sum + anchorCount(p), 0);
      return { object, nodes, paths, removed: anchors(object.paths) - anchors(paths) };
    });
  }

  /**
   * Simplify the picked nodes within `tolerance` mm in one undo step, leaving every other node
   * where it is. The picked nodes that stay are still picked, so the next try picks up from there.
   * Returns how many nodes went.
   */
  simplify(tolerance: number): number {
    const results = this.simplified(tolerance).filter((r) => r.paths !== r.object.paths);
    if (!results.length) return 0;
    editor.sealHistory();
    editor.commit((p) => {
      let next = p;
      for (const { object, paths } of results)
        next = updateObject(next, object.id, { paths, shape: undefined });
      return next;
    });
    editor.sealHistory();
    const changed = new Set(results.map((r) => r.object.id));
    this.picked = [
      ...this.picked.filter((p) => !changed.has(p.objectId)),
      ...results.flatMap(({ object, nodes, paths }) =>
        anchorsAt(
          paths,
          nodes.map((node) => anchorPoint(object.paths, node)!),
        ).map((node) => ({ objectId: object.id, node })),
      ),
    ];
    return results.reduce((sum, r) => sum + r.removed, 0);
  }
}

export const nodeSelection = new NodeSelection();

/** Join the picked nodes (J), saying why when they can't be. */
export function joinPickedNodes(): void {
  const issue = nodeSelection.join();
  if (issue) toast.info(issue);
}

/** Skip the line between the picked nodes, or burn it again (D), saying why when there is none. */
export function toggleSkipPickedSegments(): void {
  const issue = nodeSelection.toggleSkip();
  if (issue) toast.info(issue);
}
