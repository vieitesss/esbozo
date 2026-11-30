import { drawnGeometry } from '../renderer.js';
import { isOutlined, elementsById } from '../scene.js';
import type { ArrowOrLineElement, Element as SceneElement, Scene } from '../scene.js';
import type { Layout } from '../layout.js';
import { labelAtFor } from '../geometry.js';
import type { ShaftPath } from '../geometry.js';
import { boxBetween, elementsInBox, moved, pickAt, resized, resizedBox } from './geometry.js';
import type { Box, Handle, Point, Pointer, View } from './geometry.js';
import {
  bendFromDot,
  bendFromHandle,
  dotAt,
  sameBend,
  withBend,
  withInsertedBend,
} from './bend-point.js';
import type { Bend, ShaftOf } from './bend-point.js';
import type { ToolId } from './actions.js';
import { drawn, drawnAtClick, freshId, idsOf, isClick } from './elements.js';
import type { ElementTool } from './elements.js';
import { added, bent, ended, labelled, settled } from './edits.js';
import type { Hand } from './hand.js';
import type { ExitHolders } from './exits.js';
import type { Page, Shown } from './page.js';
import { endPoint, isShaft, snapTarget, withEnd } from './snap.js';
import type { End } from './snap.js';
import type { TextSession } from './text-session.js';
import type { Typing } from './typing.js';
import { wordAt } from './words.js';

const PICK_TOLERANCE = 6;
const DOUBLE_CLICK_MS = 500;
const DOUBLE_CLICK_SLOP = 4;

function isDoubleClick(first: Press, second: Press): boolean {
  const bend = first.bend;
  const taken = second.bend;
  const oneBend = bend === undefined ? taken === undefined : sameBend(taken, bend);
  return (
    oneBend &&
    !first.shift &&
    !second.shift &&
    second.time - first.time <= DOUBLE_CLICK_MS &&
    Math.abs(second.at.x - first.at.x) <= DOUBLE_CLICK_SLOP &&
    Math.abs(second.at.y - first.at.y) <= DOUBLE_CLICK_SLOP
  );
}

function withinSlop(from: Point, at: Point): boolean {
  return (
    Math.abs(at.x - from.x) <= DOUBLE_CLICK_SLOP && Math.abs(at.y - from.y) <= DOUBLE_CLICK_SLOP
  );
}

/**
 * A gesture in flight. A gesture that changes the Scene keeps its result here,
 * not in the Scene: the press, the moves and the release are one action, and
 * only the release settles it into the Scene the history and autosave see.
 */
export type Drag =
  | { kind: 'pan'; fromScreen: Point; start: View }
  | {
      kind: 'move';
      from: Point;
      origins: Map<string, SceneElement>;
      shown: Map<string, SceneElement>;
      by: Point;
    }
  | { kind: 'resize'; id: string; handle: Handle; origin: Box; from: Point; shown: SceneElement }
  | {
      kind: 'draw';
      tool: Exclude<ElementTool, 'text'>;
      id: string;
      from: Point;
      preview: SceneElement;
      target: string | null;
      shift: boolean;
      placing: Placing | null;
    }
  | {
      kind: 'end';
      id: string;
      which: End;
      from: Point;
      origin: Point;
      target: string | null;
      moved: boolean;
      shown: SceneElement;
    }
  | {
      kind: 'bend';
      id: string;
      index: number;
      inserted: boolean;
      shift: boolean;
      from: Point;
      origin: Point;
      moved: boolean;
      shown: SceneElement;
    }
  | { kind: 'text'; at: Point }
  | {
      kind: 'label';
      id: string;
      path: ShaftPath;
      from: Point;
      grab: Point;
      moved: boolean;
      shown: SceneElement;
    }
  | {
      kind: 'words';
      from: number;
    }
  | { kind: 'box'; from: Point; to: Point; additive: boolean };

interface Placing {
  readonly points: readonly Point[];
  readonly release: Point;
  readonly click: Press | null;
  readonly skipSnap: boolean;
}

function whole(point: Point): Point {
  return { x: Math.round(point.x), y: Math.round(point.y) };
}

function drawsStroke(tool: Exclude<ElementTool, 'text'>): tool is 'arrow' | 'line' {
  return tool === 'arrow' || tool === 'line';
}

function strokeOf(element: SceneElement): ArrowOrLineElement {
  if (!isShaft(element)) {
    throw new Error(`a stroke tool drew a ${element.type}`);
  }
  return element;
}

type ShownDrag = Extract<Drag, { kind: 'move' | 'resize' | 'end' | 'bend' | 'label' }>;

function swapOf(drag: ShownDrag): ReadonlyMap<string, SceneElement> {
  return drag.kind === 'move' ? drag.shown : new Map([[drag.id, drag.shown]]);
}

function shownElements(elements: SceneElement[], drag: ShownDrag): SceneElement[] {
  const shown = swapOf(drag);
  return elements.map((element) => shown.get(element.id) ?? element);
}

/**
 * What a drag carries by a transform instead of drawing it again: the Element
 * groups a move holds, and how far the pointer has carried them.
 */
export interface Carried {
  readonly by: Point;
  readonly elements: ReadonlyMap<string, SceneElement>;
}

/**
 * What a gesture in flight shows the page: the Scene's Elements as it makes them,
 * the Elements it carries by a transform, and the overlay's own marks — the box
 * a sweep has swept and the Element a drawn end would attach to.
 */
export interface Preview extends Shown {
  readonly carried: Carried | null;
  readonly sweep: Box | null;
  readonly snapTarget: string | null;
}

interface DragKind<D extends Drag> {
  readonly holdsScene: boolean;
  readonly sweeping?: boolean;
  readonly panning?: boolean;
  preview(drag: D, scene: Scene): Preview | null;
  follow(drag: D, event: PointerEvent, run: DragRun): void;
  settle(drag: D, event: PointerEvent, run: DragRun): Drag | null;
  hold?(drag: D, point: Point): boolean;
  placing?(drag: D): boolean;
  finish?(drag: D, run: DragRun): void;
  forgetClick?(drag: D): void;
  cancel?(drag: D, run: DragRun): void;
}

/**
 * The pointers the page's board refused, kept for the page rather than for one
 * editor: a pointer id belongs to the page, and two editors side by side see the
 * same press. A press refused in one is refused in both, so the editor beside it
 * cannot settle that press's move or release as a gesture of its own.
 */
const REFUSED = new Set<number>();

interface Press {
  readonly id: string | null;
  readonly at: Point;
  readonly time: number;
  readonly shift: boolean;
  readonly bend?: Bend;
}

interface GestureHost {
  readonly board: HTMLElement;
  readonly canvas: SVGSVGElement;
  /** The Style note, which answers a second click of its own. */
  readonly menu: HTMLElement;
  /** The tool rail: the page's chrome, so a press on it is no press on the board (#29 D5). */
  readonly rail: HTMLElement;

  readonly hand: Hand;
  layout(): Layout;
  readonly page: Pick<Page, 'ink' | 'paint' | 'viewport' | 'wordsNearest' | 'wordsOffset'>;

  tool(): ToolId;
  setTool(tool: ToolId): void;

  readonly typing: Pick<Typing, 'text' | 'typedOffset' | 'openWords' | 'openTextInput'>;

  refresh(): void;
  showPanning(): void;
}

interface DragRun {
  readonly host: GestureHost;
  wordPress(): Press | null;
  forgetWordPress(): void;
  release(): void;
}

function showPanDrag(host: GestureHost, drag: Drag | null): void {
  host.board.classList.toggle('panning', drag !== null && DRAGS[drag.kind].panning === true);
  host.showPanning();
}

function attachTarget(
  host: GestureHost,
  id: string,
  end: End,
  point: Point,
  skipAttaching: boolean,
): string | null {
  const elements = host.hand.scene.elements;
  const element = elements.find((candidate) => candidate.id === id);
  const shaft = element !== undefined && isShaft(element) ? element : undefined;
  return snapTarget(elements, point, { shaft, end, skipAttach: skipAttaching });
}

function pathOf(
  host: GestureHost,
  tool: Exclude<ElementTool, 'text'>,
  points: readonly Point[],
  id: string,
): ArrowOrLineElement {
  const first = points[0]!;
  const last = points[points.length - 1]!;
  let path = strokeOf(drawn(tool, first, last, id, host.hand.scene.defaults));
  for (let index = points.length - 2; index >= 1; index -= 1) {
    path = withInsertedBend(path, 1, points[index]!);
  }
  return path;
}

function placePreview(
  host: GestureHost,
  drag: Extract<Drag, { kind: 'draw' }>,
  points: readonly Point[],
  cursor: Point,
  skipSnap: boolean,
): { preview: SceneElement; target: string | null } {
  const last = points[points.length - 1];
  const target =
    last === undefined || isClick(last, cursor)
      ? null
      : attachTarget(host, drag.id, 'end', cursor, skipSnap);
  const end = whole(cursor);
  const path = pathOf(host, drag.tool, [...points, end], drag.id);
  return {
    preview: withEnd(path, 'end', end, target, elementsById(host.hand.scene.elements)),
    target,
  };
}

function startPlacing(
  host: GestureHost,
  drag: Extract<Drag, { kind: 'draw' }>,
  at: Point,
  event: PointerEvent,
): Extract<Drag, { kind: 'draw' }> {
  const point = whole(at);
  const { preview, target } = placePreview(host, drag, [], at, event.altKey);
  const placing = {
    ...drag,
    from: at,
    preview,
    target,
    placing: {
      points: [point],
      release: at,
      click: {
        id: null,
        at: host.page.viewport.screenPoint(event),
        time: event.timeStamp,
        shift: drag.shift,
      },
      skipSnap: event.altKey,
    },
  };
  host.page.paint();
  return placing;
}

function finishDrawing(
  host: GestureHost,
  drag: Extract<Drag, { kind: 'draw' }>,
  at: Point,
  event: PointerEvent,
): Drag | null {
  if (isClick(drag.from, at) && drawsStroke(drag.tool)) {
    return startPlacing(host, drag, at, event);
  }
  const placed = isClick(drag.from, at)
    ? drawnAtClick(drag.tool, drag.from, drag.id, host.hand.scene.defaults)
    : drawn(drag.tool, drag.from, at, drag.id, host.hand.scene.defaults);
  host.setTool('select');
  if (placed === null) {
    host.hand.select([]);
    host.refresh();
    return null;
  }
  const element = isShaft(placed)
    ? withEnd(
        placed,
        'end',
        endPoint(placed, 'end'),
        attachTarget(host, drag.id, 'end', at, event.altKey),
        elementsById(host.hand.scene.elements),
      )
    : placed;
  host.hand.land(added(host.hand.scene, element));
  return null;
}

function placePoint(
  run: DragRun,
  drag: Extract<Drag, { kind: 'draw' }>,
  at: Point,
  event: PointerEvent,
  press: Press,
  doubleClick: boolean,
): Drag | null {
  const { host } = run;
  const placing = drag.placing;
  if (placing === null) {
    return drag;
  }
  if (doubleClick) {
    finishPlace(run, drag, placing);
    return null;
  }
  const point = whole(at);
  const click = isClick(drag.from, at);
  const { preview, target } = placePreview(host, drag, placing.points, at, event.altKey);
  drag.preview = preview;
  drag.target = target;
  drag.placing = {
    points: [...placing.points, point],
    release: at,
    click: click ? press : null,
    skipSnap: event.altKey,
  };
  host.page.paint();
  return drag;
}

function finishPlace(
  run: DragRun,
  drag: Extract<Drag, { kind: 'draw' }>,
  placing: Placing,
): void {
  const { host } = run;
  const { points, release, skipSnap } = placing;
  host.setTool('select');
  const distinct = new Set(points.map((point) => `${point.x},${point.y}`));
  if (distinct.size < 2) {
    host.hand.select([]);
    host.refresh();
    return;
  }
  const end = points[points.length - 1]!;
  const element = withEnd(
    pathOf(host, drag.tool, points, drag.id),
    'end',
    end,
    attachTarget(host, drag.id, 'end', release, skipSnap),
    elementsById(host.hand.scene.elements),
  );
  host.hand.land(added(host.hand.scene, element));
}

function resolveEnd(
  host: GestureHost,
  drag: Extract<Drag, { kind: 'end' }>,
  pointer: Point,
  skipSnap: boolean,
): { to: Point; target: string | null } {
  const elements = host.hand.scene.elements;
  const element = elements.find((candidate) => candidate.id === drag.id);
  const shaft = element !== undefined && isShaft(element) ? element : undefined;
  return {
    to: {
      x: drag.origin.x + pointer.x - drag.from.x,
      y: drag.origin.y + pointer.y - drag.from.y,
    },
    target: snapTarget(elements, pointer, {
      shaft,
      end: drag.which,
      skipAttach: skipSnap,
      keepCurrentTarget: true,
    }),
  };
}

function settleEnd(
  host: GestureHost,
  drag: Extract<Drag, { kind: 'end' }>,
  at: Point,
  skipSnap: boolean,
): null {
  const element = host.hand.scene.elements.find((candidate) => candidate.id === drag.id);
  if (!drag.moved || element === undefined || !isShaft(element)) {
    host.refresh();
    return null;
  }
  const { to, target } = resolveEnd(host, drag, at, skipSnap);
  host.hand.land(ended(host.hand.scene, element, drag.which, to, target));
  return null;
}

function bendBase(
  host: GestureHost,
  drag: Extract<Drag, { kind: 'bend' }>,
): ArrowOrLineElement | undefined {
  const element = host.hand.scene.elements.find((candidate) => candidate.id === drag.id);
  if (element === undefined || !isShaft(element)) {
    return undefined;
  }
  return drag.inserted ? withInsertedBend(element, drag.index, drag.origin) : element;
}

function settleBend(
  host: GestureHost,
  drag: Extract<Drag, { kind: 'bend' }>,
  at: Point,
): null {
  const base = bendBase(host, drag);
  const picked = drag.inserted || drag.shift ? null : { id: drag.id, index: drag.index };
  if (!drag.moved || base === undefined) {
    host.hand.pickBend(picked);
    host.refresh();
    return null;
  }
  const to = { x: drag.origin.x + at.x - drag.from.x, y: drag.origin.y + at.y - drag.from.y };
  host.hand.pickBend(picked);
  host.hand.land(bent(host.hand.scene, base, drag.index, to));
  return null;
}

function settleLabel(host: GestureHost, drag: Extract<Drag, { kind: 'label' }>): null {
  host.hand.land(labelled(host.hand.scene, drag.shown));
  return null;
}

function settleShown(host: GestureHost, drag: ShownDrag): null {
  host.hand.land(settled(host.hand.scene, swapOf(drag)));
  return null;
}

function still(scene: Scene): Preview {
  return {
    settled: true,
    elements: scene.elements,
    carried: null,
    sweep: null,
    snapTarget: null,
  };
}

function swapped(scene: Scene, drag: ShownDrag): Preview {
  return { settled: false, elements: shownElements(scene.elements, drag), carried: null, sweep: null, snapTarget: null };
}

const pan: DragKind<Extract<Drag, { kind: 'pan' }>> = {
  holdsScene: false,
  panning: true,
  preview: () => null,
  follow(drag, event, run) {
    const { host } = run;
    const point = host.page.viewport.screenPoint(event);
    host.page.viewport.view = {
      zoom: drag.start.zoom,
      panX: drag.start.panX + (point.x - drag.fromScreen.x),
      panY: drag.start.panY + (point.y - drag.fromScreen.y),
    };
    host.page.paint();
  },
  settle(_drag, _event, run) {
    showPanDrag(run.host, null);
    run.host.refresh();
    return null;
  },
  cancel(_drag, run) {
    showPanDrag(run.host, null);
  },
};

const move: DragKind<Extract<Drag, { kind: 'move' }>> = {
  holdsScene: true,
  preview(drag, scene) {
    return {
      settled: false,
      elements: shownElements(scene.elements, drag),
      carried: { by: drag.by, elements: drag.shown },
      sweep: null,
      snapTarget: null,
    };
  },
  follow(drag, event, run) {
    const { host } = run;
    const point = host.page.viewport.scenePoint(event);
    const dx = point.x - drag.from.x;
    const dy = point.y - drag.from.y;
    if (dx === 0 && dy === 0 && drag.shown.size === 0) {
      // A press that has not moved yet settles nothing: a mere click on an
      // arrow must not free the ends it is attached by.
      return;
    }
    drag.by = { x: dx, y: dy };
    const shown = new Map<string, SceneElement>();
    for (const element of host.hand.scene.elements) {
      const origin = drag.origins.get(element.id);
      if (origin !== undefined) {
        shown.set(element.id, moved(origin, dx, dy));
      }
    }
    drag.shown = shown;
    host.page.paint();
  },
  settle(drag, _event, run) {
    return settleShown(run.host, drag);
  },
};

const resize: DragKind<Extract<Drag, { kind: 'resize' }>> = {
  holdsScene: true,
  preview: (drag, scene) => swapped(scene, drag),
  follow(drag, event, run) {
    const { host } = run;
    const point = host.page.viewport.scenePoint(event);
    const element = host.hand.scene.elements.find((candidate) => candidate.id === drag.id);
    if (element === undefined) {
      return;
    }
    drag.shown = resized(
      element,
      resizedBox(drag.origin, drag.handle, point.x - drag.from.x, point.y - drag.from.y),
    );
    host.page.paint();
  },
  settle(drag, _event, run) {
    return settleShown(run.host, drag);
  },
};

const draw: DragKind<Extract<Drag, { kind: 'draw' }>> = {
  holdsScene: true,
  preview(drag, scene) {
    return {
      settled: false,
      elements: [...scene.elements, drag.preview],
      carried: null,
      sweep: null,
      snapTarget: drag.target,
    };
  },
  follow(drag, event, run) {
    const { host } = run;
    const point = host.page.viewport.scenePoint(event);
    if (drag.placing !== null) {
      const { preview, target } = placePreview(
        host,
        drag,
        drag.placing.points,
        point,
        event.altKey,
      );
      drag.preview = preview;
      drag.target = target;
      host.page.paint();
      return;
    }
    const target = isShaft(drag.preview)
      ? attachTarget(host, drag.id, 'end', point, event.altKey)
      : null;
    drag.target = target;
    const preview = drawn(drag.tool, drag.from, point, drag.id, host.hand.scene.defaults);
    drag.preview = isShaft(preview)
      ? withEnd(preview, 'end', point, target, elementsById(host.hand.scene.elements))
      : preview;
    host.page.paint();
  },
  settle(drag, event, run) {
    const { host } = run;
    const at = host.page.viewport.scenePoint(event);
    if (drag.placing !== null) {
      const press: Press = {
        id: null,
        at: host.page.viewport.screenPoint(event),
        time: event.timeStamp,
        shift: event.shiftKey,
      };
      const doubleClick =
        isClick(drag.from, at) &&
        drag.placing.click !== null &&
        isDoubleClick(drag.placing.click, press);
      return placePoint(run, drag, at, event, press, doubleClick);
    }
    return finishDrawing(host, drag, at, event);
  },
  hold(drag, point) {
    if (drag.placing === null) {
      return false;
    }
    drag.from = point;
    drag.target = null;
    return true;
  },
  placing(drag) {
    return drag.placing !== null;
  },
  finish(drag, run) {
    if (drag.placing !== null) {
      // The gesture is over before the Scene changes: a tool that goes back to
      // Select must find no place in hand to end.
      run.release();
      finishPlace(run, drag, drag.placing);
    }
  },
  forgetClick(drag) {
    if (drag.placing !== null) {
      drag.placing = { ...drag.placing, click: null };
    }
  },
  cancel(_drag, run) {
    run.host.hand.select([]);
  },
};

const end: DragKind<Extract<Drag, { kind: 'end' }>> = {
  holdsScene: true,
  preview(drag, scene) {
    return { ...swapped(scene, drag), snapTarget: drag.target };
  },
  follow(drag, event, run) {
    const { host } = run;
    const point = host.page.viewport.scenePoint(event);
    const element = host.hand.scene.elements.find((candidate) => candidate.id === drag.id);
    if (element === undefined || !isShaft(element)) {
      return;
    }
    const { to, target } = resolveEnd(host, drag, point, event.altKey);
    drag.moved = drag.moved || point.x !== drag.from.x || point.y !== drag.from.y;
    drag.target = target;
    drag.shown = withEnd(element, drag.which, to, target, elementsById(host.hand.scene.elements));
    host.page.paint();
  },
  settle(drag, event, run) {
    return settleEnd(run.host, drag, run.host.page.viewport.scenePoint(event), event.altKey);
  },
};

const bend: DragKind<Extract<Drag, { kind: 'bend' }>> = {
  holdsScene: true,
  preview: (drag, scene) => swapped(scene, drag),
  follow(drag, event, run) {
    const { host } = run;
    const point = host.page.viewport.scenePoint(event);
    const base = bendBase(host, drag);
    if (base === undefined) {
      return;
    }
    drag.moved = drag.moved || point.x !== drag.from.x || point.y !== drag.from.y;
    drag.shown = withBend(base, drag.index, {
      x: drag.origin.x + point.x - drag.from.x,
      y: drag.origin.y + point.y - drag.from.y,
    });
    host.page.paint();
  },
  settle(drag, event, run) {
    return settleBend(run.host, drag, run.host.page.viewport.scenePoint(event));
  },
};

const label: DragKind<Extract<Drag, { kind: 'label' }>> = {
  holdsScene: true,
  preview(drag, scene) {
    return drag.moved ? swapped(scene, drag) : still(scene);
  },
  follow(drag, event, run) {
    const { host } = run;
    const point = host.page.viewport.scenePoint(event);
    if (withinSlop(drag.from, host.page.viewport.screenPoint(event))) {
      return;
    }
    const anchor = { x: point.x - drag.grab.x, y: point.y - drag.grab.y };
    if (isShaft(drag.shown)) {
      drag.shown = {
        ...drag.shown,
        labelAt: labelAtFor(drag.path, anchor, drag.shown.labelAt?.t ?? 0),
      };
      drag.moved = true;
    }
    host.page.paint();
  },
  settle(drag, _event, run) {
    return settleLabel(run.host, drag);
  },
};

const text: DragKind<Extract<Drag, { kind: 'text' }>> = {
  holdsScene: false,
  preview: (_drag, scene) => still(scene),
  follow: () => {},
  settle(drag, _event, run) {
    run.host.typing.openTextInput(drag.at);
    return null;
  },
};

const words: DragKind<Extract<Drag, { kind: 'words' }>> = {
  holdsScene: false,
  preview: () => null,
  follow(drag, event, run) {
    const { host } = run;
    const press = run.wordPress();
    if (press !== null && !withinSlop(press.at, host.page.viewport.screenPoint(event))) {
      run.forgetWordPress();
    }
    const offset = host.page.wordsNearest(host.page.viewport.scenePoint(event));
    if (offset !== null) {
      const to = host.typing.typedOffset(offset);
      if (to !== drag.from) {
        run.forgetWordPress();
      }
      host.typing.text()?.select(drag.from, to);
    }
  },
  settle() {
    return null;
  },
};

const box: DragKind<Extract<Drag, { kind: 'box' }>> = {
  holdsScene: false,
  sweeping: true,
  preview(drag, scene) {
    return { ...still(scene), sweep: boxBetween(drag.from, drag.to) };
  },
  follow(drag, event, run) {
    drag.to = run.host.page.viewport.scenePoint(event);
    run.host.page.paint();
  },
  settle(drag, _event, run) {
    const { host } = run;
    const swept = boxBetween(drag.from, drag.to);
    const picked = elementsInBox(host.hand.scene.elements, swept, host.layout()).map(
      (element) => element.id,
    );
    host.hand.select(drag.additive ? [...new Set([...host.hand.selected, ...picked])] : picked);
    host.refresh();
    return null;
  },
};

const DRAGS: { readonly [K in Drag['kind']]: DragKind<Extract<Drag, { kind: K }>> } = {
  pan,
  move,
  resize,
  draw,
  end,
  bend,
  text,
  label,
  words,
  box,
};

function entryOf<D extends Drag>(drag: D): DragKind<D> {
  return DRAGS[drag.kind] as DragKind<D>;
}

export class Gestures {
  readonly #host: GestureHost;
  readonly #run: DragRun;
  #drag: Drag | null = null;
  #captured: number | null = null;
  #press: Press | null = null;
  #lastClick: Press | null = null;
  #wordsClick: Press | null = null;
  #cancelledClick = false;
  #spaceDown = false;
  #shaft: ShaftOf = (id) => this.#host.hand.shaft(id);

  constructor(host: GestureHost) {
    this.#host = host;
    this.#run = {
      host,
      wordPress: () => this.#wordsClick,
      forgetWordPress: () => {
        this.#wordsClick = null;
      },
      release: () => {
        this.#drag = null;
      },
    };
  }

  get drag(): Drag | null {
    return this.#drag;
  }

  holdsScene(): boolean {
    const drag = this.#drag;
    return drag !== null && entryOf(drag).holdsScene;
  }

  #placing(): boolean {
    const drag = this.#drag;
    return drag !== null && entryOf(drag).placing?.(drag) === true;
  }

  #sweeping(): boolean {
    const drag = this.#drag;
    return drag !== null && entryOf(drag).sweeping === true;
  }

  readonly exit: ExitHolders['gesture'] = {
    finishOrCancelEdits: () => {
      if (this.finishPlacing()) {
        return true;
      }
      if (this.holdsScene() || this.#sweeping()) {
        this.#cancel();
        return true;
      }
      return false;
    },
    cancelEdits: () => {
      if (this.holdsScene() || this.#sweeping()) {
        this.#cancel();
      }
    },
    cancel: (pointerId?: number) => {
      this.#cancel(pointerId);
    },
    release: () => {
      this.#release();
    },
    drop: () => {
      this.#drop();
    },
  };

  preview(): Preview | null {
    const drag = this.#drag;
    return drag === null ? null : entryOf(drag).preview(drag, this.#host.hand.scene);
  }

  get spaceDown(): boolean {
    return this.#spaceDown;
  }

  get panning(): boolean {
    const drag = this.#drag;
    return this.#spaceDown || (drag !== null && entryOf(drag).panning === true);
  }

  forgetClicks(): void {
    this.#press = null;
    this.#lastClick = null;
    this.#wordsClick = null;
    const drag = this.#drag;
    if (drag !== null) {
      entryOf(drag).forgetClick?.(drag);
    }
  }

  forgetWordClick(): void {
    this.#wordsClick = null;
  }

  holdSpace(): void {
    if (this.#spaceDown) {
      return;
    }
    this.#spaceDown = true;
    this.#host.board.classList.add('hand');
    this.#host.board.classList.remove('pen');
    this.#host.showPanning();
  }

  endSpacePan(): void {
    const wasPanning = this.panning;
    const drag = this.#drag;
    if (drag !== null && entryOf(drag).panning === true) {
      this.#drag = null;
    }
    if (this.#spaceDown) {
      this.#spaceDown = false;
      this.#host.board.classList.remove('hand');
      this.#host.board.classList.toggle('pen', this.#host.tool() !== 'select');
    }
    if (wasPanning) {
      showPanDrag(this.#host, this.#drag);
    }
  }

  #cancel(pointerId?: number): void {
    if (pointerId !== undefined && REFUSED.delete(pointerId)) {
      return;
    }
    const drag = this.#drag;
    this.#drag = null;
    this.#releasePointer();
    this.#forgetPress();
    if (drag !== null) {
      entryOf(drag).cancel?.(drag, this.#run);
    }
    this.#host.refresh();
  }

  #release(): void {
    if (this.#drag !== null) {
      this.#cancel();
      return;
    }
    this.#releasePointer();
    this.#press = null;
  }

  #drop(): void {
    const drag = this.#drag;
    this.#drag = null;
    this.#press = null;
    this.#releasePointer();
    if (drag !== null && entryOf(drag).panning === true) {
      showPanDrag(this.#host, null);
    }
  }

  anyPress = (event: PointerEvent): void => {
    // A press the note answered itself never reaches here, so anything that does
    // is a new gesture: no click is owed to the press that opened the words.
    this.#cancelledClick = false;
    const text = this.#host.typing.text();
    // Any button, not the left one only: a middle or a right press takes the
    // focus off the field just the same, and Chromium confirms a preedit into it
    // as it goes. A press on the canvas is the board's own (a pan keeps the
    // words), so only a press elsewhere ends the session.
    const inside = this.#host.canvas.contains(event.target as Node | null);
    if (text !== null && !inside) {
      text.finish();
    }
    if (!inside) {
      this.#lastClick = null;
      // A press beside the canvas — a note, the page around it — is not the next
      // point of the shaft in hand: the place ends at its last point before that
      // press edits anything. The rail is the one press that is not the board's at
      // all (#29 D5): the shaft keeps the points it has, and it is the tile's own
      // click, picking a tool, that ends the place.
      if (!this.#host.rail.contains(event.target as Node | null)) {
        this.finishPlacing();
      }
    }
  };

  /**
   * A press the board kept for itself is refused as a menu's press is: a rail
   * drag owns a pointer, so a contact that lands under it must not become half of
   * a gesture, and a press a called-off drag left down has nothing of its own to
   * settle any more. Its move, release and cancel are its own, and settling
   * another pointer's gesture at its coordinates is exactly what a refusal
   * prevents. The refusal ends where the pointer does: its next press is a press.
   */
  refuse = (pointer: number): void => {
    REFUSED.add(pointer);
  };

  down = (event: PointerEvent): void => {
    REFUSED.delete(event.pointerId);
    const { page } = this.#host;
    const { viewport } = page;
    if (event.button !== 0 && event.button !== 1) {
      REFUSED.add(event.pointerId);
      return;
    }
    // A Ctrl+left press is the secondary click macOS reads as a context menu,
    // and the point menu's: it carries no gesture, so a Ctrl+click on a handle
    // opens that point's menu instead of a press the clicks after it could pair
    // with and remove the point through.
    if (event.button === 0 && event.ctrlKey) {
      REFUSED.add(event.pointerId);
      return;
    }
    // A finger's press is followed by the browser's own mouse press, made after
    // the release: the board never asks for it, and its default action moves the
    // focus to the board — off the field a Text session opened on that release,
    // and off the words a double tap opened. Preventing the touch press is what
    // stops those compatibility events; the gesture is read from the pointer's
    // own, so nothing of it is lost.
    if (event.pointerType === 'touch') {
      event.preventDefault();
    }
    const text = this.#host.typing.text();
    if (text !== null && event.button === 0) {
      const offset = page.wordsOffset(viewport.scenePoint(event));
      if (offset !== null) {
        event.preventDefault();
        this.#capture(event);
        this.#press = null;
        this.#lastClick = null;
        this.#pressWords(event, text, offset);
        return;
      }
      this.#forgetPress();
      REFUSED.add(event.pointerId);
      text.finish();
      return;
    }
    this.#capture(event);
    const target = event.target as Element | null;
    if (this.#spaceDown || event.button === 1) {
      this.finishPlacing();
      // A pan moves the page, not the person: the default press would take the
      // focus off the words being typed, and the blur it causes would commit
      // them. Nothing of a pan is the browser's to do.
      event.preventDefault();
      this.#press = null;
      this.#lastClick = null;
      this.#drag = {
        kind: 'pan',
        fromScreen: viewport.screenPoint(event),
        start: { ...viewport.view },
      };
      showPanDrag(this.#host, this.#drag);
      return;
    }
    this.#host.hand.pickBend(null);
    const place = this.#drag;
    if (place !== null && entryOf(place).hold?.(place, viewport.scenePoint(event)) === true) {
      return;
    }
    const tool = this.#host.tool();
    if (tool !== 'select') {
      this.#press = null;
      this.#startDrawing(tool, viewport.scenePoint(event), event.shiftKey);
      return;
    }
    const editing = this.#host.hand.writable;
    const handle = editing ? (target?.closest('[data-handle]') ?? null) : null;
    if (handle !== null) {
      this.#press = null;
      const pressed = bendFromHandle(handle, this.#shaft);
      if (pressed !== null) {
        const stored = pressed.shaft.points[pressed.bend.index]!;
        this.#press = {
          id: pressed.bend.id,
          at: viewport.screenPoint(event),
          time: event.timeStamp,
          shift: event.shiftKey,
          bend: pressed.bend,
        };
        this.#drag = {
          kind: 'bend',
          id: pressed.bend.id,
          index: pressed.bend.index,
          inserted: false,
          shift: event.shiftKey,
          from: viewport.scenePoint(event),
          origin: { x: stored.x, y: stored.y },
          moved: false,
          shown: pressed.shaft,
        };
        return;
      }
      const id = handle.getAttribute('data-element') ?? '';
      const which = handle.getAttribute('data-handle');
      const element = this.#host.hand.scene.elements.find((candidate) => candidate.id === id);
      if (element !== undefined && isShaft(element) && (which === 'start' || which === 'end')) {
        const ends = drawnGeometry(element, elementsById(this.#host.hand.scene.elements)).ends;
        const origin = which === 'start' ? ends![0] : ends![1];
        this.#drag = {
          kind: 'end',
          id,
          which,
          from: viewport.scenePoint(event),
          origin,
          target: null,
          moved: false,
          shown: element,
        };
        return;
      }
      if (element !== undefined && isOutlined(element)) {
        this.#drag = {
          kind: 'resize',
          id,
          handle: handle.getAttribute('data-handle') as Handle,
          origin: drawnGeometry(element).box,
          from: viewport.scenePoint(event),
          shown: element,
        };
        return;
      }
    }

    if (editing && this.#pullBend(target, event)) {
      return;
    }

    const point = viewport.scenePoint(event);
    const reach = PICK_TOLERANCE / viewport.view.zoom;
    const pick = pickAt(
      this.#host.hand.scene.elements,
      point,
      reach,
      this.#host.layout(),
      (element) => page.ink(element),
    );
    // A double-click opens the words under its first click: selecting what it
    // landed on can open the note and pan the view, so what the second click
    // sees is not what the person aimed at. The press is recorded before any of
    // that.
    this.#press = {
      id: pick?.element.id ?? null,
      at: viewport.screenPoint(event),
      time: event.timeStamp,
      shift: event.shiftKey,
    };
    if (pick === null) {
      if (!event.shiftKey) {
        this.#host.hand.select([]);
      }
      this.#drag = { kind: 'box', from: point, to: point, additive: event.shiftKey };
      this.#host.refresh();
      return;
    }

    this.#selectForPress(pick.element.id, event.shiftKey);
    if (editing) {
      const label = pick.label;
      if (label !== null && isShaft(pick.element)) {
        const path = drawnGeometry(
          pick.element,
          elementsById(this.#host.hand.scene.elements),
        ).path!;
        this.#drag = {
          kind: 'label',
          id: pick.element.id,
          path,
          from: viewport.screenPoint(event),
          grab: {
            x: point.x - (label.x + label.width / 2),
            y: point.y - (label.y + label.height / 2),
          },
          moved: false,
          shown: pick.element,
        };
      } else {
        const origins = new Map(
          this.#selectedElements().map((element) => [element.id, element]),
        );
        this.#drag = { kind: 'move', from: point, origins, shown: new Map(), by: { x: 0, y: 0 } };
      }
    }
    this.#host.refresh();
  };

  move = (event: PointerEvent): void => {
    if (REFUSED.has(event.pointerId)) {
      return;
    }
    const press = this.#press;
    if (press !== null && !this.#near(press, event)) {
      this.#press = null;
      this.#lastClick = null;
    }
    const drag = this.#drag;
    if (drag === null) {
      return;
    }
    entryOf(drag).follow(drag, event, this.#run);
  };

  up = (event: PointerEvent): void => {
    const drag = this.#drag;
    if (REFUSED.delete(event.pointerId)) {
      return;
    }
    this.#releasePointer();
    // Chromium pastes the primary selection when the middle button comes up, into
    // whatever holds the focus — the words being typed included. A middle release
    // the board gets is a pan's, even one a Space press already ended.
    if (event.button === 1) {
      event.preventDefault();
    }
    if (drag === null) {
      return;
    }

    const click = this.#press;
    this.#press = null;
    if (click !== null) {
      const first = this.#lastClick;
      this.#lastClick = click;
      if (first !== null && isDoubleClick(first, click)) {
        this.#lastClick = null;
        const bend = first.bend;
        const opening =
          bend !== undefined || first.id === null
            ? undefined
            : this.#host.hand.scene.elements.find((element) => element.id === first.id);
        if (bend !== undefined && sameBend(click.bend, bend)) {
          this.#drag = null;
          if (!this.#host.hand.removeBend(bend)) {
            this.#host.refresh();
          }
          return;
        }
        if (opening !== undefined) {
          event.preventDefault();
          this.#drag = null;
          this.#host.typing.openWords(opening);
          return;
        }
      }
    }

    // The gesture is over before it settles: what the page shows while a kind
    // settles is the Scene it is about to change, never the preview it drew.
    this.#drag = null;
    this.#drag = entryOf(drag).settle(drag, event, this.#run);
  };

  /**
   * A press on the note. The note is there only because the first click of a
   * double-click selected something, and it can rest right where the second
   * click lands. The words that open are still the ones the first click
   * found, and the press makes no pick of its own: cancelling it takes the
   * compatibility click with it.
   */
  menuPress = (event: PointerEvent): void => {
    const first = this.#lastClick;
    if (first === null || event.button !== 0) {
      return;
    }
    const press: Press = {
      id: null,
      at: this.#host.page.viewport.screenPoint(event),
      time: event.timeStamp,
      shift: event.shiftKey,
    };
    if (!isDoubleClick(first, press)) {
      return;
    }
    this.#lastClick = null;
    const opening =
      first.id === null
        ? undefined
        : this.#host.hand.scene.elements.find((element) => element.id === first.id);
    if (opening === undefined) {
      return;
    }
    // The press opened the words: it is no longer a press on the page, and the
    // editor's own outside-press handler must not finish the field it just made.
    event.preventDefault();
    event.stopPropagation();
    // Chromium still follows the press with a click on the row it landed on, and
    // cancelling a press does not take that click away. It is the press's own, so
    // the note consumes it instead of running it: a person who opened a Label by
    // double-clicking over a Style row has not also asked for that Style.
    this.#cancelledClick = true;
    this.#host.typing.openWords(opening);
  };

  menuClickPress = (event: MouseEvent): void => {
    if (!this.#cancelledClick) {
      return;
    }
    this.#cancelledClick = false;
    // A click the keyboard made (`detail` 0: Enter or Space on a row) is not the
    // press's own. The person asked for it after the press, so it runs, and the
    // press owes the note nothing any more.
    if (event.detail === 0 || !this.#host.menu.contains(event.target as Node | null)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  #pullBend(target: EventTarget | null, event: PointerEvent): boolean {
    const { viewport } = this.#host.page;
    const pressed = bendFromDot(target, this.#shaft);
    if (pressed === null) {
      return false;
    }
    const byId = elementsById(this.#host.hand.scene.elements);
    const origin = dotAt(drawnGeometry(pressed.shaft, byId), pressed.bend.index);
    if (origin === null) {
      return false;
    }
    this.#press = {
      id: pressed.bend.id,
      at: viewport.screenPoint(event),
      time: event.timeStamp,
      shift: event.shiftKey,
    };
    this.#drag = {
      kind: 'bend',
      id: pressed.bend.id,
      index: pressed.bend.index,
      inserted: true,
      shift: event.shiftKey,
      from: viewport.scenePoint(event),
      origin,
      moved: false,
      shown: pressed.shaft,
    };
    this.#host.refresh();
    return true;
  }

  #selectForPress(id: string, shift: boolean): void {
    const selected = this.#host.hand.selected;
    if (shift) {
      this.#host.hand.select(
        selected.includes(id) ? selected.filter((one) => one !== id) : [...selected, id],
      );
    } else if (!selected.includes(id)) {
      this.#host.hand.select([id]);
    }
  }

  #startDrawing(tool: ElementTool, point: Point, shift: boolean): void {
    if (tool === 'text') {
      // Opened on the release, not the press: the press's own default action
      // would take the focus straight back off the input.
      this.#drag = { kind: 'text', at: point };
      return;
    }
    const id = freshId(tool, idsOf(this.#host.hand.scene.elements));
    this.#host.hand.select([id]);
    this.#drag = {
      kind: 'draw',
      tool,
      id,
      from: point,
      preview: drawn(tool, point, point, id, this.#host.hand.scene.defaults),
      target: null,
      shift,
      placing: null,
    };
    this.#host.page.paint();
  }

  finishPlacing(): boolean {
    const drag = this.#drag;
    if (drag === null || !this.#placing()) {
      return false;
    }
    entryOf(drag).finish?.(drag, this.#run);
    return true;
  }

  #pressWords(event: PointerEvent, text: Pick<TextSession, 'select' | 'state'>, offset: number): void {
    const press: Press = {
      id: null,
      at: this.#host.page.viewport.screenPoint(event),
      time: event.timeStamp,
      shift: event.shiftKey,
    };
    const previous = this.#wordsClick;
    this.#wordsClick = press.shift ? null : press;
    const at = this.#host.typing.typedOffset(offset);
    if (previous !== null && isDoubleClick(previous, press)) {
      this.#wordsClick = null;
      const word = wordAt(text.state().words, at);
      text.select(word.from, word.to);
      return;
    }
    const state = text.state();
    const from = event.shiftKey ? (state.caret === state.end ? state.start : state.end) : at;
    text.select(from, at);
    this.#drag = { kind: 'words', from };
  }

  #selectedElements(): SceneElement[] {
    const selected = new Set(this.#host.hand.selected);
    return this.#host.hand.scene.elements.filter((element) => selected.has(element.id));
  }

  #near(press: Press, event: Pointer): boolean {
    return withinSlop(press.at, this.#host.page.viewport.screenPoint(event));
  }

  /**
   * Take the pointer for the gesture that is starting. A pointer the browser has
   * already let go cannot be captured, and the gesture still ends on the release
   * it gets, so a capture that is no longer there is not a failure.
   */
  #capture(event: PointerEvent): void {
    this.#releasePointer();
    try {
      this.#host.board.setPointerCapture(event.pointerId);
      this.#captured = event.pointerId;
    } catch {
    }
  }

  /**
   * Let the pointer go. Every way a gesture can end — a release, a cancel, a key
   * coming up, the page losing its focus, a rebuild, a page that takes the
   * editor off its DOM — ends here, so no exit can leave the board holding a
   * pointer nobody will release.
   */
  #releasePointer(): void {
    const id = this.#captured;
    this.#captured = null;
    if (id === null) {
      return;
    }
    try {
      if (this.#host.board.hasPointerCapture(id)) {
        this.#host.board.releasePointerCapture(id);
      }
    } catch {
    }
  }

  #forgetPress(): void {
    this.#press = null;
    this.#lastClick = null;
    this.#wordsClick = null;
  }

}
