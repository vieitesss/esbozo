/**
 * The page's view of the Scene: which part of the paper is on screen, at what
 * size, and every conversion between a Scene point and a pixel of the page.
 *
 * The view is three numbers — a zoom and a pan — and nothing else. Panning and
 * zooming are one CSS transform on the `.surface` wrapper, so a zoom lays the
 * drawing out once and composites; the Grid and the overlay stand in screen
 * space and are counter-moved, so a dot keeps its size and a handle its width at
 * every zoom. `apply` writes those numbers to the page, and writes nothing when
 * they did not move, so a frame that only changed the selection costs no style
 * recalculation at all.
 *
 * The paper the Scene is drawn on is `.board`, not the element's border box: a
 * host may draw its own border and padding around the editor, and the view is a
 * transform *inside* the element. Measure the board to keep the host's border
 * and padding out of pointer coordinates.
 */
import { toScene, toScreen } from './geometry.js';
import type { Box, Point, Pointer, View } from './geometry.js';

interface PageBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

export interface ViewportParts {
  readonly board: HTMLElement;
  readonly surface: HTMLElement;
  readonly grid: SVGGElement;
  readonly gridRect: SVGRectElement;
  readonly overlay: SVGGElement;
  readonly zoom: HTMLElement;
}

export class Viewport {
  readonly #parts: ViewportParts;
  #view: View = { zoom: 1, panX: 0, panY: 0 };
  #applied: View | null = null;

  constructor(parts: ViewportParts) {
    this.#parts = parts;
  }

  get view(): View {
    return this.#view;
  }

  set view(view: View) {
    this.#view = view;
  }

  box(): PageBox {
    const board = this.#parts.board;
    const rect = board.getBoundingClientRect();
    const scaleX = scaleOf(rect.width, board.offsetWidth);
    const scaleY = scaleOf(rect.height, board.offsetHeight);
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width / scaleX || window.innerWidth,
      height: rect.height / scaleY || window.innerHeight,
      scaleX,
      scaleY,
    };
  }

  size(): { width: number; height: number } {
    const box = this.box();
    return { width: box.width, height: box.height };
  }

  scenePoint(pointer: Pointer): Point {
    const { x, y } = this.screenPoint(pointer);
    return toScene(this.#view, x, y);
  }

  screenPoint(pointer: Pointer): Point {
    const box = this.box();
    return {
      x: (pointer.clientX - box.left) / box.scaleX,
      y: (pointer.clientY - box.top) / box.scaleY,
    };
  }

  localBox(element: Element): Box {
    const page = this.box();
    const rect = element.getBoundingClientRect();
    return {
      x: (rect.left - page.left) / page.scaleX,
      y: (rect.top - page.top) / page.scaleY,
      width: rect.width / page.scaleX,
      height: rect.height / page.scaleY,
    };
  }

  pageBox(box: Box): Box {
    const { zoom } = this.#view;
    return { ...toScreen(this.#view, box), width: box.width * zoom, height: box.height * zoom };
  }

  pagePoint(point: Point): Point {
    return toScreen(this.#view, point);
  }

  apply(): void {
    const { zoom, panX, panY } = this.#view;
    const applied = this.#applied;
    if (
      applied !== null &&
      applied.zoom === zoom &&
      applied.panX === panX &&
      applied.panY === panY
    ) {
      return;
    }
    this.#applied = { zoom, panX, panY };
    const { surface, grid, overlay, zoom: reading } = this.#parts;
    surface.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    const screen = `scale(${1 / zoom}) translate(${-panX} ${-panY})`;
    grid.setAttribute('transform', screen);
    overlay.setAttribute('transform', screen);
    const label = `${Math.round(zoom * 100)}%`;
    if (reading.textContent !== label) {
      reading.textContent = label;
    }
  }

  showGrid(on: boolean): void {
    this.#parts.gridRect.style.display = on ? '' : 'none';
  }
}

/**
 * How much a CSS `transform: scale()` or `zoom` on a host shrinks or grows the
 * paper: its client size over its layout size. `offsetWidth` is a whole number
 * of pixels while the client size is not, so a difference under one pixel is
 * rounding, not scale, and reads as 1 — an unscaled page maps a pointer exactly.
 */
function scaleOf(client: number, layout: number): number {
  if (client <= 0 || layout <= 0 || Math.abs(client - layout) < 1) return 1;
  return client / layout;
}
