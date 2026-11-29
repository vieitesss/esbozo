/**
 * Browser seam: the Style note as a thing a person carries — its tape and its
 * paper carry it, a press on one of its buttons is still that button's pick,
 * Escape puts it back, a window that shrinks keeps it on the paper even mid-drag,
 * a window that loses the focus or a finger the browser cancels mid-drag puts it
 * back, a selection that goes away mid-drag ends the drag, a second pointer on the
 * paper is refused, the palette row returns it to the right edge, and a drop
 * makes the view clear the selection it landed on.
 *
 * Asserted on what the screen paints of a wash under the note and on the place
 * the page keeps, never on a box the page reports.
 */
import { test } from '@e2e-dev/web';
import { afterAll, expect } from 'e2e';
import { NOTE, clickScene, drag, openEditor, savedFiles, savedScene, settle } from './helpers.ts';
import type { Point, Ui, View } from './helpers.ts';
import { blurPage, cancelTouch, livePage, touchCarry } from './cdp.ts';
import { shot } from './pixels.ts';
import type { Rect } from './pixels.ts';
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

/** The place page storage keeps for the note; throws when it kept none. */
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

/** A Scene open, nothing selected, the note resting at its right edge. */
async function openScene(ui: Ui, source: string, name: string): Promise<Record<string, string>> {
  const files = { [name]: source };
  await openEditor(ui, { A: files }, name);
  await settle(ui);
  return files;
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

  // A person presses a row's own button and their hand slips: the wobble stays
  // on the button's face and clears the slop a click allows, so the press is
  // that button's pick, and the note goes nowhere. e2e's own locator has no
  // point inside a node, so the slip is the page's.
  const weight = livePage().getByRole('button', { name: 'Weight: extra' });
  await weight.hover();
  await browser.mouse.down();
  await weight.hover({ position: { x: 5, y: 3 } });
  await weight.hover({ position: { x: 11, y: 6 } });
  await browser.mouse.up();
  await settle(ui);

  // The wobble did reach the button: the weight it names is the one the Scene
  // keeps, so the press was no grip the note took from it.
  const mark = (await savedScene(ui, 'wash.json')).elements.find((element) => element.id === 'mark');
  expect(mark?.stroke?.width, 'the wobbled press picks the weight it names').toBe('extra');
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

test('a window that loses the focus during a drag of the note puts it back', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openWash(ui);

  // The pointer a drag was following comes up in another window, so the drag ends
  // here rather than wait for a release it will never get.
  await drag(ui, TAPE, { x: 250, y: 500 }, 'left', async () => {
    await blurPage();
    await settle(ui);
  });
  await settle(ui);

  expect(await band(ui, RIGHT_EDGE), 'a blur puts the note back at its right edge').toBeGreaterThan(
    PALED,
  );
  expect(await band(ui, LEFT), 'and takes it off where the pointer had carried it').toBeLessThan(
    DARK,
  );
  expect(await keptPlace(ui), 'a blur keeps no place').toBeNull();
});

test('a finger the browser cancels during a drag of the note puts it back', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openWash(ui);

  // A finger presses the tape and carries the note most of the way to the left of
  // the page; the browser then takes the press over, as it does for a scroll, and
  // cancels it — a real `pointercancel`, with the pointer the drag really had.
  await touchCarry(TAPE, { x: 250, y: 500 }, 5);
  await cancelTouch();
  await settle(ui);

  expect(await band(ui, RIGHT_EDGE), 'a cancelled finger puts the note back').toBeGreaterThan(
    PALED,
  );
  expect(await band(ui, LEFT), 'and takes it off where the finger had carried it').toBeLessThan(
    DARK,
  );
  expect(await keptPlace(ui), 'a cancelled finger keeps no place').toBeNull();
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

/** The frame and the box, the Scene's bounds open to the wash's own 1040×560. */
const PAGE_FRAME = { x: 0, y: 0, width: 1040, height: 560 };

/**
 * A page of bare paper with ink only at its frame and two boxes: the frame holds
 * the Scene's bounds where the wash holds them, so the fit is the same one pixel
 * a unit with the page's corner at 120,120. A rectangle of wash would hide a
 * box's own ink behind it, and a box's ink is what these two tests read.
 *
 * `near` is the box a press takes first, to put the note on the page; `under` is
 * the one the note comes back over, taller than the room below it so the only
 * pan that clears it is to the side.
 */
const CLEAR_SOURCE = JSON.stringify(
  {
    version: 1,
    title: 'Clear',
    defaults: { roughness: 0 },
    elements: [
      { id: 'frame', type: 'rectangle', ...PAGE_FRAME },
      { id: 'near', type: 'rectangle', x: 60, y: 60, width: 80, height: 60 },
      { id: 'under', type: 'rectangle', x: 940, y: 280, width: 80, height: 200 },
    ],
  },
  null,
  2,
);

/**
 * The room left of the note at its right edge, over the box it returns to: bare
 * paper until a pan clears that box into it. The box sits at 1060,400 on screen,
 * and the pan that clears it moves it to 948,400.
 */
const ROOM_LEFT_OF_NOTE: Rect = { x: 880, y: 380, width: 160, height: 240 };

/** The same page with its box lower down, where a drop of the note over it lands. */
const UNDER_SOURCE = JSON.stringify(
  {
    version: 1,
    title: 'Under',
    defaults: { roughness: 0 },
    elements: [
      { id: 'frame', type: 'rectangle', ...PAGE_FRAME },
      { id: 'under', type: 'rectangle', x: 500, y: 440, width: 100, height: 70 },
    ],
  },
  null,
  2,
);

/**
 * Where the note's own left edge lands when the tape is dropped at 700,300: the
 * corner the drop asks for, less the 110 from its edge the grab holds. The note
 * rests 1044 wide of the box's 1280, and the tape is taken 110 in from it.
 */
const DROPPED_NOTE_LEFT = 700 - 110;

/** The room left of the dropped note: bare paper before the drop, the box whole inside it after. */
const ROOM_LEFT_OF_DROP: Rect = { x: 420, y: 530, width: 165, height: 120 };

test('the palette row returns the note and the view clears the selection out from under it', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openScene(ui, CLEAR_SOURCE, 'clear.json');

  // A press on the near box puts the note on the page, at its right edge.
  await clickScene(ui, { x: 100, y: 90 }, [], WASH_VIEW);
  await settle(ui);

  // The hand carries the note off to the left of the page, and takes the box
  // that sits where the note rests: it is clear of the note now, so no pan
  // follows — the room left of the note is bare paper.
  await drag(ui, TAPE, { x: 250, y: 500 });
  await settle(ui);
  await clickScene(ui, { x: 980, y: 380 }, [], WASH_VIEW);
  await settle(ui);
  expect((await shot(ui)).darkCount(ROOM_LEFT_OF_NOTE, 0.6)).toBe(0);

  // The row returns the note to the right edge, over the box it must not cover.
  const commands = ui.screen.getByRole('dialog', { name: 'Commands' });
  await browser.keyboard.press('q');
  await expect(commands).toBeVisible();
  await browser.keyboard.type('style note right edge');
  await browser.keyboard.press('Enter');
  await expect(commands).toBeHidden();
  await settle(ui);

  // The view panned the box into the room left of the note, whole and a gap
  // short of the note's own edge, rather than leaving it under the note.
  const ink = (await shot(ui)).darkBounds(ROOM_LEFT_OF_NOTE, 0.6)!;
  expect(ink.width, 'the whole box is in the room the note leaves').toBeGreaterThan(70);
  expect(ink.height, 'and none of it is under the note').toBeGreaterThan(190);
  expect(ink.x + ink.width, 'and a gap short of the note’s own edge').toBeLessThan(NOTE.x - 6);

  // A pan is a view change: the Scene on disk is the one opened, byte for byte.
  expect((await savedFiles(ui))['clear.json']).toBe(CLEAR_SOURCE);
});

test('a drop of the note over the selection makes the view clear it, and the Scene is untouched', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openScene(ui, UNDER_SOURCE, 'under.json');

  // The box is clear of the note where it rests, so the press takes it.
  await clickScene(ui, { x: 550, y: 475 }, [], WASH_VIEW);
  await settle(ui);
  expect((await shot(ui)).darkCount(ROOM_LEFT_OF_DROP, 0.6)).toBe(0);

  // The hand carries the note onto the box it has selected and lets go there.
  await drag(ui, TAPE, { x: 700, y: 300 });
  await settle(ui);

  // The note stayed where it was dropped, and the view took the box out from
  // under it: whole in the room left of the note, a gap short of its own edge.
  const ink = (await shot(ui)).darkBounds(ROOM_LEFT_OF_DROP, 0.6)!;
  expect(ink.width, 'the whole box is in the room the note leaves').toBeGreaterThan(95);
  expect(ink.height, 'and none of it is under the note').toBeGreaterThan(65);
  expect(ink.x + ink.width, 'a gap short of the note’s own edge').toBeLessThan(
    DROPPED_NOTE_LEFT - 6,
  );

  // Panning is a view change, so the Scene on disk is the one opened.
  expect((await savedFiles(ui))['under.json']).toBe(UNDER_SOURCE);
});

/**
 * A patch of wash the held note covers, and the note back at the right edge of
 * the smaller window does not: 590 wide of it at 600,320 on screen.
 */
const HELD: Rect = { x: 600, y: 320, width: 140, height: 120 };

/** A patch the note back at the right edge covers, and the held note does not: 764 at 860,180. */
const SNAPPED: Rect = { x: 860, y: 180, width: 100, height: 120 };

test('a window that shrinks mid-drag keeps the held note under the pointer', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openWash(ui);

  await drag(ui, TAPE, { x: 700, y: 400 }, 'left', async () => {
    // The pointer holds the note at 700,400: the window shrinks under the hand.
    await browser.setViewport({ width: 1000, height: 700 });
    await settle(ui);

    expect(await band(ui, HELD), 'the held note stays with the pointer').toBeGreaterThan(PALED);
    expect(await band(ui, SNAPPED), 'and does not snap to the stored right edge').toBeLessThan(
      DARK,
    );
  });
  await settle(ui);

  // The drop that follows is the place the pointer carried the note to, not one
  // the note was snapped away from: the pointer held 700 of the 1000 it now has.
  const kept = await placeKept(ui, 'the drop kept no place');
  expectShare(kept.x, 590 / 1000, 0.02, 'the kept corner is the one the pointer carried');
});

test('a drag whose selection goes away in the middle keeps no place when it is released', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openWash(ui);
  const note = ui.screen.getByRole('dialog', { name: 'Style' });

  await drag(ui, TAPE, { x: 250, y: 500 }, 'left', async () => {
    // Backspace takes the box the note was opened for, and the note with it.
    await browser.keyboard.press('Backspace');
    await settle(ui);
    await expect(note, 'nothing is selected, so the note is gone').toBeHidden();
  });
  await settle(ui);

  // The release lands after the note it was carrying is gone: it carries no
  // note to a place, and keeps none for the next start.
  expect(await keptPlace(ui), 'a release with no note keeps no place').toBeNull();
});

test('a second pointer on the paper is refused while the note is held', async ({
  app,
  browser,
  screen,
}) => {
  const ui = { app, browser, screen };
  await browser.setViewport({ width: 1280, height: 800 });
  await openWash(ui);
  const note = ui.screen.getByRole('dialog', { name: 'Style' });

  await drag(ui, TAPE, { x: 250, y: 500 }, 'left', async () => {
    // A finger lands on the paper while the note is still in the hand, and lifts
    // again. e2e's fixture presses the primary pointer only, so the second
    // contact is the browser protocol's own, as a pinch's would be. The note owns
    // a pointer: the paper answers nothing at all, because a press it took here
    // would deselect the box and take the note out from under the hand holding it.
    const page = livePage();
    const cdp = await page.context().newCDPSession(page);
    const touch = (
      type: 'touchStart' | 'touchEnd',
      points: Array<{ x: number; y: number; id: number }>,
    ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', [{ x: 150, y: 40, id: 0 }]);
    await touch('touchEnd', []);
    await settle(ui);

    await expect(note, 'the selection the note was opened for is still selected').toBeVisible();
  });
  await settle(ui);

  // The drag went on to its own drop, and kept the place it carried the note to.
  const kept = await placeKept(ui, 'the drop kept no place');
  expect(kept.x, 'the drop kept the place the note was carried to').toBeGreaterThan(0);
});
