/**
 * The words being typed: one Text or Label session, from the press that opens
 * it to the one way it ends.
 *
 * The page draws the words as they will save. The session holds the field, the
 * Element shown in the preview, and the step between typed and drawn words.
 * A click away, a blur or an Escape commits valid words as one undo step and
 * one write, and words nobody changed as neither: Escape discards the words only
 * when the page refuses them. A lost connection and a Scene switch discard the
 * preview.
 */
import type { Layout } from '../layout.js';
import { hasXmlInvalidChars, parseScene, serialiseScene } from '../scene.js';
import type { Element as SceneElement, TextElement } from '../scene.js';
import { edited } from './edits.js';
import { freshId, idsOf, newText, without } from './elements.js';
import type { Point } from './geometry.js';
import type { Hand } from './hand.js';
import type { Page } from './page.js';
import { TextSession } from './text-session.js';
import { keptWords, withWords, wordsOf, wordsShift } from './words.js';
import type { WordsShift } from './words.js';

interface TypingWords {
  readonly element: SceneElement;
  readonly text: Pick<TextSession, 'state' | 'spot'>;
  readonly shift: WordsShift;
}

type TypingPage = Pick<Page, 'paint' | 'paintWords' | 'wordsLine' | 'clearOfNote'>;

interface TypingHost {
  readonly field: HTMLElement;
  page(): TypingPage;

  readonly hand: Hand;
  layout(): Layout;

  useSelectTool(): void;
  refresh(): void;
  refused(problem: string): void;

  forgetWordClick(): void;
  readonly refocus?: (() => void) | undefined;
}

export class Typing {
  readonly #host: TypingHost;
  #text: TextSession | null = null;
  #editing: SceneElement | null = null;
  #draft: TextElement | null = null;
  #shift: WordsShift = wordsShift('', '');

  constructor(host: TypingHost) {
    this.#host = host;
  }

  words(): TypingWords | null {
    if (this.#text === null) {
      return null;
    }
    return {
      element: (this.#editing ?? this.#draft)!,
      text: this.#text,
      shift: this.#shift,
    };
  }

  text(): Pick<TextSession, 'finish' | 'select' | 'state'> | null {
    return this.#text;
  }

  editingId(): string | null {
    return this.#editing?.id ?? null;
  }

  typedOffset(drawn: number): number {
    return this.#shift.typed(drawn);
  }

  preview(elements: readonly SceneElement[]): readonly SceneElement[] | null {
    const editing = this.#editing;
    const draft = this.#draft;
    if (editing === null && draft === null) {
      return null;
    }
    const words =
      editing === null
        ? elements
        : elements.map((element) => (element.id === editing.id ? editing : element));
    return draft === null || elements.some((element) => element.id === draft.id)
      ? words
      : [...words, draft];
  }

  openTextInput(at: Point): void {
    const host = this.#host;
    if (!host.hand.writable) {
      return;
    }
    host.useSelectTool();
    const scene = host.hand.scene;
    this.#draft = newText(at, '', freshId('text', idsOf(scene.elements)), scene.defaults);
    this.#shift = wordsShift('', '');
    this.#text = new TextSession({
      host: host.field,
      name: 'Text',
      words: '',
      typed: (words) => this.#showTyped(words),
      moved: () => this.#host.page().paintWords(),
      line: (key, state) => this.#host.page().wordsLine(key, state),
      commit: (words) => this.#commitText(words),
      ended: this.#onSessionEnded,
      refocus: host.refocus,
    });
    host.page().paint();
  }

  openWords(element: SceneElement): void {
    const host = this.#host;
    if (!host.hand.writable) {
      return;
    }
    host.useSelectTool();
    const words = wordsOf(element);
    this.#editing = withWords(element, words, host.layout());
    this.#shift = wordsShift(words, words);
    host.hand.select([element.id]);
    host.refresh();
    this.#text = new TextSession({
      host: host.field,
      name: element.type === 'text' ? 'Text' : 'Label',
      words,
      typed: (words) => this.#showWords(element, words),
      moved: () => this.#host.page().paintWords(),
      line: (key, state) => this.#host.page().wordsLine(key, state),
      commit: (words) => this.#commitWords(element, words),
      ended: this.#onSessionEnded,
      refocus: host.refocus,
    });
  }

  #showWords(element: SceneElement, words: string): void {
    const host = this.#host;
    if (!hasXmlInvalidChars(words)) {
      const kept = words === wordsOf(element) ? words : keptWords(words);
      this.#editing = withWords(element, kept, host.layout());
      this.#shift = wordsShift(words, kept);
      host.page().clearOfNote();
    } else if (this.#editing !== null) {
      this.#shift = wordsShift(words, wordsOf(this.#editing));
    }
    host.page().paint();
  }

  #showTyped(words: string): void {
    const draft = this.#draft;
    if (draft === null) {
      return;
    }
    if (!hasXmlInvalidChars(words)) {
      const kept = keptWords(words);
      this.#draft = { ...draft, content: kept };
      this.#shift = wordsShift(words, kept);
    } else {
      this.#shift = wordsShift(words, draft.content);
    }
    this.#host.page().paint();
  }

  #commitWords(element: SceneElement, raw: string): boolean {
    if (raw === wordsOf(element)) {
      return true;
    }
    // A character XML cannot hold is refused as typed, before a trim can hide
    // it; everything else the Scene checks is the words it would keep.
    const words = hasXmlInvalidChars(raw) ? raw : keptWords(raw);
    return this.#land(
      this.#wordsScene(element, words),
      words === '' && element.type === 'text' ? [] : [element.id],
    );
  }

  #commitText(raw: string): boolean {
    const draft = this.#draft;
    if (draft === null) {
      return true;
    }
    const words = hasXmlInvalidChars(raw) ? raw : keptWords(raw);
    if (words === '') {
      return true;
    }
    const elements = [...this.#host.hand.scene.elements, { ...draft, content: words }];
    return this.#land(elements, [draft.id]);
  }

  end(): void {
    const text = this.#text;
    this.#text = null;
    this.#editing = null;
    this.#draft = null;
    this.#host.forgetWordClick();
    this.#shift = wordsShift('', '');
    text?.discard();
    this.#host.page().paint();
  }

  #onSessionEnded = (): void => {
    if (this.#text !== null) {
      this.end();
    }
  };

  #wordsScene(element: SceneElement, words: string): SceneElement[] {
    const scene = this.#host.hand.scene;
    if (words === '' && element.type === 'text') {
      return without(scene.elements, new Set([element.id]));
    }
    return scene.elements.map((candidate) =>
      candidate.id === element.id ? withWords(candidate, words, this.#host.layout()) : candidate,
    );
  }

  #land(elements: SceneElement[], selected: readonly string[]): boolean {
    const parsed = parseScene(serialiseScene({ ...this.#host.hand.scene, elements }));
    if (!parsed.ok) {
      const problem = parsed.problems[0];
      if (problem === undefined) {
        throw new Error('parseScene failed without reporting a problem');
      }
      this.#host.refused(problem.message);
      return false;
    }
    this.#host.hand.land(edited(this.#host.hand.scene, parsed.scene.elements, selected));
    return true;
  }
}
