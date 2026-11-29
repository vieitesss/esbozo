/**
 * Module seam: `src/editor/note-place.ts` — the Style note's stored corner
 * fractions and the place they come to, with supplied measurements, so Node
 * tests prove them directly.
 *
 * Proves the right-edge default, fractions that survive a resize, the 16px
 * inset, a note taller than the editor, and preference round-trip / fallback.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadProjectModules } from './modules.ts';

const { noteTopLeft, readNotePlace, writeNotePlace, clearNotePlace } = await loadProjectModules();

/** The note as the sheet paints it at 1280×800: 220 wide, as tall as its rows need. */
const NOTE = { width: 220, height: 400 };
const EDITOR = { width: 1280, height: 800 };

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function throwingStorage(): Storage {
  const fail = (): never => {
    throw new Error('storage blocked');
  };
  return {
    get length() {
      return 0;
    },
    clear: fail,
    getItem: fail,
    key: fail,
    removeItem: fail,
    setItem: fail,
  };
}

test('with nothing stored the note rests at the right edge, its middle on the editor’s', () => {
  assert.deepEqual(noteTopLeft(null, EDITOR, NOTE), { x: 1280 - 16 - 220, y: 200 });
});

test('a stored place is a share of the editor box, so a resize keeps the note where it was left', () => {
  assert.deepEqual(noteTopLeft({ x: 0.25, y: 0.25 }, EDITOR, NOTE), { x: 320, y: 200 });

  // Half the window takes the note to half the place: the share, not the pixels.
  const half = { width: 640, height: 560 };
  assert.deepEqual(noteTopLeft({ x: 0.25, y: 0.25 }, half, NOTE), { x: 160, y: 140 });

  // And the whole window back again puts it exactly where it was dropped.
  assert.deepEqual(noteTopLeft({ x: 0.25, y: 0.25 }, EDITOR, NOTE), { x: 320, y: 200 });
});

test('a place past an edge is kept inside the editor with a 16px margin', () => {
  assert.deepEqual(noteTopLeft({ x: 0, y: 0 }, EDITOR, NOTE), { x: 16, y: 16 });
  assert.deepEqual(noteTopLeft({ x: 1, y: 1 }, EDITOR, NOTE), { x: 1280 - 16 - 220, y: 800 - 16 - 400 });

  // The right edge itself is clamped in a window too narrow to hold the note.
  assert.deepEqual(noteTopLeft(null, { width: 200, height: 300 }, NOTE), { x: 16, y: 16 });
});

test('a note taller than the editor pins its top to the margin and keeps its place across', () => {
  const short = { width: 1280, height: 300 };
  assert.deepEqual(noteTopLeft({ x: 0.5, y: 0.9 }, short, NOTE), { x: 640, y: 16 });
});

test('readNotePlace round-trips the corner fractions under its own key, and keeps no place for garbage', () => {
  const storage = memoryStorage();
  assert.equal(readNotePlace(storage), null);

  writeNotePlace({ x: 0.25, y: 0.75 }, storage);
  assert.deepEqual(readNotePlace(storage), { x: 0.25, y: 0.75 });
  assert.equal(storage.getItem('esbozo.style-note'), JSON.stringify({ x: 0.25, y: 0.75 }));

  // Nothing usable is no place: the note starts at the right edge.
  for (const bad of [
    '',
    'nowhere',
    '{not json',
    'null',
    '[]',
    JSON.stringify({ x: -0.1, y: 0.5 }),
    JSON.stringify({ x: 0.5, y: 1.2 }),
    JSON.stringify({ x: '0.5', y: 0.5 }),
    JSON.stringify({ x: 0.5 }),
  ]) {
    storage.setItem('esbozo.style-note', bad);
    assert.equal(readNotePlace(storage), null, bad);
  }

  assert.equal(readNotePlace(null), null);
  assert.equal(readNotePlace(throwingStorage()), null);
});

test('a forgotten place leaves nothing for the next start', () => {
  const storage = memoryStorage();
  writeNotePlace({ x: 0.25, y: 0.75 }, storage);
  clearNotePlace(storage);
  assert.equal(readNotePlace(storage), null);
  assert.equal(storage.getItem('esbozo.style-note'), null);
});

test('a storage that throws keeps no place and breaks no drop', () => {
  assert.doesNotThrow(() => writeNotePlace({ x: 0.5, y: 0.5 }, throwingStorage()));
  assert.doesNotThrow(() => clearNotePlace(throwingStorage()));
});
