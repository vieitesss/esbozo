import { createLayout } from '../layout.js';
import type { Layout, Metrics } from '../layout.js';
import { emptyScene, parseScene } from '../scene.js';
import type { Scene } from '../scene.js';
import { sceneStem } from '../paths.js';
import { pickFolder } from './files.js';
import type { SceneFolder } from './files.js';
import type { SceneFiles } from './paint.js';

export interface SaveTarget {
  readonly folder: SceneFolder;
  readonly name: string;
}

export type SavedState = 'idle' | 'saving' | 'saved' | 'new' | 'failed';

interface ConnectionHost {
  readonly element: HTMLElement;
  /**
   * The page holds another Scene: show it, name where it saves, and say what the
   * open made of it. The word comes with the Scene because the page hangs its
   * rail against the status corner, and the corner is as tall as that word: a
   * page that placed the rail before the word arrived would hang it over the
   * save message its own open wrote, or over the room a vanished error left (#29 O2).
   */
  show(scene: Scene, target: SaveTarget, status: SavedState): void;
  forget(): void;
  start(): void;
  mode(readOnly: boolean): void;
  measure(): void;
  status(state: SavedState, detail?: string): void;
  note(): Promise<void>;
  served(): void;
  files(scene: Scene): Promise<SceneFiles>;
}

/**
 * The measurement a page's editor runs on, or the reason it has none: the page
 * cannot place a Scene's words without the font's metrics, so it says so
 * instead of showing an editor that cannot draw. `face` puts the face those
 * metrics were read from into the page, called by the element that accepts the
 * measurement, so the drawing and the measuring arrive together.
 */
export type PageFont =
  | { ok: true; layout: Layout; family: string; face?: () => void }
  | { ok: false; problem: string };

/**
 * A page's measurement for one element. Consecutive elements are measured
 * separately, so two editors on one page can draw with two different fonts, and
 * a `font` attribute that changes is measured again.
 */
export type FontSource = (element: HTMLElement) => Promise<PageFont>;

/**
 * Where the editor finds a folder of Scenes when it connects. The served page
 * asks the save API (`servedFolder`); the bundle answers with the one Scene its
 * attributes name (`src/editor/scene-url.ts`). `null` means there is no folder
 * to join, so the page keeps its folder picker.
 */
export type FolderSource = (element: HTMLElement) => Promise<SceneFolder | null>;

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function unmeasured(): Layout {
  const none: Metrics = { advance: () => 0, lineHeight: () => 0, inkCentre: () => 0 };
  return createLayout({ family: '', metrics: none });
}

export class Connection {
  readonly #host: ConnectionHost;
  readonly #fonts: FontSource;
  readonly #folder: FolderSource;
  #font = { layout: unmeasured(), family: '' };
  #ready = false;
  #token = 0;
  #fontRequest = 0;
  #openRequest = 0;
  #target: SaveTarget | null = null;
  #refused = false;
  #browsed: SceneFolder | null = null;
  #served = false;
  #saveQueue: Promise<unknown> = Promise.resolve();

  constructor(fonts: FontSource, folder: FolderSource, host: ConnectionHost) {
    this.#fonts = fonts;
    this.#folder = folder;
    this.#host = host;
  }

  get layout(): Layout {
    return this.#font.layout;
  }

  get family(): string {
    return this.#font.family;
  }

  get ready(): boolean {
    return this.#ready;
  }

  get token(): number {
    return this.#token;
  }

  get target(): SaveTarget | null {
    return this.#target;
  }

  get browsed(): SceneFolder | null {
    return this.#browsed;
  }

  get served(): boolean {
    return this.#served;
  }

  /**
   * Whether this page may change the Scene at all. Every Scene change asks
   * this one question, so read-only is one rule and not one per tool. An editor
   * the page has taken off is no page at all: a blur the removal causes is not a
   * person leaving the words, so nothing they were typing lands there.
   */
  writable(): boolean {
    const target = this.#target;
    return (
      this.#host.element.isConnected &&
      target !== null &&
      !target.folder.readOnly &&
      !this.#refused
    );
  }

  async connect(): Promise<void> {
    const token = ++this.#token;
    if (!this.#ready && !(await this.#readFont())) {
      return;
    }
    if (token !== this.#token) {
      return;
    }
    this.#host.start();
    await this.#joinFolder(token);
  }

  async remeasure(): Promise<void> {
    if (!(await this.#readFont())) {
      return;
    }
    this.#host.start();
  }

  reset(): void {
    this.#token++;
    this.#target = null;
    this.#browsed = null;
    this.#refused = false;
    this.#saveQueue = Promise.resolve();
    this.#host.forget();
  }

  async pick(): Promise<void> {
    try {
      const folder = await pickFolder();
      if (folder === null) {
        return;
      }
      this.#browsed = folder;
      await this.#host.note();
    } catch (error) {
      this.#host.status('failed', (error as Error).message);
    }
  }

  /**
   * Open a Scene by name. Writes the current Scene already queued land first,
   * so a reopen reads the edit it just made instead of the bytes before it. A
   * file that is not there is a Scene nobody has drawn yet: it opens empty and
   * says so, and the first edit is what writes it — unless a person asked for
   * it by name, which makes it a Scene there and then. A Scene that will not
   * load leaves nothing writable, so a failed open is never a write.
   */
  async open(name: string, options: { create?: boolean } = {}, bound = this.#token): Promise<void> {
    const request = ++this.#openRequest;
    const folder = this.#browsed;
    if (folder === null) {
      this.#host.status('failed', 'open a folder first');
      return;
    }
    await this.#saveQueue;
    if (!this.#current(bound, request)) {
      return;
    }
    let source: string | null;
    try {
      source = await folder.read(name);
    } catch (error) {
      if (!this.#current(bound, request)) {
        return;
      }
      this.#target = null;
      this.#host.status('failed', `cannot read ${name}: ${(error as Error).message}`);
      return;
    }
    if (!this.#current(bound, request)) {
      return;
    }
    if (source === null) {
      const scene = emptyScene(sceneStem(name) || 'Scene');
      if (options.create === true) {
        // A person asked for this name, so it is a Scene now, SVG and all. Only
        // a 404 the page did not ask for waits for its first edit.
        this.#load(scene, { folder, name }, 'saving');
        await this.save(scene);
        return;
      }
      this.#load(scene, { folder, name }, 'new');
      return;
    }
    const parsed = parseScene(source);
    if (!parsed.ok) {
      const first = parsed.problems[0];
      const where = first === undefined ? '' : first.elementId === null ? '' : `${first.elementId}: `;
      const message = first === undefined ? 'invalid Scene' : `${where}${first.message}`;
      this.#target = null;
      this.#host.status('failed', `${name}: ${message}`);
      return;
    }
    this.#load(parsed.scene, { folder, name }, folder.readOnly ? 'idle' : 'saved');
  }

  /**
   * Write the Scene and the SVG beside it, to the Scene they were made for.
   *
   * The destination is fixed here, when the write is queued: a `save` or a
   * `scene` that changes afterwards is another connection, and a write already
   * queued is a person's edit to *this* Scene, so it goes where it was made and
   * never to a URL the page names later. Writes land in order, and the status
   * says `saved` only for the newest one, and only while the Scene it was made
   * for is still the one in hand: a write that lands after the page moved to
   * another Scene says nothing about the Scene it left.
   */
  async save(scene: Scene): Promise<void> {
    const target = this.#target;
    if (target === null || target.folder.readOnly || this.#refused) {
      return;
    }
    this.#host.status('saving');
    const writing = this.#saveQueue.then(() => this.#writeScene(target, scene));
    this.#saveQueue = writing;
    if (await writing && this.#saveQueue === writing && this.#target === target) {
      this.#host.status('saved');
    }
  }

  async #readFont(): Promise<boolean> {
    const request = ++this.#fontRequest;
    const font = await this.#fontOf();
    if (request !== this.#fontRequest) {
      return false;
    }
    if (!font.ok) {
      this.#host.status('failed', font.problem);
      return false;
    }
    this.#adopt(font);
    return true;
  }

  #adopt(font: Extract<PageFont, { ok: true }>): void {
    font.face?.();
    this.#font = { layout: font.layout, family: font.family };
    this.#ready = true;
    this.#host.measure();
  }

  #current(bound: number, request: number): boolean {
    return bound === this.#token && request === this.#openRequest;
  }

  async #fontOf(): Promise<PageFont> {
    try {
      return await this.#fonts(this.#host.element);
    } catch (error) {
      return { ok: false, problem: (error as Error).message };
    }
  }

  async #joinFolder(token: number): Promise<void> {
    let folder: SceneFolder | null;
    try {
      folder = await this.#folder(this.#host.element);
    } catch (error) {
      if (token === this.#token) {
        this.#host.status('failed', (error as Error).message);
      }
      return;
    }
    if (token !== this.#token) {
      return;
    }
    if (folder === null) {
      return;
    }
    this.#served = true;
    this.#browsed = folder;
    this.#host.served();
    this.#host.mode(folder.readOnly || this.#refused);
    let names: string[];
    try {
      names = await folder.listScenes();
    } catch (error) {
      if (token === this.#token) {
        this.#host.status('failed', (error as Error).message);
      }
      return;
    }
    if (token !== this.#token) {
      return;
    }
    const first = names[0];
    if (first === undefined) {
      await this.#host.note();
      return;
    }
    await this.open(first, {}, token);
  }

  #load(scene: Scene, target: SaveTarget, status: SavedState): void {
    this.#target = target;
    this.#host.show(scene, target, status);
  }

  async #writeScene(target: SaveTarget, scene: Scene): Promise<boolean> {
    await nextFrame();
    const files = await this.#host.files(scene);
    return this.#write(target, files.json, files.svg);
  }

  async #write(target: SaveTarget, sceneSource: string, svgSource: string): Promise<boolean> {
    if (this.#refused || target.folder.readOnly) {
      return false;
    }
    try {
      await target.folder.write(target.name, sceneSource, svgSource);
      return true;
    } catch (error) {
      if (this.#target !== target) {
        return false;
      }
      if ((error as { status?: unknown }).status === 403) {
        // The server says this page may only read: it stops writing, and stops
        // every edit, rather than trying again per change.
        this.#refused = true;
        this.#host.mode(true);
      }
      this.#host.status('failed', (error as Error).message);
      return false;
    }
  }
}
