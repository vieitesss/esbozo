import { ACTIONS } from './actions.js';
import type { ActionState, EditorAction } from './actions.js';

export interface PaletteOptions {
  readonly root: HTMLElement;
  readonly state: () => ActionState;
  readonly run: (action: EditorAction) => void;
  readonly shut: () => void;
  /**
   * Answer Escape: which note shuts is the stack's to say, because a person may
   * have opened one over the palette, and the field cannot choose for it.
   */
  readonly escape: () => void;
}

export class CommandPalette {
  readonly #input: HTMLInputElement;
  readonly #list: HTMLElement;
  readonly #nothing: HTMLElement;
  readonly #options: PaletteOptions;
  #rows: EditorAction[] = [];
  #active = -1;

  constructor(options: PaletteOptions) {
    this.#options = options;
    this.#input = options.root.querySelector('input')!;
    this.#list = options.root.querySelector('[role="listbox"]')!;
    this.#nothing = options.root.querySelector('.palette-nothing')!;
    this.#input.addEventListener('input', () => this.#show());
    this.#input.addEventListener('keydown', this.#onKeyDown);
    this.#list.addEventListener('click', this.#onClick);
  }

  reveal(): void {
    this.#input.value = '';
    this.#show();
    this.#input.focus();
  }

  conceal(): void {
    this.#input.setAttribute('aria-expanded', 'false');
  }

  holds(target: Node): boolean {
    return target !== this.#options.root && this.#options.root.contains(target);
  }

  #show(): void {
    const state = this.#options.state();
    const query = this.#input.value.trim().toLowerCase();
    this.#rows = ACTIONS.filter((action) => matches(action.name, query));
    this.#list.replaceChildren(
      ...this.#rows.map((action) => row(action, state)),
    );
    this.#nothing.hidden = this.#rows.length > 0;
    this.#active = this.#rows.findIndex((action) => action.reason(state) === null);
    this.#mark();
    this.#input.setAttribute('aria-expanded', 'true');
  }

  #mark(): void {
    const active = this.#rows[this.#active];
    for (const node of this.#list.querySelectorAll('[data-command]')) {
      node.setAttribute('aria-selected', String(node.id === idOf(active)));
    }
    if (active === undefined) {
      this.#input.removeAttribute('aria-activedescendant');
      return;
    }
    this.#input.setAttribute('aria-activedescendant', idOf(active));
    this.#list.querySelector(`#${idOf(active)}`)?.scrollIntoView({ block: 'nearest' });
  }

  #step(by: number): void {
    const state = this.#options.state();
    for (let index = this.#active + by; index >= 0 && index < this.#rows.length; index += by) {
      if (this.#rows[index]!.reason(state) === null) {
        this.#active = index;
        this.#mark();
        return;
      }
    }
  }

  #onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.#step(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.#step(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this.#runActive();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.#options.escape();
    }
  };

  #onClick = (event: Event): void => {
    const node = (event.target as Element | null)?.closest('[data-command]');
    const id = node?.getAttribute('data-command');
    if (id === null || id === undefined) {
      return;
    }
    const index = this.#rows.findIndex((action) => action.id === id);
    if (index < 0) {
      return;
    }
    this.#active = index;
    this.#mark();
    if (this.#rows[index]!.reason(this.#options.state()) !== null) {
      this.#input.focus();
      return;
    }
    this.#runActive();
  };

  #runActive(): void {
    const action = this.#rows[this.#active];
    if (action === undefined || action.reason(this.#options.state()) !== null) {
      return;
    }
    this.#options.shut();
    this.#options.run(action);
  }
}

function matches(name: string, query: string): boolean {
  if (query === '') {
    return true;
  }
  const haystack = name.toLowerCase();
  return query.split(/\s+/).every((word) => haystack.includes(word));
}

function row(action: EditorAction, state: ActionState): HTMLElement {
  const reason = action.reason(state);
  const item = document.createElement('li');
  item.id = idOf(action);
  item.setAttribute('role', 'option');
  item.dataset['command'] = action.id;
  item.setAttribute('aria-selected', 'false');
  item.setAttribute('aria-label', labelOf(action));
  if (reason === null) {
    item.setAttribute('aria-disabled', 'false');
  } else {
    item.setAttribute('aria-disabled', 'true');
  }
  const name = document.createElement('span');
  name.className = 'say';
  name.textContent = action.name;
  item.append(name);
  if (reason !== null) {
    const why = document.createElement('span');
    why.className = 'why';
    why.textContent = reason;
    item.append(why);
  }
  if (action.shortcut !== '') {
    const key = document.createElement('span');
    key.className = 'key';
    key.textContent = action.shortcut;
    item.append(key);
  }
  return item;
}

function labelOf(action: EditorAction): string {
  return action.shortcut === '' ? action.name : `${action.name} · ${action.shortcut}`;
}

function idOf(action: EditorAction | undefined): string {
  return action === undefined ? '' : `command-${action.id}`;
}
