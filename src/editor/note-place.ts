/**
 * Where the Style note rests, and what the page remembers of it.
 *
 * A move is the page's chrome, not the Scene's, so the place outlives the Scene
 * and the tab: `localStorage` holds the note's top-left corner as fractions of
 * the editor's box. Each editor reads it once when it starts, so there is no
 * live sync between editors or tabs, and the last move wins at the next load.
 * A storage that throws or holds unknown text keeps no place, and the note
 * starts at the right edge it has always rested at.
 */

/** The key the place is kept under. */
const KEY = 'esbozo.style-note';

/** How far inside the editor's edges the note stops. */
const NOTE_INSET = 16;

/** The note's top-left corner, as fractions of the editor's box. */
export interface StoredNotePlace {
  readonly x: number;
  readonly y: number;
}

/** A width and a height in screen pixels: the editor's box, or the note's own. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** A place in the editor's box, in screen pixels from its top-left corner. */
export interface Place {
  readonly x: number;
  readonly y: number;
}

/**
 * The page's own storage, or null when the browser will not even hand it over: a
 * blocked origin throws as the property is read, before any call on it.
 */
function pageStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

/** A fraction of the editor's box: 0 to 1, finite, and nothing else. */
function fraction(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

/**
 * The place to start at: the stored corner fractions, or null for the right
 * edge, which is no value, unknown text, a corner off the box, or a throwing
 * storage.
 */
export function readNotePlace(from: Storage | null = pageStorage()): StoredNotePlace | null {
  try {
    const kept = from?.getItem(KEY) ?? null;
    if (kept === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(kept);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const { x, y } = parsed as Record<string, unknown>;
    return fraction(x) && fraction(y) ? { x, y } : null;
  } catch {
    return null;
  }
}

/** Keep a committed drop's corner fractions for the next start. */
export function writeNotePlace(
  place: StoredNotePlace,
  into: Storage | null = pageStorage(),
): void {
  try {
    into?.setItem(KEY, JSON.stringify({ x: place.x, y: place.y }));
  } catch {
    // A blocked or full storage keeps no place of this drop; this visit still moves.
  }
}

/** Forget the stored place, so the next start finds the right edge again. */
export function clearNotePlace(into: Storage | null = pageStorage()): void {
  try {
    into?.removeItem(KEY);
  } catch {
    // A blocked storage keeps no place, so there is none to forget.
  }
}

/**
 * Where the note's top-left corner goes: its stored fractions, or the right
 * edge with the note's middle on the editor's, kept inside the editor with
 * `NOTE_INSET` from each edge.
 */
export function noteTopLeft(place: StoredNotePlace | null, editor: Size, note: Size): Place {
  const asked: Place =
    place === null
      ? { x: editor.width - NOTE_INSET - note.width, y: (editor.height - note.height) / 2 }
      : { x: place.x * editor.width, y: place.y * editor.height };
  return clampNote(asked, editor, note);
}

/**
 * Keep the whole note inside the editor with `NOTE_INSET` from each edge. A note
 * taller or wider than the room that leaves pins its own edge to the margin, and
 * the room it does not have scrolls.
 */
export function clampNote(at: Place, editor: Size, note: Size): Place {
  return {
    x: between(at.x, NOTE_INSET, Math.max(NOTE_INSET, editor.width - NOTE_INSET - note.width)),
    y: between(at.y, NOTE_INSET, Math.max(NOTE_INSET, editor.height - NOTE_INSET - note.height)),
  };
}

function between(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}
