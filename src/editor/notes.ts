/**
 * The notes the editor opens over the Scene, and which one is on top.
 *
 * The palette, the shortcuts sheet, the Scenes note and the point menu are one
 * kind of thing: a note the page asks for or a press opens, draws over the page,
 * and puts away. This module is the one place that decides which of them is on
 * top, and with it which note answers Escape and keeps its own keys, which one a
 * press opens and which one it shuts, and where the focus goes when it shuts.
 * The editor registers them and asks; the note that is not on top never answers
 * for the page.
 *
 * Ties to the editor are callbacks only, and a note's own element stays its own:
 * the stack shows and hides it, and the note draws what it holds.
 */

type NoteId = 'commands' | 'shortcuts' | 'scenes' | 'point';

const LAYER = 50;

interface Note {
  readonly root: HTMLElement;
  readonly keys: 'all' | 'escape';
  readonly opener?: () => Element | null;
  readonly holds?: (target: Node) => boolean;
  readonly press?: (event: PointerEvent) => boolean;
  readonly shown?: () => void;
  readonly shut?: () => void;
}

interface Ask {
  readonly id: NoteId;
}

interface NotesOptions {
  /**
   * The element the notes open inside. A press there is the stack's wherever the
   * page keeps it from bubbling to, because a host may hold its own presses.
   */
  readonly inside: HTMLElement;
  readonly canvas: HTMLElement | SVGSVGElement;
}

export class Notes {
  readonly #inside: HTMLElement;
  readonly #canvas: HTMLElement | SVGSVGElement;
  readonly #notes = new Map<NoteId, Note>();
  #open: NoteId[] = [];
  #ask: Ask | null = null;
  readonly #answered = new WeakSet<Event>();

  constructor(options: NotesOptions) {
    this.#inside = options.inside;
    this.#canvas = options.canvas;
  }

  add(id: NoteId, note: Note): void {
    this.#notes.set(id, note);
  }

  #shows(id: NoteId): boolean {
    return this.#open.includes(id);
  }

  show(id: NoteId): void {
    const note = this.#notes.get(id);
    if (note === undefined) {
      return;
    }
    this.#open = [...this.#open.filter((one) => one !== id), id];
    this.#paint();
    note.root.hidden = false;
    note.shown?.();
  }

  #paint(): void {
    this.#open.forEach((id, rank) => {
      this.#notes.get(id)!.root.style.zIndex = String(LAYER + rank);
    });
  }

  toggle(id: NoteId): void {
    if (this.#shows(id)) {
      this.shut(id);
    } else {
      this.show(id);
    }
  }

  shut(id: NoteId | null = this.#open.at(-1) ?? null): boolean {
    return this.#shut(id, true);
  }

  clear(id: NoteId | null = null): void {
    for (const one of id === null ? [...this.#open] : [id]) {
      this.#shut(one, false);
    }
  }

  #shut(id: NoteId | null, keysBack: boolean): boolean {
    if (id === null || !this.#shows(id)) {
      return false;
    }
    const note = this.#notes.get(id)!;
    this.#open = this.#open.filter((one) => one !== id);
    this.#paint();
    note.root.style.removeProperty('z-index');
    if (this.#ask?.id === id) {
      this.#ask = null;
    }
    note.root.hidden = true;
    const focus = document.activeElement;
    if (focus instanceof HTMLElement && note.root.contains(focus)) {
      focus.blur();
    }
    note.shut?.();
    if (keysBack) {
      this.#canvas.focus({ preventScroll: true });
    }
    return true;
  }

  ask(id: NoteId): Ask {
    const ask: Ask = { id };
    this.#ask = ask;
    return ask;
  }

  wants(ask: Ask): boolean {
    return this.#ask === ask;
  }

  answerKey(event: KeyboardEvent): 'shut' | 'hold' | null {
    const top = this.#open.at(-1);
    if (top === undefined) {
      return null;
    }
    if (event.key === 'Escape') {
      return 'shut';
    }
    return this.#notes.get(top)?.keys === 'all' ? 'hold' : null;
  }

  holding(): boolean {
    const top = this.#open.at(-1);
    return top !== undefined && this.#notes.get(top)?.keys === 'all';
  }

  /**
   * Take the note's presses while the element is on the page: the element hears
   * the ones inside it, even when the page keeps them from bubbling on, and the
   * document hears the ones that land outside the element. The page drops a
   * second registration of the same callback, so one call is one listener.
   */
  listen(): void {
    // The bubble path, so a press outside the note still lands where it was
    // aimed: the target's own handlers run first, and the browser's focus with
    // them.
    this.#inside.addEventListener('pointerdown', this.#onPress);
    document.addEventListener('pointerdown', this.#onPress);
  }

  unlisten(): void {
    this.#inside.removeEventListener('pointerdown', this.#onPress);
    document.removeEventListener('pointerdown', this.#onPress);
    this.#ask = null;
  }

  #onPress = (event: PointerEvent): void => {
    // One press answers once: the element hears the ones on it, the page hears
    // the ones beyond it, and whichever hears this one first settles it. A host
    // that moves or takes the target away between the two hears no second note.
    if (this.#answered.has(event)) {
      return;
    }
    this.#answered.add(event);
    const target = event.target as Node | null;
    if (target === null) {
      return;
    }
    const opened = this.#opened(event);
    if (opened !== null) {
      const held = this.#open.at(-1);
      if (held !== undefined && held !== opened) {
        this.#shut(held, false);
      }
      this.show(opened);
      return;
    }
    const top = this.#open.at(-1);    const note = top === undefined ? undefined : this.#notes.get(top);
    if (top === undefined || note === undefined || this.#holds(note, target)) {
      return;
    }
    this.#shut(top, false);
  };

  #opened(event: PointerEvent): NoteId | null {
    for (const [id, note] of this.#notes) {
      if (note.press?.(event) === true) {
        return id;
      }
    }
    return null;
  }

  #holds(note: Note, target: Node): boolean {
    if (note.opener?.()?.contains(target) === true) {
      return true;
    }
    return note.holds === undefined ? note.root.contains(target) : note.holds(target);
  }
}
