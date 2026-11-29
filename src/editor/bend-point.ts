import type { ArrowOrLineElement, Corner, Point, Scene } from '../scene.js';
import { snapTargetId } from '../scene.js';
import { drawnGeometry } from '../renderer.js';
import type { DrawnGeometry } from '../renderer.js';
import { toScreen } from './geometry.js';
import type { View } from './geometry.js';
import { isShaft, withPoint } from './snap.js';

/**
 * One bend point of a Shaft, as the selection holds it: the arrow or line it is
 * a point of, and which point of it. A point is never held by its index alone,
 * because a Scene that loses one point renumbers the ones after it.
 */
export interface Bend {
  readonly id: string;
  readonly index: number;
}

export type ShaftOf = (id: string) => ArrowOrLineElement | null;

export function sameBend(
  one: Bend | null | undefined,
  other: Bend | null | undefined,
): boolean {
  return (
    one !== null &&
    one !== undefined &&
    other !== null &&
    other !== undefined &&
    one.id === other.id &&
    one.index === other.index
  );
}

export interface PressedBend {
  readonly shaft: ArrowOrLineElement;
  readonly bend: Bend;
}

export function shaftIn(scene: Scene, id: string): ArrowOrLineElement | null {
  const element = scene.elements.find((candidate) => candidate.id === id);
  return element !== undefined && isShaft(element) ? element : null;
}

/**
 * The one bend point the selection holds, and the lifetime it has. A press picks
 * it; a change of the selection, a removal, another Scene and a page that may
 * only read let it go; and the delete press that spends it leaves a held key
 * nothing to do, so the key does not walk on from the point to the shaft behind
 * it. Every one of those is decided here, so no index outlives the point it named.
 */
export class PickedBend {
  #held: Bend | null = null;
  #spent = false;

  get bend(): Bend | null {
    return this.#held;
  }

  pick(bend: Bend | null): void {
    this.#held = bend;
  }

  letGo(): void {
    this.#held = null;
  }

  /**
   * Whether this delete press runs: a held key whose press is already spent runs
   * nothing, so it does not go on to the shaft the point is a part of. Only a new
   * press of a delete key is one, so a key pressed inside the hold is not.
   */
  pressDelete(repeated: boolean): boolean {
    if (repeated && this.#spent) {
      return false;
    }
    this.#spent = false;
    return true;
  }

  /**
   * The point this delete press removes, spending the press whether the point may
   * go or not: the shaft behind it answers only to a press of its own. A press
   * that finds no point spends nothing, so a held key stays spent even when a
   * palette Delete runs inside its hold.
   */
  spend(): Bend | null {
    if (this.#held !== null) {
      this.#spent = true;
    }
    return this.#held;
  }
}

export function withBend(
  element: ArrowOrLineElement,
  index: number,
  point: Point,
): ArrowOrLineElement {
  const corner = element.points[index]?.corner;
  const stored: Point = {
    x: Math.round(point.x),
    y: Math.round(point.y),
    ...(corner === undefined ? {} : { corner }),
  };
  return withPoint(element, index, stored);
}

export function withInsertedBend(
  element: ArrowOrLineElement,
  index: number,
  point: Point,
): ArrowOrLineElement {
  const points = [...element.points];
  points.splice(index, 0, { x: Math.round(point.x), y: Math.round(point.y) });
  return { ...element, points: points as ArrowOrLineElement['points'] };
}

/**
 * Whether the bend at an interior index may go: the one rule a removal keeps,
 * asked by the editor before it removes a point and by the point menu before it
 * offers the row, so a point the menu shows as disabled is exactly a point the
 * key cannot remove. A removal that would leave a two-point shaft with both ends
 * Snapped to one Element takes nothing, because the Scene has no such shaft: two
 * ends on one outline have no direction to aim along, and the point between them
 * is what gave it one. Only a three-point Shaft can become that two-point loop,
 * so the count and the two ends are the whole rule. An end written
 * `"snap": false` follows nothing, so it is the free end an Element id is not.
 */
export function mayRemove(shaft: ArrowOrLineElement): boolean {
  const points = shaft.points;
  const start = points[0]!;
  const end = points[points.length - 1]!;
  const target = snapTargetId(start);
  return !(points.length === 3 && target !== null && target === snapTargetId(end));
}

/** Only a point `mayRemove` allows goes, so the caller asks that first. */
export function withoutBend(element: ArrowOrLineElement, index: number): ArrowOrLineElement {
  const points = [...element.points];
  points.splice(index, 1);
  return { ...element, points: points as ArrowOrLineElement['points'] };
}

export function cornerAt(shaft: ArrowOrLineElement, index: number): Corner | null {
  return bendPoints(shaft).find((bend) => bend.index === index)?.corner ?? null;
}

export function withCorner(
  element: ArrowOrLineElement,
  index: number,
  corner: Corner,
): ArrowOrLineElement {
  if (!isBendPoint(element.points.length, index)) {
    return element;
  }
  const points = element.points.map((point, at) =>
    at === index
      ? {
          x: point.x,
          y: point.y,
          ...(point.snap === undefined ? {} : { snap: point.snap }),
          ...(corner === element.corners ? {} : { corner }),
        }
      : point,
  );
  return { ...element, points: points as ArrowOrLineElement['points'] };
}

export function withShaftCorners(
  element: ArrowOrLineElement,
  corner: Corner,
): ArrowOrLineElement {
  const points = element.points.map((point) => {
    if (point.corner === undefined) {
      return point;
    }
    const kept = { ...point };
    delete kept.corner;
    return kept;
  });
  return { ...element, corners: corner, points: points as ArrowOrLineElement['points'] };
}

export interface BendPoint {
  readonly index: number;
  readonly at: Point;
  readonly corner: Corner;
}

function isBendPoint(count: number, index: number): boolean {
  return Number.isInteger(index) && index >= 1 && index <= count - 2;
}

function bendPoints(shaft: ArrowOrLineElement): readonly BendPoint[] {
  return drawnGeometry(shaft).bends;
}

export function shaftCorner(shaft: ArrowOrLineElement): Corner | null {
  const bends = bendPoints(shaft);
  const first = bends[0];
  if (first === undefined) {
    return shaft.corners;
  }
  return bends.every((bend) => bend.corner === first.corner) ? first.corner : null;
}

export interface MarkedDot {
  readonly index: number;
  readonly at: Point;
}

/**
 * The dots a lone Shaft shows, in the Scene's own coordinates: one halfway along
 * every segment of its drawn ink, and none at all on a page that may not change
 * the Scene, because a mark that promises a bend out of the ink is a promise
 * only a page that can change the Scene keeps. A dot that would land on a
 * handle is left off rather than drawn where a press could never take it, so a
 * dot's middle stays `clearance` away from the ends and from every bend point.
 *
 * That clearance is a distance on the page — a handle's and a dot's own pixels —
 * so the places are compared as the page projects them and never in Scene units:
 * dividing the cutoff by the zoom is equal in real arithmetic and not in floating
 * point, and a dot at the cutoff would come and go on an ulp.
 */
export function bendDots(
  drawn: DrawnGeometry,
  page: { readonly writable: boolean; readonly view: View; readonly clearance: number },
): MarkedDot[] {
  const ends = drawn.ends;
  if (!page.writable || ends === null) {
    return [];
  }
  const handles = [ends[0], ends[1], ...drawn.bends.map((bend) => bend.at)].map((handle) =>
    toScreen(page.view, handle),
  );
  return drawn.dots.filter((dot) => {
    const at = toScreen(page.view, dot.at);
    return handles.every((handle) => apart(handle, at) >= page.clearance);
  });
}

export function dotAt(drawn: DrawnGeometry, index: number): Point | null {
  return drawn.dots.find((dot) => dot.index === index)?.at ?? null;
}

function apart(one: Point, other: Point): number {
  return Math.hypot(one.x - other.x, one.y - other.y);
}

export function nameBendHandle(node: Element, shaft: string, index: number): void {
  node.setAttribute('data-handle', 'bend');
  node.setAttribute('data-point', String(index));
  node.setAttribute('data-element', shaft);
}

export function nameDot(node: Element, shaft: string, index: number): void {
  node.setAttribute('data-dot', 'bend');
  node.setAttribute('data-point', String(index));
  node.setAttribute('data-element', shaft);
}

export function bendFromHandle(target: EventTarget | null, shaftOf: ShaftOf): PressedBend | null {
  return bendMarked(markAt(target, '[data-handle="bend"]'), shaftOf, false);
}

export function bendFromDot(target: EventTarget | null, shaftOf: ShaftOf): PressedBend | null {
  return bendMarked(markAt(target, '[data-dot]'), shaftOf, true);
}

function markAt(target: EventTarget | null, mark: string): Element | null {
  return target instanceof Element ? target.closest(mark) : null;
}

function bendMarked(mark: Element | null, shaftOf: ShaftOf, pulled: boolean): PressedBend | null {
  if (mark === null) {
    return null;
  }
  const id = mark.getAttribute('data-element');
  const shaft = id === null ? null : shaftOf(id);
  if (shaft === null) {
    return null;
  }
  const point = mark.getAttribute('data-point');
  const index = point === null ? Number.NaN : Number(point);
  const count = shaft.points.length + (pulled ? 1 : 0);
  return isBendPoint(count, index) ? { shaft, bend: { id: shaft.id, index } } : null;
}
