/**
 * The Style note's drag: the pointer that carries it, and the place it lands on.
 *
 * The note floats like the Rail. A press on its tape, its title or the paper
 * between its rows carries it, and the press becomes the drag once it leaves the
 * click's slop. A press on one of its buttons stays that button's pick, however
 * it wobbles, so a pick never turns into a move. Where the note rests is the
 * page's memory of it (`note-place.ts`), and every place is kept inside the
 * editor, so a resize cannot leave the note off the paper.
 */
import { isClick } from './elements.js';
import type { Point } from './geometry.js';
import { clearNotePlace, clampNote, noteTopLeft, readNotePlace, writeNotePlace } from './note-place.js';
import type { Place, Size, StoredNotePlace } from './note-place.js';

/** A press on the note that may still become a live drag of it. */
interface Press {
  readonly pointer: number;
  /** Where the press landed. */
  readonly from: Point;
  at: Point;
  /** Whether the pointer has left the click's slop: past it, the press is a drag. */
  moved: boolean;
  /** The pointer's offset from the note's top-left corner, kept while the note moves. */
  readonly grab: Point;
  /** The place before the press, put back when the drag is called off. */
  readonly before: StoredNotePlace | null;
}

/** What the note drag needs from its host: supplied measurements and callbacks. */
interface NoteDragHost {
  readonly editorSize: () => Size;
  readonly noteSize: () => Size;
  readonly readPlace?: () => StoredNotePlace | null;
  readonly writePlace?: (place: StoredNotePlace) => void;
  readonly clearPlace?: () => void;
  readonly onPlace?: (at: Place) => void;
  readonly onDragListeners?: (active: boolean) => void;
  readonly onCapture?: (pointer: number | null) => void;
  /** A drop that moved the note: the view may now have to make room for it. */
  readonly onDrop?: () => void;
}

/**
 * The Style note's place and pointer handling. Measurements come in from
 * `NoteDragHost`, so the page's own box and the sheet's are the only sources.
 */
class NoteDrag {
  readonly #host: NoteDragHost;
  /** The committed place, or null for the right edge the note rests at untaken. */
  #place: StoredNotePlace | null;
  /** Where the note's top-left corner is on screen, once it has been placed. */
  #at: Place | null = null;
  #press: Press | null = null;

  constructor(host: NoteDragHost) {
    this.#host = host;
    this.#place = host.readPlace ? host.readPlace() : readNotePlace();
  }

  /** Put the note where its place comes to, inside the editor's box. */
  place(): void {
    const press = this.#press;
    if (press !== null) {
      // A note in the hand stays under the pointer that took it. A resize moves
      // the note with the pointer, clamped to the box it now has, rather than
      // snapping it back to the place the drag started from.
      this.#follow(press, press.at);
      return;
    }
    this.#put(noteTopLeft(this.#place, this.#host.editorSize(), this.#host.noteSize()));
  }

  /** Put the note back at the right edge, and forget the place it was left at. */
  reset(): void {
    this.#place = null;
    if (this.#host.clearPlace) {
      this.#host.clearPlace();
    } else {
      clearNotePlace();
    }
    this.place();
  }

  /** Escape or interrupt during a drag puts the note back where it was. */
  escape(): boolean {
    if (this.#press === null) {
      return false;
    }
    this.#callOff();
    return true;
  }

  /** End any active press without putting the note back (a lost contact). */
  endDrag(): void {
    this.#endPress();
  }

  /** Whether a pointer is on the note: a press that may still become a drag of it. */
  holding(): boolean {
    return this.#press !== null;
  }

  /** A pointer press on the note's tape, its title or the paper between its rows. */
  press(pointer: number, at: Point, button = 0, isPrimary = true): void {
    if (this.#press !== null || button !== 0 || !isPrimary) {
      return;
    }
    if (this.#at === null) {
      this.place();
    }
    const topLeft = this.#at!;
    this.#press = {
      pointer,
      from: at,
      at,
      moved: false,
      grab: { x: at.x - topLeft.x, y: at.y - topLeft.y },
      before: this.#place,
    };
    this.#host.onDragListeners?.(true);
  }

  /** A pointer move while a press on the note is active. */
  move(pointer: number, at: Point): void {
    const press = this.#press;
    if (press === null || pointer !== press.pointer) {
      return;
    }
    press.at = at;
    if (!press.moved) {
      if (isClick(press.from, press.at)) {
        return;
      }
      press.moved = true;
      this.#host.onCapture?.(pointer);
    }
    this.#follow(press, at);
  }

  /** A pointer release while a press on the note is active: a drop, or a pick that is not this note's. */
  release(pointer: number, at: Point): void {
    const press = this.#press;
    if (press === null || pointer !== press.pointer) {
      return;
    }
    press.at = at;
    const moved = press.moved || !isClick(press.from, press.at);
    this.#endPress();
    if (!moved) {
      return;
    }
    this.#follow(press, at);
    this.#save();
    this.#host.onDrop?.();
  }

  /** A pointer cancel while a press on the note is active. */
  cancel(pointer: number): void {
    if (this.#press?.pointer === pointer) {
      this.#callOff();
    }
  }

  /** Carry the note to the pointer, keeping the corner the person grabbed. */
  #follow(press: Press, at: Point): void {
    const corner = { x: at.x - press.grab.x, y: at.y - press.grab.y };
    this.#put(clampNote(corner, this.#host.editorSize(), this.#host.noteSize()));
  }

  #put(at: Place): void {
    if (this.#at !== null && this.#at.x === at.x && this.#at.y === at.y) {
      return;
    }
    this.#at = at;
    this.#host.onPlace?.(at);
  }

  /** Keep the dropped corner as the page's own place, as shares of the editor's box. */
  #save(): void {
    const { width, height } = this.#host.editorSize();
    const at = this.#at!;
    const place: StoredNotePlace = {
      x: width > 0 ? share(at.x / width) : 0,
      y: height > 0 ? share(at.y / height) : 0,
    };
    this.#place = place;
    if (this.#host.writePlace) {
      this.#host.writePlace(place);
    } else {
      writeNotePlace(place);
    }
  }

  #callOff(): void {
    const press = this.#press;
    if (press === null) {
      return;
    }
    this.#place = press.before;
    this.#endPress();
    this.place();
  }

  #endPress(): void {
    if (this.#press === null) {
      return;
    }
    this.#press = null;
    this.#host.onDragListeners?.(false);
    this.#host.onCapture?.(null);
  }
}

function share(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Browser DOM host for `mountNoteDrag`. */
export interface NoteDragDomHost {
  readonly note: HTMLElement;
  readonly editorSize: () => Size;
  readonly screenPoint: (event: PointerEvent) => Point;
  readonly onDrop?: () => void;
}

/** The browser-mounted note drag interface `editor.ts` holds. */
export interface MountedNoteDrag {
  listen(): void;
  unlisten(): void;
  place(): void;
  reset(): void;
  escape(): boolean;
  endDrag(): void;
  holding(): boolean;
}

/**
 * What a press on the note must miss to carry it: a press on one of these is
 * that control's pick, and a wobble on it stays one.
 */
const CONTROLS = 'button, input, select, textarea, a';

/** Mount a `NoteDrag` onto the note's DOM element and the window's pointer listeners. */
export function mountNoteDrag(dom: NoteDragDomHost): MountedNoteDrag {
  let captured: number | null = null;

  const onMove = (event: PointerEvent): void => {
    drag.move(event.pointerId, dom.screenPoint(event));
  };
  const onUp = (event: PointerEvent): void => {
    drag.release(event.pointerId, dom.screenPoint(event));
  };
  const onCancel = (event: PointerEvent): void => {
    drag.cancel(event.pointerId);
  };
  const onDown = (event: PointerEvent): void => {
    if ((event.target as Element | null)?.closest(CONTROLS) != null) {
      return;
    }
    drag.press(event.pointerId, dom.screenPoint(event), event.button, event.isPrimary);
  };

  const drag: NoteDrag = new NoteDrag({
    editorSize: dom.editorSize,
    noteSize: () => ({ width: dom.note.offsetWidth, height: dom.note.offsetHeight }),
    onPlace: (at) => {
      dom.note.style.setProperty('--note-left', `${at.x}px`);
      dom.note.style.setProperty('--note-top', `${at.y}px`);
    },
    onDragListeners: (active) => {
      if (active) {
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
      } else {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
      }
    },
    onCapture: (pointerId) => {
      if (pointerId !== null) {
        captured = pointerId;
        dom.note.dataset['held'] = '';
        dom.note.setPointerCapture(pointerId);
      } else {
        delete dom.note.dataset['held'];
        if (captured !== null) {
          if (dom.note.hasPointerCapture(captured)) {
            dom.note.releasePointerCapture(captured);
          }
          captured = null;
        }
      }
    },
    onDrop: () => dom.onDrop?.(),
  });

  return {
    listen: () => dom.note.addEventListener('pointerdown', onDown),
    unlisten() {
      dom.note.removeEventListener('pointerdown', onDown);
      drag.endDrag();
    },
    place: () => drag.place(),
    reset: () => drag.reset(),
    escape: () => drag.escape(),
    endDrag: () => drag.endDrag(),
    holding: () => drag.holding(),
  };
}
