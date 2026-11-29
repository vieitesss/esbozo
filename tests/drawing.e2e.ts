/**
 * Browser seam: drawing, shortcuts, undo, duplicate and copy/paste in the editor.
 *
 * Same rules as the editor suites (`tests/editor-*.e2e.ts`): a person's input
 * only — the rail, the
 * pointer, the keys and the system clipboard — and the assertion is the Scene
 * the editor saves. No test here reads the DOM, an editor field or a class name,
 * so a refactor that keeps the behaviour cannot break one. No test here uses the
 * model either, so `pnpm e2e` still passes with no key set.
 *
 * The viewport and the fixtures put every Scene point at a fixed page point
 * (`VIEW`), so the pointer lands where the test means without reading a
 * transform.
 */
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  EMPTY,
  SCENE,
  SNAPPED,
  SNAPPED_SCENE,
  VIEW,
  at,
  browseFolder,
  clickScene,
  doubleClickScene,
  drag,
  dragBy,
  openEditor,
  savedFiles,
  savedScene,
  settle,
} from './helpers.ts';
import type { Folders, Ui, View } from './helpers.ts';
import type { Point } from './helpers.ts';
import { livePage, touchTap } from './cdp.ts';
import { shot } from './pixels.ts';
import type { Rect } from './pixels.ts';

const SCENE_SOURCE = JSON.stringify(SCENE, null, 2);
const SCENES: Folders = { A: { 'scene.json': SCENE_SOURCE } };
const SNAPPED_SOURCE = JSON.stringify(SNAPPED_SCENE, null, 2);
const EMPTY_SOURCE = JSON.stringify(
  { version: 1, title: 'Empty', defaults: {}, elements: [] },
  null,
  2,
);

/** Open a Scene from its folder, `scene.json` by default: two rectangles, `a` and `b`. */
async function open(ui: Ui, folders: Folders = SCENES, name = 'scene.json'): Promise<void> {
  await openEditor(ui, folders, name);
}

/** A spot on the empty canvas, clear of both rectangles. */
const PAPER: Point = { x: 420, y: 40 };

/** The page the drag in the cancelled-gesture test would have covered. */
const SWEPT: Rect = { x: 890, y: 340, width: 100, height: 100 };

/** How dark a page region is: the ink a person would see on it. */
async function ink(ui: Ui, region: Rect): Promise<number> {
  return (await shot(ui)).darkCount(region, 0.6);
}

/**
 * The secondary press a person makes with the right button, at a Scene point:
 * the page's fixture presses the primary button only, so it goes through the
 * browser's own mouse (`tests/cdp.ts`), as the point-menu suite does.
 */
async function rightClick(point: Point, view: View = VIEW): Promise<void> {
  const where = at(point, view);
  await livePage().mouse.click(where.x, where.y, { button: 'right' });
}

/** The Scene a test just saved, as a map by id. */
async function saved(ui: Ui, name = 'scene.json') {
  const scene = await savedScene(ui, name);
  return new Map(scene.elements.map((element) => [element.id, element]));
}

describe('the tools', () => {
  test('R draws a rectangle where it is dragged, and the tool goes back to Select', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('r');
    await drag(ui, at({ x: 60, y: 200 }), at({ x: 180, y: 300 }));

    const scene = await savedScene(ui);
    expect(scene.elements.length).toBe(3);
    const drawn = scene.elements[2];
    expect({
      type: drawn?.type,
      x: drawn?.x,
      y: drawn?.y,
      width: drawn?.width,
      height: drawn?.height,
    }).toEqual({ type: 'rectangle', x: 60, y: 200, width: 120, height: 100 });

    // The tool went back to Select: dragging the new box moves it, and no
    // second Element is drawn.
    await dragBy(ui, { x: 120, y: 250 }, 10, 10);
    const after = await savedScene(ui);
    expect(after.elements.length).toBe(3);
    expect(after.elements[2]?.x).toBe(70);
  });

  test('the rail draws every Element type, and a drawn Element takes the Scene defaults', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // Drawn clear of the room the docked note leaves, so a note that opens
    // with each new selection never moves the page under the next drag.
    const drawings: Array<[string, Point, Point]> = [
      ['Rectangle', { x: 40, y: 200 }, { x: 140, y: 280 }],
      ['Ellipse', { x: 160, y: 200 }, { x: 260, y: 280 }],
      ['Diamond', { x: 280, y: 200 }, { x: 380, y: 280 }],
      ['Arrow', { x: 40, y: 320 }, { x: 180, y: 380 }],
      ['Line', { x: 220, y: 320 }, { x: 360, y: 380 }],
    ];
    for (const [tool, from, to] of drawings) {
      await screen.getByRole('button', { name: tool }).click();
      await drag(ui, at(from), at(to));
    }

    const scene = savedScene(ui);
    const elements = (await scene).elements;
    expect(elements.map((element) => element.type)).toEqual([
      'rectangle',
      'rectangle',
      'rectangle',
      'ellipse',
      'diamond',
      'arrow',
      'line',
    ]);

    // An arrow and a line are exactly two free ends: Snap is #8's.
    expect(elements[5]?.points).toEqual([
      { x: 40, y: 320 },
      { x: 180, y: 380 },
    ]);
    expect(elements[6]?.points).toEqual([
      { x: 220, y: 320 },
      { x: 360, y: 380 },
    ]);
  });

  test('a drawn Element takes the Scene defaults, not the editor latest look', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    // An empty Scene whose defaults are all written out, so this judges
    // inheritance rather than the Scene's own fallbacks. The page is the empty
    // page, so the view is known here.
    const ROUGH_SCENE = {
      version: 1,
      title: 'Rough',
      defaults: {
        roughness: 0,
        stroke: { width: 'extra', style: 'dotted' },
        fill: { kind: 'none' },
        tone: 'muted',
        corners: 'round',
        fontSize: 'L',
        textAlign: 'right',
      },
      elements: [],
    };
    await openEditor(
      ui,
      { A: { 'rough.json': JSON.stringify(ROUGH_SCENE, null, 2) } },
      'rough.json',
    );
    const EMPTY = { zoom: 1, panX: 480, panY: 280 };

    await browser.keyboard.press('d');
    await drag(ui, at({ x: 40, y: 40 }, EMPTY), at({ x: 160, y: 120 }, EMPTY));

    const scene = await savedScene(ui, 'rough.json');
    const drawn = scene.elements[0];
    expect({
      type: drawn?.type,
      x: drawn?.x,
      y: drawn?.y,
      roughness: drawn?.roughness,
      stroke: drawn?.stroke,
      fill: drawn?.fill,
      tone: drawn?.tone,
    }).toEqual({
      type: 'diamond',
      x: 40,
      y: 40,
      roughness: 0,
      stroke: { width: 'extra', style: 'dotted' },
      fill: { kind: 'none', grey: 2 },
      tone: 'muted',
    });
  });

  test('a plain click with a box tool draws a default box, and with a stroke tool draws nothing', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('e');
    await clickScene(ui, PAPER);
    const one = await savedScene(ui);
    expect(one.elements.length).toBe(3);
    expect({
      type: one.elements[2]?.type,
      x: one.elements[2]?.x,
      y: one.elements[2]?.y,
      width: one.elements[2]?.width,
      height: one.elements[2]?.height,
    }).toEqual({ type: 'ellipse', x: 420, y: 40, width: 160, height: 100 });

    // A stroke needs a length to be seen, so a click with the line tool adds
    // nothing and writes nothing.
    await browser.keyboard.press('s');
    await clickScene(ui, { x: 620, y: 300 });
    const files = await savedFiles(ui);
    expect(JSON.parse(files['scene.json'] ?? '{}').elements.length).toBe(3);
  });

  test('the numbers 1–7 pick the rail tools in rail order', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // 4 is Diamond: whatever key was pressed before, this draws a diamond.
    await browser.keyboard.press('r');
    await browser.keyboard.press('4');
    await drag(ui, at(PAPER), at({ x: PAPER.x + 100, y: PAPER.y + 100 }));

    // 7 is Text: a click opens the words rather than drawing a box. The click
    // lands on paper with the note for the diamond still open (page 990, 600):
    // the note's row of labels and buttons reaches left to page 1042.
    await browser.keyboard.press('7');
    await clickScene(ui, { x: 520, y: 300 });
    const input = screen.getByRole('textbox', { name: 'Text' });
    await input.pressSequentially('rail order');
    await input.press('Escape');

    const scene = await savedScene(ui);
    expect(scene.elements.map((element) => element.type)).toEqual([
      'rectangle',
      'rectangle',
      'diamond',
      'text',
    ]);
  });

  test('a cancelled gesture draws nothing, and the preview it showed goes with it', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);
    const bare = await ink(ui, SWEPT);

    const from = at(PAPER);
    const to = { x: from.x + SWEPT.width, y: from.y + SWEPT.height };
    await browser.keyboard.press('r');
    await browser.mouse.move(from.x, from.y);
    await browser.mouse.down();
    await browser.mouse.move(to.x, to.y);
    await settle(ui);
    // What the pointer dragged is on the paper while the pointer is down.
    expect(await ink(ui, SWEPT)).toBeGreaterThan(bare + 100);

    // The browser takes the gesture over, the way a touch is taken over: a
    // cancellation, not a release.
    await browser.evaluate((point: Point) => {
      const target = document.elementFromPoint(point.x, point.y);
      target?.dispatchEvent(
        new PointerEvent('pointercancel', {
          pointerId: 1,
          clientX: point.x,
          clientY: point.y,
          bubbles: true,
        }),
      );
      return true;
    }, to);
    await settle(ui);

    // Only the finished gesture is a Scene: the preview is gone from the paper,
    // and the pointer coming up afterwards settles nothing.
    expect(await ink(ui, SWEPT)).toBe(bare);
    await browser.mouse.up();
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);
  });

  test('Escape drops a draw in flight, and the release that follows draws nothing', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);
    const bare = await ink(ui, SWEPT);

    const from = at(PAPER);
    const to = { x: from.x + SWEPT.width, y: from.y + SWEPT.height };
    await browser.keyboard.press('r');
    await browser.mouse.move(from.x, from.y);
    await browser.mouse.down();
    await browser.mouse.move(to.x, to.y);
    await settle(ui);
    expect(await ink(ui, SWEPT)).toBeGreaterThan(bare + 100);

    // Escape answers before the release: the preview goes, and the paper it
    // covered is paper again.
    await browser.keyboard.press('Escape');
    await settle(ui);
    expect(await ink(ui, SWEPT)).toBe(bare);

    // The release that follows draws nothing and selects nothing, so the file
    // is the file and no note was opened over the Scene.
    await browser.mouse.up();
    await settle(ui);
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);
    await expect(screen.getByRole('dialog', 'Style')).toBeHidden();

    // The tool is still in hand, and the next drag lands normally, as one step:
    // one undo is the Scene without it.
    await drag(ui, at(PAPER), to);
    expect((await savedScene(ui)).elements.length).toBe(3);
    await browser.keyboard.press('Meta+z');
    expect((await savedScene(ui)).elements.length).toBe(2);
  });

  test('Space pans with a tool in hand instead of placing an Element', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('r');
    await browser.keyboard.down('Space');
    await drag(ui, { x: 640, y: 400 }, { x: 700, y: 460 });
    await browser.keyboard.up('Space');

    // Panning is a view change: the Scene on disk is untouched.
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);
  });

  test('Space pan ends even when the release never arrives', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // Space goes down, then the page loses the focus: the release happens in
    // another window and never reaches this one.
    await browser.keyboard.press('r');
    await browser.keyboard.down('Space');
    await browser.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      return true;
    });
    await drag(ui, at(PAPER), at({ x: PAPER.x + 100, y: PAPER.y + 100 }));
    await browser.keyboard.up('Space');

    // The tool drew instead of panning, so the pan is over.
    expect((await savedScene(ui)).elements.length).toBe(3);
  });

  test('a Space pan ends on blur, with the pointer still down', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(ui);

    const hand = { x: 700, y: 600 };
    await browser.keyboard.down('Space');
    await browser.mouse.move(hand.x, hand.y);
    await browser.mouse.down();
    // 100 page pixels of pan, and then the focus goes: the pointer never came up.
    await browser.mouse.move(hand.x + 100, hand.y);
    await browser.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      return true;
    });
    await browser.mouse.move(hand.x + 300, hand.y);
    await browser.mouse.up();
    await browser.keyboard.up('Space');

    // What the view is left at is read back through the pointer: a box drawn at
    // page x = 900 lands at Scene x = 900 - 470 - 100. Had the pan gone on, it
    // would sit 300 pixels further out.
    await browser.keyboard.press('r');
    await drag(ui, { x: 900, y: 500 }, { x: 960, y: 540 });
    const drawn = (await savedScene(ui)).elements[2];
    expect({ x: drawn?.x, y: drawn?.y }).toEqual({ x: 330, y: 200 });
  });

  test('a Space pan ends when the page is hidden, with the pointer still down', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    const hand = { x: 700, y: 600 };
    await browser.keyboard.down('Space');
    await browser.mouse.move(hand.x, hand.y);
    await browser.mouse.down();
    await browser.mouse.move(hand.x + 100, hand.y);
    await browser.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      return true;
    });
    await browser.mouse.move(hand.x + 300, hand.y);
    await browser.mouse.up();
    await browser.keyboard.up('Space');

    // The same read back: one 100-pixel pan, and not a pixel more.
    await browser.keyboard.press('r');
    await drag(ui, { x: 900, y: 500 }, { x: 960, y: 540 });
    const drawn = (await savedScene(ui)).elements[2];
    expect({ x: drawn?.x, y: drawn?.y }).toEqual({ x: 330, y: 200 });
  });
});

describe('a shaft placed by clicking', () => {
  test('three clicks, the last a double-click, place a three-point arrow', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // Paper below both boxes, where no click lands on an Element to Snap to.
    const walk: Point[] = [
      { x: 60, y: 200 },
      { x: 120, y: 260 },
      { x: 200, y: 200 },
    ];
    await browser.keyboard.press('a');
    await clickScene(ui, walk[0]!);
    await clickScene(ui, walk[1]!);
    await doubleClickScene(ui, walk[2]!);

    // The three points a person clicked, in the order they clicked them, and
    // nothing else: the double-click's second click ends the place, it does not
    // add a fourth.
    const placed = (await savedScene(ui)).elements[2];
    expect(placed?.type).toBe('arrow');
    expect(placed?.points).toEqual(walk);
    expect(placed?.heads).toEqual({ start: 'none', end: 'arrow' });
    expect((await savedScene(ui)).elements.length).toBe(3);
    // A finished shaft is selected, as a drawn one is.
    await expect(screen.getByRole('dialog', 'Style')).toBeVisible();
  });

  test('Enter finishes the place at its last point, and the reach for the pointer goes', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    const walk: Point[] = [
      { x: 60, y: 200 },
      { x: 200, y: 200 },
    ];
    // The page under the segment the pointer would add, below both boxes and
    // clear of the two points already clicked.
    const reach: Rect = { x: 655, y: 520, width: 40, height: 90 };
    const bare = await ink(ui, reach);

    await browser.keyboard.press('a');
    await clickScene(ui, walk[0]!);
    await clickScene(ui, walk[1]!);
    // Between clicks the segment follows the pointer: a place is not a Scene yet,
    // so nothing of it is written while it is being made.
    const hold = at({ x: 200, y: 320 });
    await browser.mouse.move(hold.x, hold.y);
    await settle(ui);
    expect(await ink(ui, reach)).toBeGreaterThan(bare + 20);
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);

    await browser.keyboard.press('Enter');
    await settle(ui);
    // The two points a person clicked, and not the pointer's reach: Enter ends
    // the place where it was, and the reach goes with the preview.
    const placed = (await savedScene(ui)).elements[2];
    expect(placed?.points).toEqual(walk);
    expect(placed?.type).toBe('arrow');
    expect(await ink(ui, reach)).toBe(bare);
  });

  test('Escape finishes a placed line, and one point on its own is no shaft', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    const walk: Point[] = [
      { x: 60, y: 200 },
      { x: 120, y: 260 },
      { x: 200, y: 200 },
    ];
    // One point and then Escape: a shaft needs two distinct points to be seen, so
    // the place leaves the Scene — and the file — exactly as it found them.
    await browser.keyboard.press('s');
    await clickScene(ui, walk[0]!);
    await browser.keyboard.press('Escape');
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);

    // Three points and then Escape: the same shaft a double-click finishes, one
    // point short of the pointer's reach.
    await browser.keyboard.press('s');
    await clickScene(ui, walk[0]!);
    await clickScene(ui, walk[1]!);
    await clickScene(ui, walk[2]!);
    await browser.keyboard.press('Escape');

    const placed = (await savedScene(ui)).elements[2];
    expect(placed?.type).toBe('line');
    expect(placed?.points).toEqual(walk);
    expect(placed?.heads).toEqual({ start: 'none', end: 'none' });
    expect((await savedScene(ui)).elements.length).toBe(3);
  });

  test('a drag with the arrow tool still draws a two-point shaft', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('a');
    await drag(ui, at({ x: 60, y: 200 }), at({ x: 160, y: 260 }));

    // One gesture, two ends: dragging is not placing, and the release settles the
    // shaft it drew.
    const drawn = (await savedScene(ui)).elements[2];
    expect(drawn?.type).toBe('arrow');
    expect(drawn?.points).toEqual([
      { x: 60, y: 200 },
      { x: 160, y: 260 },
    ]);
  });

  test('one undo removes a whole placed shaft, and the Scene it was drawn on stays', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('a');
    await clickScene(ui, { x: 60, y: 200 });
    await clickScene(ui, { x: 120, y: 260 });
    await doubleClickScene(ui, { x: 200, y: 200 });
    expect((await savedScene(ui)).elements.length).toBe(3);

    // Every point of the place is one step: undo takes the shaft and leaves the
    // Scene it was drawn on, so a redo puts it back whole.
    await browser.keyboard.press('Meta+z');
    expect((await savedScene(ui)).elements.map((element) => element.type)).toEqual([
      'rectangle',
      'rectangle',
    ]);
    await browser.keyboard.press('Shift+Meta+z');
    expect((await savedScene(ui)).elements[2]?.points).toEqual([
      { x: 60, y: 200 },
      { x: 120, y: 260 },
      { x: 200, y: 200 },
    ]);
  });

  test('a placed shaft’s last end Snaps to the Element it was clicked on', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui, { A: { 'snapped.json': SNAPPED_SOURCE } }, 'snapped.json');

    // Two clicks on paper, then a double-click inside the second box: the end
    // Snaps to it as a dragged end does, and the point before it is a bend with
    // no Snap and no `corner` of its own. The click is the middle of the box, so
    // the Anchor it writes names the nearest outline point: the top edge, the
    // piece the walk reaches first.
    await browser.keyboard.press('a');
    await clickScene(ui, { x: 60, y: 200 }, [], SNAPPED);
    await clickScene(ui, { x: 200, y: 260 }, [], SNAPPED);
    await doubleClickScene(ui, { x: 360, y: 80 }, SNAPPED);

    const placed = (await savedScene(ui, 'snapped.json')).elements[3];
    expect(placed?.type).toBe('arrow');
    expect(placed?.points).toEqual([
      { x: 60, y: 200 },
      { x: 200, y: 260 },
      { x: 360, y: 40, snap: 'to', anchor: { x: 0.5, y: 0 } },
    ]);
  });

  test('a press on the rail leaves a shaft in hand as it is, and a pick from it ends the place', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    const walk: Point[] = [
      { x: 60, y: 200 },
      { x: 120, y: 260 },
    ];
    await browser.keyboard.press('a');
    await clickScene(ui, walk[0]!);
    await clickScene(ui, walk[1]!);

    // A press on the strip's own padding is a press on the page's chrome, and the
    // board never hears it (D5): the shaft in hand keeps the points it has and
    // nothing is written. Four pixels in from the strip's edge is its padding,
    // where the tiles start eight in, and the release under the click slop picks
    // no tool either.
    await screen.getByRole('navigation', { name: 'Tools' }).click({ position: { x: 4, y: 30 } });
    await settle(ui);
    const written = await savedFiles(ui);
    expect(Object.keys(written).sort(), 'a press on the rail writes nothing').toEqual(['scene.json']);
    expect(
      (JSON.parse(written['scene.json']!) as { elements: unknown[] }).elements.length,
      'the shaft in hand is not committed',
    ).toBe(2);
    expect(
      await screen.getByRole('button', { name: 'Arrow', exact: true }).getAttribute('aria-pressed'),
      'the shaft is still in hand',
    ).toBe('true');

    // The place is where the press found it: the click after it puts its next
    // point down, and Enter ends the shaft there.
    await clickScene(ui, { x: 200, y: 300 });
    await browser.keyboard.press('Enter');
    const placed = (await savedScene(ui)).elements[2];
    expect(placed?.type).toBe('arrow');
    expect(placed?.points).toEqual([...walk, { x: 200, y: 300 }]);

    // Picking a tool from the rail ends the place as the keys end it: the shaft
    // lands at its last point — two points are a shaft, and no press of the rail
    // beforehand had already saved one — and the tile is the tool in hand after.
    await browser.keyboard.press('a');
    await clickScene(ui, { x: 80, y: 340 });
    await clickScene(ui, { x: 160, y: 380 });
    await screen.getByRole('button', { name: 'Rectangle', exact: true }).click();
    const after = await savedScene(ui);
    expect(after.elements[3]?.points).toEqual([
      { x: 80, y: 340 },
      { x: 160, y: 380 },
    ]);
    expect(
      await screen.getByRole('button', { name: 'Rectangle', exact: true }).getAttribute('aria-pressed'),
      'the pick is the tool in hand',
    ).toBe('true');

    // One point is no shaft, so a pick that ends a place there saves nothing: a
    // half-placed shaft is never written by the tool it made room for.
    await browser.keyboard.press('a');
    await clickScene(ui, { x: 80, y: 400 });
    await screen.getByRole('button', { name: 'Ellipse', exact: true }).click();
    const half = await savedScene(ui);
    expect(half.elements.length, 'one point is no shaft').toBe(4);
  });

  test('a secondary press mid-place puts down no point and finishes nothing', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('a');
    await clickScene(ui, { x: 60, y: 200 });
    // A right press is the point menu's at most: it is no point of the shaft in
    // hand, and its release neither puts one down nor finishes the place.
    await rightClick({ x: 200, y: 200 });
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);

    // Enter still finishes the place, at the one point it put down: one point is
    // no shaft, so the Scene and its file stay exactly as they were.
    await browser.keyboard.press('Enter');
    expect((await savedScene(ui)).elements.length).toBe(2);
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);
  });

  test('a double-click on the place’s first point ends it, and one point is no shaft', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('a');
    await doubleClickScene(ui, { x: 60, y: 200 });
    // The double-click the shaft started with finishes it: one point is no
    // shaft, so nothing is drawn and the Scene keeps the file it came from.
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);

    // The place is over and the tool is back to Select: the clicks after it pick
    // no points, so Enter has no shaft to finish either.
    await clickScene(ui, { x: 120, y: 260 });
    await clickScene(ui, { x: 200, y: 200 });
    await browser.keyboard.press('Enter');
    expect((await savedScene(ui)).elements.length).toBe(2);
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);
  });

  test('a placed end decides its Snap where the pointer came up, not where the point rounds to', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // A quarter of a pixel outside the first box's left edge: the point the Scene
    // stores is (40, 80), the edge itself, so only the release as it came up can
    // tell an end beside the box from an end on it.
    const beside: Point = { x: 39.75, y: 80 };

    // Dragged, that release is beside the box: the end stays free.
    await browser.keyboard.press('a');
    await drag(ui, at({ x: 60, y: 200 }), at(beside));
    expect((await savedScene(ui)).elements[2]?.points).toEqual([
      { x: 60, y: 200 },
      { x: 40, y: 80 },
    ]);

    // Placed, the same release makes the same end: the rounding is for the file,
    // not for the Element the end lands beside.
    await browser.keyboard.press('a');
    await clickScene(ui, { x: 60, y: 200 });
    await clickScene(ui, beside);
    await browser.keyboard.press('Enter');
    expect((await savedScene(ui)).elements[3]?.points).toEqual([
      { x: 60, y: 200 },
      { x: 40, y: 80 },
    ]);
  });

  test('a zoom mid-place starts the clicks over, so the next click is a point', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    const walk: Point[] = [
      { x: 60, y: 200 },
      { x: 120, y: 200 },
    ];
    await browser.keyboard.press('a');
    await clickScene(ui, walk[0]!);
    await clickScene(ui, walk[1]!);

    // A wheel zoom carries the page under the pointer, so three screen pixels
    // away is more than the click's own slop in the Scene: the click after it is
    // no half of a double-click with the one before it.
    const last = at(walk[1]!);
    await browser.mouse.move(last.x, last.y);
    await browser.mouse.wheel(0, 240);
    await clickScene(ui, { x: walk[1]!.x + 3, y: walk[1]!.y });
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);

    // The place is still in hand, with the point the zoomed page put under the
    // pointer, and Enter finishes the three of them.
    await browser.keyboard.press('Enter');
    const placed = (await savedScene(ui)).elements[2];
    expect(placed?.points?.length).toBe(3);
    expect(placed?.points?.[1]).toEqual(walk[1]);
    expect(placed?.points?.[2]).toEqual({ x: 124, y: walk[1]!.y });
  });

  test('a Shift press that lets go before the release is no half of a click pair', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // Shift is the press's own while it is down, not the release's: letting go of
    // it before the button comes up still makes this a Shift press, and a Shift
    // press pairs with nothing. The place stays in hand, so the click a pixel
    // later — inside the click's slop — is its second point, not the pair that
    // ends it.
    await browser.keyboard.press('a');
    const first = at({ x: 60, y: 200 });
    await browser.keyboard.down('Shift');
    await browser.mouse.move(first.x, first.y);
    await browser.mouse.down();
    await browser.keyboard.up('Shift');
    await browser.mouse.up();

    const near = at({ x: 62, y: 201 });
    await browser.mouse.move(near.x, near.y);
    await browser.mouse.down();
    await browser.mouse.up();
    await browser.keyboard.press('Enter');

    const placed = (await savedScene(ui)).elements[2];
    expect(placed?.type).toBe('arrow');
    expect(placed?.points).toEqual([
      { x: 60, y: 200 },
      { x: 62, y: 201 },
    ]);
  });
});

describe('a refused press', () => {
  test('a refused mouse press leaves a touch drag’s own release to the touch', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // Two pointers on one page: a finger carrying `a`, and the mouse, whose right
    // press is the point menu's and settles nothing. The refusal belongs to the
    // mouse alone, so the finger's release still settles its drag where it came
    // up — (80,80) carried to (95,100) moves `a` by (15,20) — and the mouse's own
    // release puts down nothing after it.
    const page = livePage();
    const cdp = await page.context().newCDPSession(page);
    const from = at({ x: 80, y: 80 });
    const to = at({ x: 95, y: 100 });
    await page.mouse.move(to.x, to.y);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] });
    await page.mouse.down({ button: 'right' });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle(ui);

    const moved = (await saved(ui)).get('a');
    expect([moved?.x, moved?.y]).toEqual([55, 60]);

    await page.mouse.up({ button: 'right' });
    await settle(ui);
    const after = (await saved(ui)).get('a');
    expect([after?.x, after?.y]).toEqual([55, 60]);
  });
});

describe('Text typed in place', () => {
  test('T places a Text, the letters type instead of picking tools, and Escape commits', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('t');
    await clickScene(ui, { x: 420, y: 300 });
    // Every letter here is a tool shortcut: the input keeps them all.
    await screen.getByRole('textbox', { name: 'Text' }).pressSequentially('draw me');
    await screen.getByRole('textbox', { name: 'Text' }).press('Escape');

    const scene = await savedScene(ui);
    expect(scene.elements.length).toBe(3);
    const text = scene.elements[2];
    expect({ type: text?.type, x: text?.x, y: text?.y, content: text?.content }).toEqual({
      type: 'text',
      x: 420,
      y: 300,
      content: 'draw me',
    });

    // The tool is back on Select: a drag on `a` moves it.
    await dragBy(ui, { x: 100, y: 80 }, 5, 5);
    expect((await saved(ui)).get('a')?.x).toBe(45);
  });

  test('a finger tap with the Text tool places a Text that keeps the focus and saves', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // A finger, unlike the mouse, also makes the browser's own mouse press —
    // after the release the field opens on, which is the one that takes the
    // focus back off it.
    await browser.keyboard.press('t');
    await touchTap(at({ x: 420, y: 300 }));

    const field = screen.getByRole('textbox', { name: 'Text' });
    await expect(field).toBeFocused();
    await field.pressSequentially('by finger');
    await field.press('Escape');

    const scene = await savedScene(ui);
    expect(scene.elements.length).toBe(3);
    const text = scene.elements[2];
    expect({ type: text?.type, x: text?.x, y: text?.y, content: text?.content }).toEqual({
      type: 'text',
      x: 420,
      y: 300,
      content: 'by finger',
    });
  });

  test('a finger double tap on a Text edits it, and a tap elsewhere leaves the words', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('t');
    await clickScene(ui, { x: 420, y: 300 });
    await screen.getByRole('textbox', { name: 'Text' }).pressSequentially('first');
    await screen.getByRole('textbox', { name: 'Text' }).press('Escape');

    // Two taps on the words are the double click that opens them, and the second
    // one's own mouse press is what used to take the focus back off the field.
    const placed = (await savedScene(ui)).elements[2];
    const middle = {
      x: (placed?.x ?? 0) + (placed?.width ?? 0) / 2,
      y: (placed?.y ?? 0) + (placed?.height ?? 0) / 2,
    };
    await touchTap(at(middle));
    await touchTap(at(middle));
    const field = screen.getByRole('textbox', { name: 'Text' });
    await expect(field).toBeFocused();
    await field.pressSequentially(' first');

    // A finger on bare paper is the click away that leaves the words, as the
    // mouse's is: the session ends and the Scene keeps what was typed.
    await touchTap(at({ x: 700, y: 500 }));

    const scene = await savedScene(ui);
    expect(scene.elements.length).toBe(3);
    expect(scene.elements[2]?.content).toBe('first first');
  });

  test('Enter on an empty line commits, and an empty Text leaves nothing behind', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.keyboard.press('t');
    await clickScene(ui, { x: 420, y: 300 });
    const input = screen.getByRole('textbox', { name: 'Text' });
    await input.pressSequentially('first line');
    await input.press('Enter');
    await input.pressSequentially('second line');

    // A click elsewhere commits what is typed.
    await clickScene(ui, { x: 700, y: 500 });
    const scene = await savedScene(ui);
    expect(scene.elements.length).toBe(3);
    expect(scene.elements[2]?.content).toBe('first line\nsecond line');

    // A Text with no words in it is discarded, and nothing is written.
    const files = await savedFiles(ui);
    await browser.keyboard.press('t');
    await clickScene(ui, { x: 700, y: 300 });
    await screen.getByRole('textbox', { name: 'Text' }).press('Enter');
    await browser.keyboard.press('Escape');
    expect((await savedFiles(ui))['scene.json']).toBe(files['scene.json']);
  });

  test('a Text the Scene cannot hold is refused, and nothing is written', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // U+0001 cannot go in the SVG, so the Scene's own parser refuses it.
    await browser.keyboard.press('t');
    await clickScene(ui, { x: 420, y: 300 });
    const input = screen.getByRole('textbox', { name: 'Text' });
    await input.fill('above\u0001below');
    await input.press('Escape');

    // The refusal is visible, and the Scene on disk was never touched.
    await expect(screen.getByRole('status')).toContainText('XML');
    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);
  });
});

describe('shortcuts that edit', () => {
  test('X, Backspace and Delete remove the selection, and undo brings it back', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await clickScene(ui, { x: 100, y: 80 });
    await browser.keyboard.press('x');
    expect((await savedScene(ui)).elements.map((element) => element.id)).toEqual(['b']);

    await browser.keyboard.press('Meta+z');
    expect((await savedScene(ui)).elements.map((element) => element.id)).toEqual(['a', 'b']);

    await clickScene(ui, { x: 100, y: 80 });
    await browser.keyboard.press('Backspace');
    expect((await savedScene(ui)).elements.map((element) => element.id)).toEqual(['b']);

    await browser.keyboard.press('Meta+z');
    await clickScene(ui, { x: 100, y: 80 });
    await browser.keyboard.press('Delete');
    expect((await savedScene(ui)).elements.map((element) => element.id)).toEqual(['b']);
  });

  test('deleting an Element leaves no Snap to the Element that is gone', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui, { A: { 'snapped.json': SNAPPED_SOURCE } }, 'snapped.json');

    // `from` is the box the arrow's near end is Snapped to.
    await clickScene(ui, { x: 100, y: 80 }, [], SNAPPED);
    await browser.keyboard.press('x');

    // The arrow keeps its end where it was drawn; it only stops naming the box.
    const scene = await savedScene(ui, 'snapped.json');
    expect(scene.elements.map((element) => element.id)).toEqual(['to', 'link']);
    expect(scene.elements[1]?.points).toEqual([
      { x: 160, y: 80 },
      { x: 300, y: 80, snap: 'to' },
    ]);
  });

  test('undo and redo follow every change, one step per action', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // Draw, move, delete: three actions. The Element's id is the Scene's to
    // choose, so it is read back from the Scene rather than assumed.
    await browser.keyboard.press('r');
    // Narrow enough to stay clear of the docked Style menu, which would otherwise
    // pan the view and carry the page points this suite aims through with it.
    await drag(ui, at(PAPER), at({ x: PAPER.x + 50, y: PAPER.y + 100 }));
    const drawnId = (await savedScene(ui)).elements[2]?.id ?? '';
    expect(drawnId.length).toBeGreaterThan(0);
    await dragBy(ui, { x: PAPER.x + 25, y: PAPER.y + 50 }, 20, 0);
    await clickScene(ui, { x: 100, y: 80 });
    await browser.keyboard.press('x');
    // The delete's own bytes: a save is assembled in the frame after the edit,
    // so the file is read once the Scene it holds is the one the delete made.
    await expect
      .poll(async () => (await savedScene(ui)).elements.map((element) => element.id))
      .toEqual(['b', drawnId]);
    const afterDelete = (await savedFiles(ui))['scene.json'];

    await browser.keyboard.press('Meta+z');
    expect((await savedScene(ui)).elements.map((element) => element.id)).toEqual([
      'a',
      'b',
      drawnId,
    ]);
    await browser.keyboard.press('Meta+z');
    expect((await saved(ui)).get(drawnId)?.x).toBe(420);
    await browser.keyboard.press('Meta+z');
    expect((await savedScene(ui)).elements.map((element) => element.id)).toEqual(['a', 'b']);

    // Redo walks the same three steps back to the Scene that was saved.
    await browser.keyboard.press('Shift+Meta+z');
    expect((await saved(ui)).get(drawnId)?.x).toBe(420);
    await browser.keyboard.press('Shift+Meta+z');
    expect((await saved(ui)).get(drawnId)?.x).toBe(440);
    await browser.keyboard.press('Shift+Meta+z');
    await expect
      .poll(async () => (await savedFiles(ui))['scene.json'])
      .toBe(afterDelete);
  });

  test('a shortcut pressed mid-drag waits for the pointer: one Element, one undo step', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // A rectangle dragged with C pressed halfway: nothing may commit off the
    // half-drawn box, and the duplicate waits for the release.
    const from = at(PAPER);
    await browser.keyboard.press('r');
    await browser.mouse.move(from.x, from.y);
    await browser.mouse.down();
    await browser.mouse.move(from.x + 40, from.y + 40);
    await browser.keyboard.press('c');
    await browser.mouse.move(from.x + 120, from.y + 100);
    await browser.mouse.up();

    const scene = await savedScene(ui);
    expect(scene.elements.length).toBe(3);
    const drawn = scene.elements[2];
    expect({
      type: drawn?.type,
      x: drawn?.x,
      y: drawn?.y,
      width: drawn?.width,
      height: drawn?.height,
    }).toEqual({ type: 'rectangle', x: 420, y: 40, width: 120, height: 100 });

    // One gesture is one step: a single undo takes the whole drag back.
    await browser.keyboard.press('Meta+z');
    expect((await savedScene(ui)).elements.map((element) => element.id)).toEqual(['a', 'b']);
  });

  test('a burst of nudges is one undo step', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await clickScene(ui, { x: 100, y: 80 });
    await browser.keyboard.press('Shift+ArrowRight');
    await browser.keyboard.press('Shift+ArrowRight');
    await browser.keyboard.press('Shift+ArrowRight');
    expect((await saved(ui)).get('a')?.x).toBe(70);

    await browser.keyboard.press('Meta+z');
    expect((await saved(ui)).get('a')?.x).toBe(40);
  });

  test('C and Cmd+D duplicate the selection, offset and as one step', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await clickScene(ui, { x: 100, y: 80 });
    await browser.keyboard.press('c');

    const copied = await saved(ui);
    expect(copied.size).toBe(3);
    const copyId = [...copied.keys()].find((id) => id !== 'a' && id !== 'b') ?? '';
    expect({ type: copied.get(copyId)?.type, x: copied.get(copyId)?.x, y: copied.get(copyId)?.y }).toEqual({
      type: 'rectangle',
      x: 56,
      y: 56,
    });

    // Cmd+D duplicates the copy: one more Element, off the copy it came from.
    await browser.keyboard.press('Meta+d');
    const again = await saved(ui);
    expect(again.size).toBe(4);
    const secondId = [...again.keys()].find((id) => !copied.has(id)) ?? '';
    expect(again.get(secondId)?.x).toBe(72);

    // One undo takes both duplicates back: a duplicate is one step.
    await browser.keyboard.press('Meta+z');
    expect((await saved(ui)).size).toBe(3);
    await browser.keyboard.press('Meta+z');
    expect((await savedScene(ui)).elements.map((element) => element.id)).toEqual(['a', 'b']);
  });
});

describe('copy and paste', () => {
  test('copy in one Scene and paste in another keeps the style and renames the ids', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    const other = { version: 1, title: 'Other', defaults: { roughness: 1 }, elements: [] };
    await open(ui, {
      A: { 'scene.json': SCENE_SOURCE, 'other.json': JSON.stringify(other, null, 2) },
    });

    // `b` is the styled one: a solid grey fill and a dashed stroke.
    await clickScene(ui, { x: 250, y: 110 });
    await browser.keyboard.press('ControlOrMeta+c');

    await browseFolder(ui, 'A');
    await screen.getByRole('button', 'other.json').click();
    await browser.keyboard.press('ControlOrMeta+v');

    const scene = await savedScene(ui, 'other.json');
    expect(scene.elements.length).toBe(1);
    const pasted = scene.elements[0];
    expect({ type: pasted?.type, x: pasted?.x, y: pasted?.y }).toEqual({
      type: 'rectangle',
      x: 216,
      y: 76,
    });
    expect(pasted?.fill).toEqual({ kind: 'solid', grey: 4 });
    expect(pasted?.stroke).toEqual({ width: 'bold', style: 'dashed' });
    expect(pasted?.tone).toBe('muted');
  });

  test('paste carries the Elements as Scene JSON text, with new ids and its Snaps between copies', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui, { A: { 'scene.json': SCENE_SOURCE } });

    // A box and an arrow Snapped to it, copied off the clipboard as they are.
    const fragment = {
      version: 1,
      elements: [
        { id: 'target', type: 'rectangle', x: 400, y: 300, width: 100, height: 60 },
        {
          id: 'pointer',
          type: 'arrow',
          points: [
            { x: 380, y: 400 },
            { x: 450, y: 330, snap: 'target' },
          ],
          heads: { start: 'none', end: 'arrow' },
        },
      ],
    };
    await browser.evaluate(async (text: string) => {
      await navigator.clipboard.writeText(text);
      return true;
    }, JSON.stringify(fragment));

    await browser.keyboard.press('ControlOrMeta+v');
    const scene = await savedScene(ui);
    const added = scene.elements.slice(2);
    expect(added.map((element) => element.type)).toEqual(['rectangle', 'arrow']);
    // The pasted Elements are named fresh: not by the fragment's ids, and not by
    // any id this Scene already uses.
    const pastedIds = added.map((element) => element.id);
    expect(new Set(pastedIds).size).toBe(2);
    expect(pastedIds.includes('target') || pastedIds.includes('pointer')).toBe(false);
    expect(scene.elements.slice(0, 2).some((element) => pastedIds.includes(element.id))).toBe(false);
    // The copy is offset onto the page, and the arrow still points at the box
    // it was drawn on, by the box copy's new id.
    expect({ x: added[0]?.x, y: added[0]?.y }).toEqual({ x: 416, y: 316 });
    expect(added[1]?.points).toEqual([
      { x: 396, y: 416 },
      { x: 466, y: 346, snap: pastedIds[0] },
    ]);
  });

  test('a paste into a Scene without the Snap target keeps both ends free', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // An arrow that Snaps to an Element which is not being copied.
    const fragment = {
      version: 1,
      elements: [
        {
          id: 'pointer',
          type: 'arrow',
          points: [
            { x: 380, y: 400 },
            { x: 450, y: 330, snap: 'elsewhere' },
          ],
          heads: { start: 'none', end: 'arrow' },
        },
      ],
    };
    await browser.evaluate(async (text: string) => {
      await navigator.clipboard.writeText(text);
      return true;
    }, JSON.stringify(fragment));

    await browser.keyboard.press('ControlOrMeta+v');
    const scene = await savedScene(ui);
    expect(scene.elements[2]?.points).toEqual([
      { x: 396, y: 416 },
      { x: 466, y: 346 },
    ]);
  });

  test('a clipboard that is not a Scene fragment pastes nothing', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await browser.evaluate(async () => {
      await navigator.clipboard.writeText('just some notes, not a Scene');
      return true;
    });
    await browser.keyboard.press('ControlOrMeta+v');

    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);
  });

  test('a fragment of another version, a null version, or a bare array is not a fragment', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);
    const box = { id: 'stray', type: 'rectangle', x: 400, y: 300, width: 60, height: 40 };

    // Scene rejects version 42, so the fragment does; a bare array is not a
    // fragment at all, and a version that is there as null is not an omitted
    // one. No paste may touch the Scene.
    const fragments = [
      { version: 42, elements: [box] },
      { version: null, elements: [box] },
      [box],
    ];
    for (const fragment of fragments) {
      await browser.evaluate(async (payload: string) => {
        await navigator.clipboard.writeText(payload);
        return true;
      }, JSON.stringify(fragment));
      await browser.keyboard.press('ControlOrMeta+v');
    }

    expect((await savedFiles(ui))['scene.json']).toBe(SCENE_SOURCE);
  });

  test('a versionless fragment pastes, with ids of its own', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(ui);

    // No version, and ids this Scene does not use: the paste is the current
    // schema, and neither Element arrives under the id it was copied with.
    const fragment = {
      elements: [
        { id: 'left', type: 'rectangle', x: 400, y: 300, width: 60, height: 40 },
        { id: 'right', type: 'ellipse', x: 500, y: 300, width: 60, height: 40 },
      ],
    };
    await browser.evaluate(async (text: string) => {
      await navigator.clipboard.writeText(text);
      return true;
    }, JSON.stringify(fragment));

    await browser.keyboard.press('ControlOrMeta+v');
    const scene = await savedScene(ui);
    const added = scene.elements.slice(2);
    expect(added.map((element) => element.type)).toEqual(['rectangle', 'ellipse']);
    const ids = added.map((element) => element.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids.includes('left')).toBe(false);
    expect(ids.includes('right')).toBe(false);
    expect(scene.elements.slice(0, 2).map((element) => element.id)).toEqual(['a', 'b']);
  });

  test('a pasted copy takes an id of its own, not the one it was copied with', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui, { A: { 'from.json': EMPTY_SOURCE, 'to.json': EMPTY_SOURCE } }, 'from.json');

    // Draw the Element that is copied, so its id is whatever the editor makes
    // one, read back from the Scene it saved rather than assumed here.
    const from = at({ x: 100, y: 100 }, EMPTY);
    await browser.keyboard.press('r');
    await drag(ui, from, { x: from.x + 100, y: from.y + 60 });
    const source = await savedScene(ui, 'from.json');
    expect(source.elements.length).toBe(1);
    const copiedId = source.elements[0]?.id ?? '';
    expect(copiedId).not.toBe('');

    // The copy goes into an empty Scene, whose own ids start from nothing: the
    // paste must not hand the copy the id it arrived with.
    await browser.keyboard.press('ControlOrMeta+c');
    await browseFolder(ui, 'A');
    await screen.getByRole('button', 'to.json').click();
    await browser.keyboard.press('ControlOrMeta+v');

    const pasted = await savedScene(ui, 'to.json');
    expect(pasted.elements.length).toBe(1);
    expect(pasted.elements[0]?.id).not.toBe(copiedId);
    expect({
      type: pasted.elements[0]?.type,
      x: pasted.elements[0]?.x,
      y: pasted.elements[0]?.y,
    }).toEqual({ type: 'rectangle', x: 116, y: 116 });
  });

  test('a fragment at the edge of the view pastes where it can be seen', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui, { A: { 'empty.json': EMPTY_SOURCE } }, 'empty.json');

    // Ten of its sixteen pixels are on the page, so the +16 nudge would carry
    // the whole box past the right edge at x = 800: it is centred instead.
    const fragment = {
      version: 1,
      elements: [{ id: 'edge', type: 'rectangle', x: 790, y: 100, width: 16, height: 40 }],
    };
    await browser.evaluate(async (text: string) => {
      await navigator.clipboard.writeText(text);
      return true;
    }, JSON.stringify(fragment));

    await browser.keyboard.press('ControlOrMeta+v');
    const scene = await savedScene(ui, 'empty.json');
    expect(scene.elements.length).toBe(1);
    expect({ x: scene.elements[0]?.x, y: scene.elements[0]?.y }).toEqual({ x: 152, y: 100 });
  });

  test('a fragment from off the page pastes where it can be seen', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui, { A: { 'empty.json': EMPTY_SOURCE } }, 'empty.json');

    // Copied thousands of Scene units away: the +16 nudge would land it off
    // the page, so it is centred on the view instead. The empty page is fitted
    // 1:1 and centred, so the middle of the view is Scene (160, 120).
    const fragment = {
      version: 1,
      elements: [{ id: 'far', type: 'rectangle', x: 5000, y: 5000, width: 100, height: 60 }],
    };
    await browser.evaluate(async (text: string) => {
      await navigator.clipboard.writeText(text);
      return true;
    }, JSON.stringify(fragment));

    await browser.keyboard.press('ControlOrMeta+v');
    const scene = await savedScene(ui, 'empty.json');
    expect(scene.elements.length).toBe(1);
    expect({ x: scene.elements[0]?.x, y: scene.elements[0]?.y }).toEqual({ x: 110, y: 90 });
  });

  test('copying only a Snapped arrow carries both ends free', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    await open(
      ui,
      { A: { 'snapped.json': SNAPPED_SOURCE, 'other.json': EMPTY_SOURCE } },
      'snapped.json',
    );

    // `link` Snaps to two boxes it is copied without, so the fragment it
    // becomes has to parse on its own: a fragment with a Snap to a missing
    // target is not a Scene.
    await clickScene(ui, { x: 230, y: 80 }, [], SNAPPED);
    await browser.keyboard.press('ControlOrMeta+c');
    await browseFolder(ui, 'A');
    await screen.getByRole('button', 'other.json').click();
    await browser.keyboard.press('ControlOrMeta+v');

    const scene = await savedScene(ui, 'other.json');
    expect(scene.elements.length).toBe(1);
    expect(scene.elements[0]?.points).toEqual([
      { x: 176, y: 96 },
      { x: 316, y: 96 },
    ]);
  });

  test('undo does not reach back into a Scene that was open before', async ({ app, browser, screen }) => {
    const ui = { app, browser, screen };
    const other = { version: 1, title: 'Other', defaults: { roughness: 1 }, elements: [] };
    const otherSource = JSON.stringify(other, null, 2);
    await open(ui, { A: { 'scene.json': SCENE_SOURCE, 'other.json': otherSource } });

    await browser.keyboard.press('r');
    await drag(ui, at(PAPER), at({ x: PAPER.x + 60, y: PAPER.y + 60 }));
    await browseFolder(ui, 'A');
    await screen.getByRole('button', 'other.json').click();

    // The history belongs to the Scene it was recorded in.
    await browser.keyboard.press('Meta+z');
    expect((await savedFiles(ui))['other.json']).toBe(otherSource);
  });

  test('a copy pastes in another tab, because the clipboard is the system one', async ({
    app,
    browser,
    screen,
  }) => {
    const ui = { app, browser, screen };
    await open(ui);

    await clickScene(ui, { x: 100, y: 80 });
    await browser.keyboard.press('ControlOrMeta+c');

    // A second tab, with its own folder stub, and a paste typed into it.
    await browser.newTab();
    await browser.addInitScript({ path: 'tests/fake-file-system.js' });
    await app.open('/editor.html');
    await browser.evaluate((folders: Folders) => {
      const window_ = window as unknown as { __esbozoFolders: Folders; __esbozoPicks: string[] };
      window_.__esbozoFolders = folders;
      window_.__esbozoPicks = ['B'];
      return true;
    }, { B: { 'tab.json': JSON.stringify({ version: 1, title: 'Tab', defaults: {}, elements: [] }) } });
    await screen.getByRole('button', /Open folder/).click();
    await screen.getByRole('button', 'tab.json').click();
    await browser.keyboard.press('ControlOrMeta+v');

    const pasted = await savedScene(ui, 'tab.json', 'B');
    expect(pasted.elements.map((element) => [element.type, element.x, element.y])).toEqual([
      ['rectangle', 56, 56],
    ]);
  });
});
