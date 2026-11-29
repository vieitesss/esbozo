/**
 * Browser seam: the Style note as a thing a person carries — its tape and its
 * paper carry it, a press on one of its buttons is still that button's pick,
 * Escape puts it back, a window that shrinks keeps it on the paper, the palette
 * row returns it to the right edge, and a drop makes the view clear it.
 *
 * Asserted on what the screen paints of a wash under the note and on the place
 * the page keeps, never on a box the page reports.
 */
import { test } from '@e2e-dev/web';
import { afterAll, expect } from 'e2e';
import { clickScene, drag, openEditor, settle } from './helpers.ts';
import type { Point, Ui, View } from './helpers.ts';
import { shot } from './pixels.ts';
import type { Rect } from './pixels.ts';
import { control } from './editor-shared.ts';
import { removeTempFolders } from '../test/temp.ts';

afterAll(removeTempFolders);

/**
 * A wash of solid ink over most of the page, and one small box on it to select.
 * The wash is the note's sensor: the note is nearly bare paper, so a patch of
 * wash gone pale is the note over it, and a patch gone dark again is the note
 * carried away.
 */
const WASH_SOURCE = JSON.stringify(
  {
    version: 1,
    title: 'Wash',
    defaults: { roughness: 0 },
    elements: [
      {
        id: 'wash',
        type: 'rectangle',
        x: 0,
        y: 0,
        width: 1040,
        height: 560,
        fill: { kind: 'solid', grey: 6 },
      },
      { id: 'mark', type: 'rectangle', x: 20, y: 20, width: 120, height: 80 },
    ],
  },
  null,
  2,
);

/** The wash as the frame fits it at 1280×800: one pixel a unit, its middle at the box's. */
const WASH_VIEW: View = { zoom: 1, panX: 120, panY: 120 };

/** The small box to select, in Scene units: clear of the note's right edge, so no pan follows. */
const MARK: Point = { x: 80, y: 60 };

/** The place the note rests at with nothing kept: its right edge, the box's middle. */
const RIGHT_EDGE: Rect = { x: 1055, y: 250, width: 100, height: 300 };

/** A patch of wash the resting note never covers, and the note covers once carried left. */
const LEFT: Rect = { x: 180, y: 430, width: 120, height: 150 };

/** The tape's middle at the note's resting place: where a hand takes the note. */
const TAPE: Point = { x: 1154, y: 195 };

/** The note's title line at its resting place: a point on its paper that no button is. */
const TITLE: Point = { x: 1150, y: 214 };

/**
 * What the wash reads and what the note's paper over it reads. The note is not
 * blank — its words and buttons keep a band of it well below bare paper — so the
 * two thresholds sit either side of both with room to spare.
 */
const PALED = 0.6;
const DARK = 0.45;

/** What a patch of the screen reads: 0 for solid ink, 1 for bare paper. */
async function band(ui: Ui, patch: Rect): Promise<number> {
  return (await shot(ui)).meanLuminance(patch);
}

/** The place the page keeps for the note's next start, or null while it keeps none. */
async function keptPlace(ui: Ui): Promise<{ x: number; y: number } | null> {
  const raw = await ui.browser.evaluate(() => localStorage.getItem('esbozo.style-note'));
  return raw === null ? null : (JSON.parse(raw) as { x: number; y: number });
}

/** The place page storage keeps for the note, or null while it keeps none. */
async function placeKept(ui: Ui, where: string): Promise<{ x: number; y: number }> {
  const kept = await keptPlace(ui);
  if (kept === null) {
    throw new Error(`no place was kept: ${where}`);
  }
  return kept;
}

/** A kept share of the box, within the slack a hand's own drop allows. */
function expectShare(kept: number, target: number, slack: number, message: string): void {
  expect(Math.abs(kept - target), message).toBeLessThan(slack);
}

/** Open the page again over the same folder, keeping the storage the page wrote. */
async function reopen(ui: Ui, files: Record<string, string>): Promise<void> {
  await ui.browser.reload();
  await ui.browser.evaluate((folder: Record<string, string>) => {
    const window_ = window as unknown as { __esbozoFolders?: unknown; __esbozoPicks?: unknown };
    window_.__esbozoFolders = { A: folder };
    window_.__esbozoPicks = ['A'];
    return true;
  }, files);
  await ui.screen.getByRole('button', /Open folder/).click();
  await ui.screen.getByRole('button', 'wash.json').click();
  await settle(ui);
}

/** The Scene open, one box selected, the note resting at its right edge. */
async function openWash(ui: Ui): Promise<Record<string, string>> {
  const files = { 'wash.json': WASH_SOURCE };
  await openEditor(ui, { A: files }, 'wash.json');
  await settle(ui);
  await clickScene(ui, MARK, [], WASH_VIEW);
  await settle(ui);
  return files;
}

test('the tape carries the note, and the place it lands at outlives a reload', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  const files = await openWash(ui);

  // The note rests at its right edge, over the wash, and the left of the page is
  // the wash a hand has not touched.
  expect(await band(ui, RIGHT_EDGE), 'the note rests at its right edge').toBeGreaterThan(PALED);
  expect(await band(ui, LEFT), 'nothing covers the left of the page').toBeLessThan(DARK);

  // A hand takes the tape and carries the note down and to the left.
  await drag(ui, TAPE, { x: 250, y: 500 });
  await settle(ui);
  expect(await band(ui, RIGHT_EDGE), 'the note left the right edge it rested at').toBeLessThan(DARK);
  expect(await band(ui, LEFT), 'the note rests where the hand dropped it').toBeGreaterThan(PALED);

  // The corner it was dropped at is the page's own place, as a share of the box:
  // 250 − 110 across, and its own middle down.
  const kept = await placeKept(ui, 'the drop kept no place');
  expectShare(kept.x, 140 / 1280, 0.01, 'the kept corner is the one the note was left at');
  expectShare(kept.y, 0.47, 0.07, 'the kept corner is the one the note was left at');

  // A fresh page starts the note where the last one left it.
  await reopen(ui, files);
  await clickScene(ui, MARK, [], WASH_VIEW);
  await settle(ui);
  expect(await band(ui, LEFT), 'a fresh page starts the note where it was left').toBeGreaterThan(PALED);
  expect(await band(ui, RIGHT_EDGE), 'and not at the right edge it once rested at').toBeLessThan(DARK);
});

test('a press on one of the note’s buttons is that button’s, however it wobbles', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openWash(ui);

  // A person presses a row's own button and their hand slips: the press is the
  // button's, and the note goes nowhere.
  await control(ui, 'Weight: extra').hover();
  await browser.mouse.down();
  await browser.mouse.move(TITLE.x, TITLE.y);
  await browser.mouse.up();
  await settle(ui);
  expect(await band(ui, RIGHT_EDGE), 'a press on a button is no grip on the note').toBeGreaterThan(PALED);
  expect(await keptPlace(ui), 'a press on a button keeps no place').toBeNull();
});

test('Escape in the middle of a drag puts the note back where it started', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openWash(ui);

  await drag(ui, TAPE, { x: 250, y: 500 }, 'left', async () => {
    await browser.keyboard.press('Escape');
    await settle(ui);
  });
  await settle(ui);
  expect(await band(ui, RIGHT_EDGE), 'Escape puts the note back at its right edge').toBeGreaterThan(PALED);
  expect(await band(ui, LEFT), 'and takes it off where the pointer had carried it').toBeLessThan(DARK);
  expect(await keptPlace(ui), 'a drag called off keeps no place').toBeNull();
});

test('a window that shrinks keeps the note on the paper, 16px in from the corner it was left at', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openWash(ui);

  // Dropped clear of every edge at the full size, so the shrink is what has to
  // put it back on the paper.
  await drag(ui, TAPE, { x: 1100, y: 300 });
  await settle(ui);
  expect(await band(ui, LEFT), 'the note rests clear of the page’s left').toBeLessThan(DARK);

  // The window shrinks: the corner is kept as a share of the box, and the note is
  // held 16px in from the edge it now hangs past.
  await browser.setViewport({ width: 900, height: 600 });
  await settle(ui);
  const right: Rect = { x: 890, y: 200, width: 9, height: 300 };
  const bottom: Rect = { x: 700, y: 590, width: 160, height: 9 };
  expect(await band(ui, right), 'the note hangs clear of the right edge').toBeLessThan(DARK);
  expect(await band(ui, bottom), 'the note hangs clear of the bottom edge').toBeLessThan(DARK);
  const held: Rect = { x: 700, y: 200, width: 160, height: 200 };
  expect(await band(ui, held), 'the note sits where the smaller box puts it').toBeGreaterThan(PALED);
});

test('the palette’s Style note row puts the note back at the right edge and forgets the place', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openWash(ui);

  await drag(ui, TAPE, { x: 250, y: 500 });
  await settle(ui);
  await placeKept(ui, 'the drop kept no place');

  const commands = ui.screen.getByRole('dialog', { name: 'Commands' });
  await browser.keyboard.press('q');
  await expect(commands).toBeVisible();
  await browser.keyboard.type('style note right edge');
  await browser.keyboard.press('Enter');
  await expect(commands).toBeHidden();
  await settle(ui);

  expect(await keptPlace(ui), 'the row forgets the place it was left at').toBeNull();
  expect(await band(ui, RIGHT_EDGE), 'the note is back at its right edge').toBeGreaterThan(PALED);
  expect(await band(ui, LEFT), 'and gone from where it was left').toBeLessThan(DARK);
});
