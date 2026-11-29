import type { Box, Layout } from '../layout.js';
import { renderElement, sceneSvg } from '../renderer.js';
import type { DrawnElement } from '../renderer.js';
import { canonicalElement, sceneJson, serialiseElementJson, snapTargetId, elementsById } from '../scene.js';
import type { Element, Scene } from '../scene.js';
import { sha256HexAsync } from '../sha256.js';

export interface PaintedElement extends DrawnElement {
  readonly key: string;
  readonly json: string;
}

export interface SceneFiles {
  readonly json: string;
  readonly svg: string;
}

export interface Paint {
  readonly elements: ReadonlyMap<string, PaintedElement>;
  readonly order: readonly string[];
  readonly drawn: ReadonlyMap<string, Element>;
  readonly byId: ReadonlyMap<string, Element>;
}

/**
 * The ink a press answers to, from the frame the page has already drawn: that
 * frame's own box, for the Scene it was drawn for and the very Element it drew
 * it from. Anything else is not the page's drawing of what it shows — a Scene
 * edited since (a nudge, a move, an undo, another Scene under the same ids), a
 * measurement that landed after the frame, a preview of one, or the words being
 * typed, which are drawn for the words — so a press there measures instead of
 * reading a box of a place its Element no longer has.
 */
export function paintedInk(
  paint: Paint | null,
  drawnFor: Scene | null,
  scene: Scene,
  element: Element,
): Box | null {
  if (paint === null || drawnFor !== scene || paint.drawn.get(element.id) !== element) {
    return null;
  }
  return paint.elements.get(element.id)?.ink ?? null;
}

function paintKey(
  generation: number,
  element: Element,
  byId: ReadonlyMap<string, Element>,
): string {
  const key = `${generation}|${JSON.stringify(element)}`;
  if (element.type !== 'arrow' && element.type !== 'line') {
    return key;
  }
  return element.points.reduce((whole, point) => {
    const id = snapTargetId(point);
    const target = id === null ? undefined : byId.get(id);
    return `${whole}|${target === undefined ? '' : JSON.stringify(target)}`;
  }, key);
}

export class PaintCache {
  #layout: Layout;
  #generation = 0;

  get generation(): number {
    return this.#generation;
  }
  #elements = new Map<string, PaintedElement>();

  constructor(layout: Layout) {
    this.#layout = layout;
  }

  measure(layout: Layout): void {
    this.#layout = layout;
    this.#generation += 1;
    this.#elements.clear();
  }

  clear(): void {
    this.#elements.clear();
  }

  element(element: Element, byId: ReadonlyMap<string, Element>): PaintedElement {
    const key = paintKey(this.#generation, element, byId);
    const painted = this.#elements.get(element.id);
    if (painted !== undefined && painted.key === key) {
      return painted;
    }
    return { key, json: elementJson(element), ...renderElement(element, byId, this.#layout) };
  }

  paint(shown: readonly Element[]): Paint {
    const canonical = shown.map(canonicalElement);
    const byId = elementsById(canonical);
    const elements = new Map<string, PaintedElement>();
    const order: string[] = [];
    for (const element of canonical) {
      elements.set(element.id, this.element(element, byId));
      order.push(element.id);
    }
    this.#elements = elements;
    const drawn = new Map<string, Element>();
    for (const element of shown) {
      drawn.set(element.id, element);
    }
    return { elements, order, byId, drawn };
  }

  async files(scene: Scene): Promise<SceneFiles> {
    const drawings = this.#drawingsFor(scene);
    const json = sceneFile(scene);
    const hash = await sha256HexAsync(json);
    return { json, svg: sceneSvg(scene, hash, drawings, hash) };
  }

  #drawingsFor(scene: Scene): readonly PaintedElement[] {
    const canonical = scene.elements.map(canonicalElement);
    const byId = elementsById(canonical);
    return canonical.map((element) => this.element(element, byId));
  }
}

/**
 * A Scene's file, assembled from the Element blocks already in hand: the bytes
 * `serialiseScene` writes, without serialising the Elements that did not change.
 *
 * This is the editor's own path, and it holds because a Scene is edited by
 * replacing the Elements that changed — the ones that did not are the same
 * objects, so their block in the file is the string it already was. A Scene
 * mutated in place has to go through `serialiseScene`, which reads every
 * Element it writes.
 */
export function sceneFile(scene: Scene): string {
  return sceneJson(scene, scene.elements.map((element) => elementJson(element)));
}

const JSON_OF = new WeakMap<Element, string>();

function elementJson(element: Element): string {
  const held = JSON_OF.get(element);
  if (held !== undefined) {
    return held;
  }
  const json = serialiseElementJson(canonicalElement(element));
  JSON_OF.set(element, json);
  return json;
}
