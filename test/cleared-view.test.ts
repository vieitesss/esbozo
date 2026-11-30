/**
 * Module seam: the rectangle policy that keeps a selection out from under the
 * Style note, wherever the note rests.
 *
 * The note may sit on any side of the page, so the view has four pans to choose
 * from and one zoom to fall back on. What is worth proving is which one a
 * person gets, and the pages below are the four sides of it: a note at the right
 * pans left, a note at the left pans right, a note across the top pans down, and
 * a selection too big for any room the note leaves zooms out into the strip with
 * the most room. All of it is a view change, measured on the page.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadProjectModules } from './modules.ts';
import type { Box, Clearance, View } from '../src/editor/geometry.ts';

const { clearedView } = await loadProjectModules();

/** A 1280×768 editor, inset by the gap the Rail and the note keep, at 100%. */
const BOUNDS: Box = { x: 16, y: 16, width: 1248, height: 736 };
const GAP = 16;
const FIT: View = { zoom: 1, panX: 0, panY: 0 };

/** The box a selection with no width of its own still shows, in Scene units. */
const FOOTPRINT = 12;

/** Where a Scene box lands on the page, the way the page draws it. */
function onPage(view: View, selection: Box): Box {
  const width = Math.max(selection.width, FOOTPRINT / view.zoom);
  const height = Math.max(selection.height, FOOTPRINT / view.zoom);
  return {
    x: (selection.x - (width - selection.width) / 2) * view.zoom + view.panX,
    y: (selection.y - (height - selection.height) / 2) * view.zoom + view.panY,
    width: width * view.zoom,
    height: height * view.zoom,
  };
}

/** The policy, over one selection and one note at 100%. */
function cleared(selection: Box, note: Box): View {
  const room: Clearance = { selection, note, bounds: BOUNDS, gap: GAP };
  return clearedView(FIT, room);
}

/** Equal to within the last bits of a multiplication, which a zoom costs. */
function near(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
}

/** The note at the right edge of the page: today's own place for it. */
const RIGHT: Box = { x: 900, y: 16, width: 328, height: 736 };

test('a selection nowhere near the note leaves the view alone', () => {
  const selection: Box = { x: 100, y: 100, width: 200, height: 100 };

  assert.deepEqual(cleared(selection, RIGHT), FIT);
});

test('a note at the right edge pans the selection left, as it always did', () => {
  const selection: Box = { x: 800, y: 100, width: 300, height: 100 };
  const shown = onPage(FIT, selection);

  // The shortest pan is the old one: just far enough left that the selection's
  // right edge stops a gap short of the note's left edge.
  const view = cleared(selection, RIGHT);
  const left = shown.x + shown.width + GAP - RIGHT.x;

  assert.ok(left > 0);
  assert.deepEqual(view, { zoom: 1, panX: -left, panY: 0 });
  assert.equal(onPage(view, selection).x + shown.width + GAP, RIGHT.x);
  assert.equal(onPage(view, selection).y, shown.y);
});

test('a note at the left edge pans the selection right', () => {
  const selection: Box = { x: 200, y: 200, width: 200, height: 100 };
  const note: Box = { x: 16, y: 16, width: 300, height: 600 };

  const view = cleared(selection, note);

  assert.equal(view.zoom, 1);
  assert.equal(view.panY, 0);
  // Flush against the note's right edge, a gap away, inside the page.
  assert.equal(onPage(view, selection).x, note.x + note.width + GAP);
});

test('a note across the top pans a wide selection down', () => {
  const selection: Box = { x: 100, y: 100, width: 1000, height: 200 };
  const note: Box = { x: 16, y: 16, width: 1200, height: 200 };

  const view = cleared(selection, note);

  assert.equal(view.zoom, 1);
  assert.equal(view.panX, 0);
  // Below the note, a gap away, with the page's own bottom edge still to come.
  assert.equal(onPage(view, selection).y, note.y + note.height + GAP);
});

test('a selection too big for any pan zooms into the strip with the most room', () => {
  const selection: Box = { x: 600, y: 300, width: 1000, height: 100 };

  // The note takes the whole right-hand side, so the only strip with room is
  // the one to its left: 1280 - 2 gaps - 328 wide.
  const view = cleared(selection, RIGHT);
  const shown = onPage(view, selection);
  const left = RIGHT.x - GAP - BOUNDS.x;

  assert.ok(view.zoom < 1);
  near(shown.width, left);
  // Flush against the note, its left edge on the page's own inset, and its
  // middle exactly where the eye left it.
  near(shown.x + shown.width, RIGHT.x - GAP);
  near(shown.x, BOUNDS.x);
  near(shown.y + shown.height / 2, 300 + 50);
});
