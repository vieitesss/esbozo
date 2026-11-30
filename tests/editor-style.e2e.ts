/**
 * Browser seam: the Style note — the controls a selection can use, the value a pick
 * writes to every selected Element, the one undo step a pick is, and the Scene
 * default roughness the status bar sets. Asserted on the saved Scene.
 */
import { test } from '@e2e-dev/web';
import { afterAll, expect } from 'e2e';
import {
  EMPTY,
  MIXED,
  THREE,
  clickScene,
  expectSvgMatchesCli,
  openEditor,
  openNewScene,
  savedScene,
  settle,
} from './helpers.ts';
import type { Point, Ui, View } from './helpers.ts';
import { shot } from './pixels.ts';
import type { Rect } from './pixels.ts';
import { SCENE_SOURCE, MIXED_SOURCE, THREE_SOURCE, control } from './editor-shared.ts';
import { removeTempFolders } from '../test/temp.ts';

afterAll(removeTempFolders);

/** None of these controls is offered: the buttons themselves are absent. */
async function expectNoControl(ui: Ui, names: readonly string[]): Promise<void> {
  for (const name of names) {
    expect(await control(ui, name).count(), name).toBe(0);
  }
}

test('the Style note is open only while something is selected', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': SCENE_SOURCE } }, 'scene.json');

  await expect(ui.screen.getByRole('dialog', 'Style')).toBeHidden();

  await clickScene(ui, { x: 100, y: 80 });
  await expect(ui.screen.getByRole('dialog', 'Style')).toBeVisible();

  await ui.browser.keyboard.press('Escape');
  await expect(ui.screen.getByRole('dialog', 'Style')).toBeHidden();
});

/**
 * The bare paper under the note's own border at 1280×510: the note rests at its
 * right edge, 16px in and 220 wide, and its cap is the window's 510 less 44, so
 * its card runs 1044…1264 across and 22…489 down. A row the note cannot show
 * but hangs below its border paints ink on that paper — from 489, the first row
 * under the border, down to 505, the last one above the focus ring the focused
 * canvas draws 4px inside the page's own edge.
 */
const BELOW_BORDER: Rect = { x: 1050, y: 489, width: 175, height: 17 };

/** The last rows the card has room to paint, just inside that border. */
const INSIDE_BORDER: Rect = { x: 1050, y: 450, width: 175, height: 30 };

/** A strip of the card's rows, low in its border: what the scroll moves through it. */
const ROWS_AT_BOTTOM: Rect = { x: 1050, y: 400, width: 175, height: 60 };

/** A point on the rows the note cannot show at that window: inside its border. */
const OVER_ROWS: Point = { x: 1150, y: 430 };

test('a note taller than the window scrolls its rows inside its border', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': THREE_SOURCE } }, 'scene.json');

  // Three Rectangles: the tallest note the Style note opens.
  await clickScene(ui, { x: 100, y: 70 }, [], THREE);
  await clickScene(ui, { x: 200, y: 220 }, ['Shift'], THREE);
  await clickScene(ui, { x: 430, y: 130 }, ['Shift'], THREE);
  await expect(screen.getByRole('dialog', 'Style')).toContainText('3 Elements');

  // The window shrinks to less than the rows need. The note keeps its cap and
  // scrolls what it cannot show, so no row of it hangs past its own border and
  // off the bottom of the page.
  await browser.setViewport({ width: 1280, height: 510 });
  await settle(ui);
  const page = await shot(ui);
  expect(page.darkCount(INSIDE_BORDER, 0.6), 'the note paints its rows down to its card').toBeGreaterThan(
    0,
  );
  expect(page.darkCount(BELOW_BORDER, 0.6), 'and none of them past its own border').toBe(0);

  // The rows it cannot show are a scroll away, not gone: a wheel inside the note's
  // border scrolls its own rows, so the strip of them the pointer rests on is not
  // the ink it was.
  await browser.mouse.move(OVER_ROWS.x, OVER_ROWS.y);
  const resting = (await shot(ui)).darkCount(ROWS_AT_BOTTOM, 0.6);
  await browser.mouse.wheel(0, 600);
  await settle(ui);
  expect(
    (await shot(ui)).darkCount(ROWS_AT_BOTTOM, 0.6),
    'the wheel scrolls the rows the note cannot show',
  ).not.toBe(resting);

  // And the row that scrolled into the card is a control a person presses: three
  // Rectangles 100, 80 and 60 wide, their outer edges kept where they are, come to
  // even 90px gaps, so the middle one starts at 230 — the pick the saved Scene keeps.
  await control(ui, 'Spread: horizontal').click();
  const scene = await savedScene(ui);
  expect(scene.elements.map((element) => element.x)).toEqual([40, 230, 400]);
});

test('the note names the one Text a new Scene holds, once it is placed', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openNewScene(ui, { A: {} }, 'fresh.json');

  await browser.keyboard.press('t');
  await clickScene(ui, { x: 100, y: 80 }, [], EMPTY);
  const field = screen.getByRole('textbox', { name: 'Text' });
  await field.pressSequentially('hi');
  await field.press('Escape');

  // One Text, placed: the note that is open on it names that one Text, and does
  // not count the Text it was typed into beside the one it made.
  const note = screen.getByRole('dialog', 'Style');
  await expect(note).toContainText('Text');
  await expect(note).not.toContainText('Elements');
});

test('every style control changes the selected Element in the saved Scene', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': SCENE_SOURCE } }, 'scene.json');
  await clickScene(ui, { x: 100, y: 80 });

  // One pick per row, each its own autosaved edit; the Scene after all of them
  // is what proves none was lost or written over another.
  await control(ui, 'Rough: cartoonist').click();
  await control(ui, 'Weight: extra').click();
  await control(ui, 'Line: dotted').click();
  await control(ui, 'Fill: cross').click();
  await control(ui, 'Grey: grey 5').click();
  await control(ui, 'Tone: muted').click();
  await control(ui, 'Corners: round').click();

  const scene = await savedScene(ui);
  const box = scene.elements.find((element) => element.id === 'a');
  expect({
    roughness: box?.roughness,
    stroke: box?.stroke,
    fill: box?.fill,
    tone: box?.tone,
    corners: box?.corners,
  }).toEqual({
    roughness: 2,
    stroke: { width: 'extra', style: 'dotted' },
    fill: { kind: 'cross-hatch', grey: 5 },
    tone: 'muted',
    corners: 'round',
  });
  // A style is not a move: the box stays where it was.
  expect({ x: box?.x, y: box?.y, width: box?.width, height: box?.height }).toEqual({
    x: 40,
    y: 40,
    width: 120,
    height: 80,
  });
  await expectSvgMatchesCli(ui);
});

test('the menu offers only the controls the selection can use', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': MIXED_SOURCE } }, 'scene.json');

  // An arrow is a stroke: heads and the corners its bends turn by, no fill, and
  // words that take a size and an alignment of their own on the block the shaft
  // gives them.
  await clickScene(ui, { x: 200, y: 280 }, [], MIXED);
  await expect(control(ui, 'Head start: dot')).toBeVisible();
  await expect(control(ui, 'Head end: bar')).toBeVisible();
  await expect(control(ui, 'Rough: cartoonist')).toBeVisible();
  await expect(control(ui, 'Align: centre')).toBeVisible();
  await expect(control(ui, 'Corners: sharp')).toBeVisible();
  await expectNoControl(ui, ['Fill: hachure', 'Grey: grey 5']);

  await control(ui, 'Head start: dot').click();
  await control(ui, 'Head end: bar').click();
  let scene = await savedScene(ui);
  expect(scene.elements.find((element) => element.id === 'shaft')?.heads).toEqual({
    start: 'dot',
    end: 'bar',
  });

  // A Text is only words: no stroke to widen and no corners to round, but a size
  // and an alignment.
  await clickScene(ui, { x: 277, y: 110 }, [], MIXED);
  await expect(control(ui, 'Size: L')).toBeVisible();
  await expect(control(ui, 'Align: centre')).toBeVisible();
  await expectNoControl(ui, ['Rough: cartoonist', 'Weight: extra', 'Corners: round']);

  await control(ui, 'Size: L').click();
  await control(ui, 'Align: centre').click();
  scene = await savedScene(ui);
  const word = scene.elements.find((element) => element.id === 'word');
  expect({ fontSize: word?.fontSize, textAlign: word?.textAlign }).toEqual({
    fontSize: 'L',
    textAlign: 'center',
  });
});

test('the Size row shows each size’s own letter, in boxes that share one line', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await ui.browser.setViewport({ width: 1280, height: 800 });
  await openEditor(ui, { A: { 'scene.json': MIXED_SOURCE } }, 'scene.json');
  await clickScene(ui, { x: 277, y: 110 }, [], MIXED);
  await expect(control(ui, 'Size: L')).toBeVisible();
  await settle(ui);

  // The bottom left of the note, on a Text's note at 1280×800: the row's four
  // boxes, named by where the sweep of them starts and ends. An unpressed box
  // holds one letter in the page's quiet grey, and its bed — `--line` over paper
  // — is far paler than the ink this threshold counts, so what the box counts is
  // its letter and nothing of the box it sits in.
  const FIRST: Rect = { x: 1062, y: 414, width: 38, height: 17 };
  const SECOND: Rect = { x: 1110, y: 414, width: 38, height: 17 };
  const ROW: Rect = { x: 1058, y: 408, width: 193, height: 28 };
  const page = await shot(ui);
  expect(page.darkCount(FIRST, 0.7), 'the first box shows its S').toBeGreaterThan(0);
  expect(page.darkCount(SECOND, 0.7), 'and the next shows its M').toBeGreaterThan(0);
  // The four boxes stand on one line: the row's ink is no taller than a box.
  expect(page.darkBounds(ROW, 0.6)!.height, 'four boxes on one line').toBeLessThan(30);
});

test('Align is offered for words and boxes, a shaft’s Label among them', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': MIXED_SOURCE } }, 'scene.json');

  // An ellipse's Label, a Text and a shaft's Label all take an alignment: one
  // pick writes it into every Element in the selection, the shaft included.
  await clickScene(ui, { x: 120, y: 110 }, [], MIXED);
  await clickScene(ui, { x: 277, y: 110 }, ['Shift'], MIXED);
  await clickScene(ui, { x: 200, y: 280 }, ['Shift'], MIXED);
  await expect(control(ui, 'Align: right')).toBeVisible();
  await control(ui, 'Align: right').click();
  const scene = await savedScene(ui);
  const saved = new Map(scene.elements.map((element) => [element.id, element]));
  expect([
    saved.get('oval')?.textAlign,
    saved.get('word')?.textAlign,
    saved.get('shaft')?.textAlign,
  ]).toEqual(['right', 'right', 'right']);
});

test('a pick writes to every selected Element, and a row that shares no value says mixed', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': SCENE_SOURCE } }, 'scene.json');
  await clickScene(ui, { x: 100, y: 80 });
  await clickScene(ui, { x: 250, y: 110 }, ['Shift']);

  // `a` and `b` are both bold and sharp, and disagree on line and tone.
  await expect(control(ui, 'Rough: artist')).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['Line', 'Tone']) {
    await expect(ui.screen.getByRole('group', name).getByText('mixed')).toBeVisible();
  }
  await expect(control(ui, 'Line: solid')).not.toHaveAttribute('aria-pressed', 'true');

  await control(ui, 'Tone: ink').click();
  await control(ui, 'Line: dotted').click();

  const scene = await savedScene(ui);
  const saved = new Map(scene.elements.map((element) => [element.id, element]));
  expect(saved.get('a')?.tone).toBe('ink');
  expect(saved.get('b')?.tone).toBe('ink');
  expect(saved.get('a')?.stroke).toEqual({ width: 'bold', style: 'dotted' });
  expect(saved.get('b')?.stroke).toEqual({ width: 'bold', style: 'dotted' });
});

test('the status bar sets the Scene default roughness, and only new Elements take it', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': SCENE_SOURCE } }, 'scene.json');

  await ui.screen.getByRole('button', 'rough artist').click();
  await expect(ui.screen.getByRole('button', 'rough cartoonist')).toBeVisible();

  const scene = await savedScene(ui);
  expect(scene.defaults?.roughness).toBe(2);
  // The Elements in the Scene carry their own resolved style, so they keep it.
  expect(scene.elements.map((element) => element.roughness)).toEqual([1, 1]);
});

test('a style pick is one undo step', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': SCENE_SOURCE } }, 'scene.json');

  await clickScene(ui, { x: 100, y: 80 });
  await control(ui, 'Rough: cartoonist').click();
  expect((await savedScene(ui)).elements[0]?.roughness).toBe(2);

  await ui.browser.keyboard.press('Meta+z');
  expect((await savedScene(ui)).elements[0]?.roughness).toBe(1);
});

test('a Space on a focused control picks it, as Enter does', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': SCENE_SOURCE } }, 'scene.json');
  await clickScene(ui, { x: 100, y: 80 });

  // A Space the pointer never panned with belongs to the button the focus sits
  // on, the note's as the rail's: the pick it makes is the edit a click makes.
  await control(ui, 'Rough: cartoonist').focus();
  await browser.keyboard.press('Space');
  expect((await savedScene(ui)).elements[0]?.roughness).toBe(2);
});

test('the roughness label stays quiet and the value is in ink', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await ui.browser.setViewport({ width: 1366, height: 768 });
  await openEditor(ui, { A: { 'scene.json': SCENE_SOURCE } }, 'scene.json');
  await expect(ui.screen.getByRole('button', 'rough artist')).toBeVisible();

  // The bottom left corner, one line of what the view is doing: Grid — pressed,
  // so in ink too — then `rough artist`. The label is the page's quiet grey and
  // the value is the near black of the ink, so a threshold between the two counts
  // the word that answers and nothing of the word that asks.
  const LABEL: Rect = { x: 50, y: 730, width: 34, height: 20 };
  const VALUE: Rect = { x: 84, y: 730, width: 34, height: 20 };
  const page = await shot(ui);
  expect(page.darkCount(LABEL, 0.3)).toBe(0);
  expect(page.darkCount(VALUE, 0.3)).toBeGreaterThan(0);
});

/**
 * A box that holds the page still: its 800×560 page fits 1:1 into a 1280×800
 * window, so a Scene point is its own page point in the views below.
 */
const PAGE = { id: 'page', type: 'rectangle', x: 0, y: 0, width: 800, height: 560 };

/** An arrow and a line through two points each, and an ellipse beside them. */
const CORNERS_SCENE = {
  version: 1,
  title: 'Two shafts',
  defaults: { roughness: 1 },
  elements: [
    PAGE,
    {
      id: 'flat',
      type: 'arrow',
      points: [
        { x: 100, y: 120 },
        { x: 500, y: 120 },
      ],
      heads: { start: 'none', end: 'none' },
    },
    {
      id: 'plain',
      type: 'line',
      points: [
        { x: 100, y: 220 },
        { x: 500, y: 220 },
      ],
    },
    { id: 'oval', type: 'ellipse', x: 100, y: 320, width: 120, height: 80 },
  ],
};
const CORNERS_SOURCE = JSON.stringify(CORNERS_SCENE, null, 2);

/** The view `CORNERS_SCENE` lands in: its page centred at 1:1. */
const CORNERS: View = { zoom: 1, panX: 240, panY: 120 };

test('Corners is offered for a two-point arrow and for a line', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': CORNERS_SOURCE } }, 'scene.json');

  await clickScene(ui, { x: 300, y: 120 }, [], CORNERS);
  await expect(control(ui, 'Corners: sharp')).toBeVisible();
  await expect(control(ui, 'Corners: round')).toBeVisible();

  await clickScene(ui, { x: 250, y: 220 }, [], CORNERS);
  await expect(control(ui, 'Corners: sharp')).toBeVisible();
  await expect(control(ui, 'Corners: round')).toBeVisible();
});

/** A box, and an arrow through a `round` bend point and a `sharp` one. */
const BENDED_SCENE = {
  version: 1,
  title: 'Bent',
  defaults: { roughness: 1 },
  elements: [
    PAGE,
    {
      id: 'bent',
      type: 'arrow',
      points: [
        { x: 100, y: 120 },
        { x: 300, y: 300, corner: 'round' },
        { x: 500, y: 120 },
        { x: 700, y: 300 },
      ],
      heads: { start: 'none', end: 'none' },
    },
    { id: 'box', type: 'rectangle', x: 560, y: 380, width: 120, height: 100 },
  ],
};
const BENDED_SOURCE = JSON.stringify(BENDED_SCENE, null, 2);

/** The view `BENDED_SCENE` lands in, worked out the same way. */
const BENDED: View = { zoom: 1, panX: 240, panY: 120 };

/** On the bent arrow's first run, on no other Element: where a press selects it. */
const BENT_ON = { x: 150, y: 165 };

/** A saved point, with the `corner` a Scene file may or may not write on it. */
type SavedPoint = { x: number; y: number; corner?: string };

/** The bent arrow's points as the file holds them, before and after a Corners pick. */
const BENT_MIXED: SavedPoint[] = [
  { x: 100, y: 120 },
  { x: 300, y: 300, corner: 'round' },
  { x: 500, y: 120 },
  { x: 700, y: 300 },
];
const BENT_ROUND: SavedPoint[] = [
  { x: 100, y: 120 },
  { x: 300, y: 300 },
  { x: 500, y: 120 },
  { x: 700, y: 300 },
];

/** The bent arrow as the file holds it: its own corners, and its points. */
async function bentShaft(ui: Ui): Promise<{ corners: string | undefined; points: SavedPoint[] }> {
  const shaft = (await savedScene(ui)).elements.find((element) => element.id === 'bent');
  return { corners: shaft?.corners, points: shaft?.points ?? [] };
}

test('a shaft whose bend points turn by both corners says mixed', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': BENDED_SOURCE } }, 'scene.json');

  await clickScene(ui, BENT_ON, [], BENDED);
  // Its one written point is `round`, and the one after it takes the Element's
  // `sharp`: a shaft that turns both ways between its ends.
  await expect(ui.screen.getByRole('group', 'Corners').getByText('mixed')).toBeVisible();
  await expect(control(ui, 'Corners: round')).not.toHaveAttribute('aria-pressed', 'true');
  await expect(control(ui, 'Corners: sharp')).not.toHaveAttribute('aria-pressed', 'true');
});

test('a Corners pick clears every bend point’s own corner, in one undo step', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': BENDED_SOURCE } }, 'scene.json');
  await clickScene(ui, BENT_ON, [], BENDED);

  // One click resets the mixed shaft: the Element turns `round` and no point
  // writes a corner of its own any more.
  await control(ui, 'Corners: round').click();
  expect(await bentShaft(ui)).toEqual({ corners: 'round', points: BENT_ROUND });

  // One undo brings both back, so the pick was a single step.
  await ui.browser.keyboard.press('Meta+z');
  expect(await bentShaft(ui)).toEqual({ corners: 'sharp', points: BENT_MIXED });
});

test('a rectangle and a shaft in one selection share the Corners row', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': BENDED_SOURCE } }, 'scene.json');

  await clickScene(ui, { x: 620, y: 430 }, [], BENDED);
  await clickScene(ui, BENT_ON, ['Shift'], BENDED);

  // The box is `sharp` and the shaft is mixed, so the row is offered and says so.
  await expect(ui.screen.getByRole('group', 'Corners').getByText('mixed')).toBeVisible();

  // One pick writes both: the box turns `round`, the shaft too, and no point of
  // it keeps a corner of its own.
  await control(ui, 'Corners: round').click();
  const scene = await savedScene(ui);
  const saved = new Map(scene.elements.map((element) => [element.id, element]));
  expect(saved.get('box')?.corners).toBe('round');
  expect({ corners: saved.get('bent')?.corners, points: saved.get('bent')?.points ?? [] }).toEqual({
    corners: 'round',
    points: BENT_ROUND,
  });
});

test('an ellipse in the selection hides the Corners row', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': CORNERS_SOURCE } }, 'scene.json');

  await clickScene(ui, { x: 300, y: 120 }, [], CORNERS);
  await expect(control(ui, 'Corners: round')).toBeVisible();

  // An ellipse has no corners to round, so it takes the row away from the arrow
  // it is selected with.
  await clickScene(ui, { x: 160, y: 360 }, ['Shift'], CORNERS);
  await expectNoControl(ui, ['Corners: sharp', 'Corners: round']);
});

test('undoing the Scene default roughness puts the status bar back', async ({ app, browser, screen }) => {
  const ui = { app, browser, screen };
  await openEditor(ui, { A: { 'scene.json': SCENE_SOURCE } }, 'scene.json');

  await ui.screen.getByRole('button', 'rough artist').click();
  await expect(ui.screen.getByRole('button', 'rough cartoonist')).toBeVisible();

  await ui.browser.keyboard.press('Meta+z');
  await expect(ui.screen.getByRole('button', 'rough artist')).toBeVisible();
  expect((await savedScene(ui)).defaults?.roughness).toBe(1);
});
