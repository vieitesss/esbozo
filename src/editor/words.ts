import type { Layout } from '../layout.js';
import type { Element } from '../scene.js';

export function wordsOf(element: Element): string {
  return element.type === 'text' ? element.content : (element.label ?? '');
}

export function shownWords<T extends Element>(element: T): T {
  if (element.type === 'text' || element.label !== undefined) {
    return element;
  }
  return { ...element, label: '' };
}

export function keptWords(typed: string): string {
  return typed.trim();
}

export interface WordsShift {
  drawn(offset: number): number;
  typed(offset: number): number;
}

export function wordsShift(typed: string, drawn: string): WordsShift {
  const below: number[] = [0];
  let at = 0;
  for (const character of typed) {
    if (drawn[at] === character) {
      at += 1;
    }
    below.push(at);
  }
  const above: number[] = Array.from({ length: drawn.length + 1 }, () => 0);
  for (let offset = 0; offset <= typed.length; offset += 1) {
    above[clamp(below[offset]!, 0, drawn.length)] = offset;
  }
  return {
    drawn: (offset) => below[clamp(offset, 0, typed.length)]!,
    typed: (offset) => above[clamp(offset, 0, drawn.length)]!,
  };
}

const WORD_CHARACTER = /[\p{L}\p{N}\p{M}_]/u;

export function wordAt(words: string, offset: number): { from: number; to: number } {
  const isWord = (at: number): boolean => at >= 0 && at < words.length && WORD_CHARACTER.test(words[at]!);
  const at = !isWord(offset) && isWord(offset - 1) ? offset - 1 : offset;
  if (!isWord(at)) {
    return { from: offset, to: offset };
  }
  let from = at;
  let to = at + 1;
  while (isWord(from - 1)) {
    from -= 1;
  }
  while (isWord(to)) {
    to += 1;
  }
  return { from, to };
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}

/**
 * A Label that is not words stops being a Label; a Text's own words are the
 * caller's to keep or to delete.
 */
export function withWords(element: Element, words: string, layout: Layout): Element {
  if (element.type === 'text') {
    return { ...element, content: words };
  }
  const labelled = words === '' ? stripLabel(element) : { ...element, label: words };
  return layout.grow(labelled);
}

function stripLabel<T extends Element>(element: T): T {
  const { label: _dropped, ...rest } = element as Element & { label?: string };
  return rest as T;
}
