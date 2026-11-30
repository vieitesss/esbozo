import { MIN_SIZE, seedForId, snapTargetId, elementsById } from '../scene.js';
import { serialiseFragment, unwrittenTextAlign } from '../scene.js';
import type { Element, ElementStyle, Point, Scene, SceneStyle, TextElement } from '../scene.js';
import { boxBetween } from './geometry.js';
import { freedEnds, isShaft } from './snap.js';
import type { DrawableType, ToolId } from './actions.js';

const DEFAULT_BOX = { width: 160, height: 100 };

const CLICK_SLOP = 4;

export type ElementTool = Exclude<ToolId, 'select'>;

type BoxTool = Exclude<ElementTool, 'text' | 'arrow' | 'line'>;

function drawsBox(tool: ElementTool): tool is BoxTool {
  return tool !== 'text' && tool !== 'arrow' && tool !== 'line';
}

function free(point: Point): Point {
  return { x: point.x, y: point.y };
}

function styleFrom(defaults: SceneStyle, type: Element['type']): ElementStyle {
  return {
    roughness: defaults.roughness,
    stroke: { ...defaults.stroke },
    fill: { ...defaults.fill },
    tone: defaults.tone,
    corners: defaults.corners,
    fontSize: defaults.fontSize,
    textAlign: defaults.textAlign ?? unwrittenTextAlign(type),
  };
}

export function drawn(
  tool: Exclude<ElementTool, 'text'>,
  from: Point,
  to: Point,
  id: string,
  defaults: SceneStyle,
): Element {
  const base = { id, seed: seedForId(id), ...styleFrom(defaults, tool) };
  if (!drawsBox(tool)) {
    return {
      ...base,
      type: tool,
      points: [free(from), free(to)],
      heads: { start: 'none', end: tool === 'arrow' ? 'arrow' : 'none' },
    };
  }
  const box = boxBetween(from, to);
  return {
    ...base,
    type: tool,
    x: box.x,
    y: box.y,
    width: Math.max(MIN_SIZE, box.width),
    height: Math.max(MIN_SIZE, box.height),
  };
}

export function drawnAtClick(
  tool: ElementTool,
  at: Point,
  id: string,
  defaults: SceneStyle,
): Element | null {
  if (!drawsBox(tool)) {
    return null;
  }
  return drawn(tool, at, { x: at.x + DEFAULT_BOX.width, y: at.y + DEFAULT_BOX.height }, id, defaults);
}

export function isClick(from: Point, to: Point): boolean {
  return Math.abs(to.x - from.x) < CLICK_SLOP && Math.abs(to.y - from.y) < CLICK_SLOP;
}

export function newText(
  at: Point,
  content: string,
  id: string,
  defaults: SceneStyle,
): TextElement {
  return {
    id,
    type: 'text',
    x: at.x,
    y: at.y,
    content,
    seed: seedForId(id),
    ...styleFrom(defaults, 'text'),
  };
}

/**
 * The first id of a kind that this Scene does not use: `rectangle-1`,
 * `rectangle-2`, and so on. Element ids only have to be stable and unique, and
 * a readable one makes a Scene easier to hand-edit.
 */
export function freshId(type: DrawableType, taken: ReadonlySet<string>): string {
  for (let count = 1; ; count += 1) {
    const id = `${type}-${count}`;
    if (!taken.has(id)) {
      return id;
    }
  }
}

export function idsOf(elements: readonly Element[]): Set<string> {
  return new Set(elements.map((element) => element.id));
}

export function copies(
  elements: readonly Element[],
  taken: ReadonlySet<string>,
  offset: Point,
): Element[] {
  const renamed = new Map<string, string>();
  const used = new Set([...taken, ...elements.map((element) => element.id)]);
  for (const element of elements) {
    const id = freshId(element.type, used);
    used.add(id);
    renamed.set(element.id, id);
  }
  return elements.map((element) => {
    const id = renamed.get(element.id)!;
    if (element.type === 'arrow' || element.type === 'line') {
      // Every point moves: the two ends, and each bend the shaft turns at.
      const points = element.points.map((point) => movedPoint(point, renamed, offset));
      return {
        ...element,
        id,
        seed: seedForId(id),
        points: points as [Point, Point, ...Point[]],
      };
    }
    return {
      ...element,
      id,
      seed: seedForId(id),
      x: element.x + offset.x,
      y: element.y + offset.y,
    };
  });
}

function movedPoint(point: Point, renamed: ReadonlyMap<string, string>, offset: Point): Point {
  const target = snapTargetId(point);
  const snap = target === null ? undefined : renamed.get(target);
  const anchor = snap !== undefined && point.anchor !== undefined ? { anchor: point.anchor } : {};
  return {
    x: point.x + offset.x,
    y: point.y + offset.y,
    ...(snap === undefined ? (point.snap === false ? { snap: false } : {}) : { snap }),
    ...anchor,
    ...(point.corner === undefined ? {} : { corner: point.corner }),
  };
}

/**
 * The Scene fragment a copy of these Elements carries, as Copy writes it and
 * Paste and Duplicate read it: an end Snapped to an Element the copy does not
 * carry holds the point it draws now, so the copy looks like the original and
 * moves only by its own landing, while a Snap to an Element the copy does carry
 * is kept and follows that Element's copy.
 */
export function fragmentOf(scene: Scene, elements: readonly Element[]): string {
  return serialiseFragment(scene, freedOutside(scene, elements));
}

function freedOutside(scene: Scene, elements: readonly Element[]): Element[] {
  const carried = new Set(elements.map((element) => element.id));
  const byId = elementsById(scene.elements);
  for (const element of elements) {
    byId.set(element.id, element);
  }
  return elements.map((element) =>
    isShaft(element) ? freedEnds(element, (_end, target) => !carried.has(target), byId) : element,
  );
}

/**
 * The Elements the ids name, in the list's own order. The caller says which list
 * it means: the Scene's committed Elements for an edit that rewrites the Scene,
 * and what the page shows for an edit that reads a drag in flight.
 */
export function selectedFrom(elements: readonly Element[], ids: readonly string[]): Element[] {
  const chosen = new Set(ids);
  return elements.filter((element) => chosen.has(element.id));
}

export function replaced(
  elements: readonly Element[],
  ids: ReadonlySet<string>,
  changed: (element: Element) => Element,
): Element[] {
  return elements.map((element) => (ids.has(element.id) ? changed(element) : element));
}

/**
 * The Scene without the given Elements. A Snap whose target is removed is
 * dropped, and its end stays where it was drawn: a Scene that names a missing
 * target would not parse when it is reopened, and an end that jumped back to
 * the point it was attached from would move on the page as the target vanishes.
 * Every bend between the two ends is kept where the Scene put it.
 */
export function without(elements: readonly Element[], removed: ReadonlySet<string>): Element[] {
  const byId = elementsById(elements);
  return elements
    .filter((element) => !removed.has(element.id))
    .map((element) =>
      isShaft(element) ? freedEnds(element, (_end, target) => removed.has(target), byId) : element,
    );
}
