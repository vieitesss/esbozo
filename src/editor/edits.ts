import { drawnGeometry } from '../renderer.js';
import { canonicalElement, parseFragment, elementsById } from '../scene.js';
import type { ArrowOrLineElement, Corner, Element as SceneElement, Scene } from '../scene.js';
import type { Layout } from '../layout.js';
import { arranged } from './arrange.js';
import type { ArrangeAct } from './arrange.js';
import { mayRemove, withBend, withCorner, withoutBend } from './bend-point.js';
import type { Bend } from './bend-point.js';
import { copies, fragmentOf, idsOf, replaced, without } from './elements.js';
import { boxOf, landingOffset, moved } from './geometry.js';
import type { Point, View } from './geometry.js';
import { anchoredEnds, isShaft, snapOn, withEnd, withSnapSwitch } from './snap.js';
import type { End } from './snap.js';
import { nextRoughness, styled } from './style.js';
import type { StyleKey } from './style.js';

const COPY_OFFSET = { x: 16, y: 16 };

/** The next Scene an edit makes, and the selection that goes with it. */
export interface Edited {
  readonly scene: Scene;
  /**
   * The selection the edit leaves, so no caller filters or extends it itself.
   * `null` where the edit leaves the selection as it was — the same Elements and
   * the same bend point a press may hold.
   */
  readonly selection: readonly string[] | null;
}

/**
 * What a paste or a duplicate needs of the page: the measurement its landing is
 * measured with, and the view a copy is nudged into, so a fragment carried far
 * off the page lands where a person can see it rather than out of sight.
 */
export interface Landing {
  readonly layout: Layout;
  readonly view: View;
  readonly viewport: { readonly width: number; readonly height: number };
}

/**
 * One Scene edit's result: every Anchored end whose target's outline changed is
 * updated to where its Anchor draws now, so the Scene an edit returns is the
 * Scene that lands.
 */
export function edited(
  before: Scene,
  elements: readonly SceneElement[],
  selection: readonly string[] | null = null,
): Edited {
  return {
    scene: { ...before, elements: anchoredEnds(elements, before.elements) },
    selection,
  };
}

export function restyled(
  scene: Scene,
  selection: readonly string[],
  key: StyleKey,
  value: string,
): Edited {
  return edited(
    scene,
    replaced(scene.elements, new Set(selection), (element) => styled(element, key, value)),
  );
}

export function rearranged(
  scene: Scene,
  selection: readonly string[],
  act: ArrangeAct,
  layout: Layout,
): Edited {
  const elements = scene.elements;
  let byId: ReadonlyMap<string, SceneElement> | undefined;
  return edited(
    scene,
    arranged(elements, selection, act, (element) => {
      byId ??= elementsById(elements);
      return drawnGeometry(element, byId, layout).bounds;
    }),
  );
}

export function nudged(
  scene: Scene,
  selection: readonly string[],
  dx: number,
  dy: number,
): Edited | null {
  if (selection.length === 0) {
    return null;
  }
  return edited(
    scene,
    replaced(scene.elements, new Set(selection), (element) => moved(element, dx, dy)),
  );
}

/**
 * Settle into the Scene the Elements a gesture showed: each one takes the place
 * of the Element that has its id, and every other Element is the Scene's. What
 * a drag draws while the pointer holds it and what its release writes are this
 * one projection, so a gesture cannot show one thing and save another. A settle
 * that shows what the Scene already holds changes nothing.
 */
export function settled(scene: Scene, shown: ReadonlyMap<string, SceneElement>): Edited {
  return edited(
    scene,
    replaced(scene.elements, new Set(shown.keys()), (element) => shown.get(element.id) ?? element),
  );
}

export function ended(
  scene: Scene,
  shaft: ArrowOrLineElement,
  which: End,
  to: Point,
  target: string | null,
): Edited {
  const placed = withEnd(shaft, which, to, target, elementsById(scene.elements));
  return settled(scene, new Map([[shaft.id, placed]]));
}

export function bent(
  scene: Scene,
  shaft: ArrowOrLineElement,
  index: number,
  to: Point,
): Edited {
  return settled(scene, new Map([[shaft.id, withBend(shaft, index, to)]]));
}

export function labelled(scene: Scene, placed: SceneElement): Edited | null {
  if (!isShaft(placed)) {
    return null;
  }
  const { labelAt } = canonicalElement(placed);
  if (labelAt === undefined) {
    return null;
  }
  return edited(
    scene,
    replaced(scene.elements, new Set([placed.id]), (element) =>
      isShaft(element) ? { ...element, labelAt } : element,
    ),
  );
}

export function added(scene: Scene, element: SceneElement): Edited {
  return edited(scene, [...scene.elements, element], [element.id]);
}

/**
 * Turn one end of the selected arrow or line on or off, where it draws now. Off
 * writes `"snap": false` and leaves the end where the eye last saw it, with no
 * Anchor and its `x`, `y` at that spot: it attaches to nothing until the switch
 * is back on. On drops the `false` and attaches the end to the Element under it,
 * with the Anchor of the outline point nearest it, or leaves it free over paper.
 * An end already in the asked state asks for nothing.
 *
 * The caller hands over the Elements it selects as the page shows them, so an end
 * dragged along its target is read where the preview has slid it rather than
 * where the last save left it: a switch turned off with the drag still in the
 * hand frees the end at the outline point the drag is showing.
 */
export function switched(
  scene: Scene,
  elements: readonly SceneElement[],
  end: End,
  on: boolean,
): Edited | null {
  const element = elements[0];
  if (element === undefined || !isShaft(element) || snapOn(element, end) === on) {
    return null;
  }
  const next = withSnapSwitch(scene.elements, element, end, on);
  return edited(scene, replaced(scene.elements, new Set([element.id]), () => next));
}

export function deleted(
  scene: Scene,
  selection: readonly string[],
  ids: ReadonlySet<string>,
): Edited | null {
  if (ids.size === 0) {
    return null;
  }
  return edited(
    scene,
    without(scene.elements, ids),
    selection.filter((id) => !ids.has(id)),
  );
}

function landingOf(elements: readonly SceneElement[], landing: Landing): Point {
  const box = boxOf(elements, elementsById(elements), landing.layout);
  return box === null
    ? COPY_OFFSET
    : landingOffset(box, landing.view, landing.viewport, COPY_OFFSET);
}

export function pasted(
  scene: Scene,
  elements: readonly SceneElement[],
  landing: Landing,
): Edited | null {
  if (elements.length === 0) {
    return null;
  }
  const added = copies(elements, idsOf(scene.elements), landingOf(elements, landing));
  return edited(
    scene,
    [...scene.elements, ...added],
    added.map((element) => element.id),
  );
}

/**
 * A duplicate is a copy pasted in place, offset so the copy reads as a copy: one
 * step. It goes through the fragment Copy writes and Paste reads, so a Snap to
 * an Element outside the selection is dropped and the end is stored where it
 * drew, and a Snap to an Element inside the selection follows its copy.
 *
 * The caller hands over the Elements it selects as the page shows them, as a
 * Copy does, so a duplicate made during a drag copies what the page draws.
 */
export function duplicated(
  scene: Scene,
  elements: readonly SceneElement[],
  landing: Landing,
): Edited | null {
  const fragment = parseFragment(fragmentOf(scene, elements), scene.defaults);
  return pasted(scene, fragment ?? [], landing);
}

export function cornerSwitched(scene: Scene, bend: Bend, corner: Corner): Edited | null {
  const element = scene.elements.find((candidate) => candidate.id === bend.id);
  if (element === undefined || !isShaft(element)) {
    return null;
  }
  const next = withCorner(element, bend.index, corner);
  return edited(scene, replaced(scene.elements, new Set([bend.id]), () => next));
}

/** Returns null when the Shaft is missing or the removal would leave a two-point self-loop. */
export function bendRemoved(scene: Scene, bend: Bend): Edited | null {
  const element = scene.elements.find((candidate) => candidate.id === bend.id);
  if (element === undefined || !isShaft(element) || !mayRemove(element)) {
    return null;
  }
  const next = withoutBend(element, bend.index);
  return edited(scene, replaced(scene.elements, new Set([bend.id]), () => next));
}

export function defaultRoughnessStepped(scene: Scene): Edited {
  const roughness = nextRoughness(scene.defaults.roughness);
  return {
    scene: { ...scene, defaults: { ...scene.defaults, roughness } },
    selection: null,
  };
}
