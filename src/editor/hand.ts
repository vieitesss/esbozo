import { emptyScene, parseScene, serialiseScene } from '../scene.js';
import type { ArrowOrLineElement, Corner, Element as SceneElement, Scene } from '../scene.js';
import { PickedBend, shaftIn } from './bend-point.js';
import type { Bend } from './bend-point.js';
import { bendRemoved, cornerSwitched, deleted, nudged, pasted } from './edits.js';
import type { Edited, Landing } from './edits.js';
import { History } from './history.js';
import { sceneFile } from './paint.js';

const NUDGE_BURST_MS = 800;

export interface HandHost {
  /** Whether the active Scene may be written: read-only refuses edits and undo/redo. */
  readonly writable: () => boolean;
  readonly save: (scene: Scene) => void;
  readonly onChange?: () => void;
  readonly onSelect?: () => void;
  readonly now?: () => number;
}

export class Hand {
  #scene: Scene = emptyScene();
  #selected: string[] = [];
  #picked = new PickedBend();
  #history = new History(serialiseScene(this.#scene));
  #nudgedAt = 0;
  readonly #host: HandHost;
  readonly #now: () => number;

  constructor(host: HandHost) {
    this.#host = host;
    this.#now = host.now ?? (() => Date.now());
  }

  get scene(): Scene {
    return this.#scene;
  }

  get selected(): readonly string[] {
    return this.#selected;
  }

  get bend(): Bend | null {
    return this.#picked.bend;
  }

  get canUndo(): boolean {
    return this.#history.canUndo;
  }

  get canRedo(): boolean {
    return this.#history.canRedo;
  }

  get writable(): boolean {
    return this.#host.writable();
  }

  shaft(id: string): ArrowOrLineElement | null {
    return shaftIn(this.#scene, id);
  }

  load(scene: Scene): void {
    this.#scene = scene;
    this.#selected = [];
    this.#picked.letGo();
    this.#history.reset(serialiseScene(scene));
    this.#nudgedAt = 0;
  }

  select(ids: readonly string[]): void {
    this.#selected = [...ids];
    this.#picked.letGo();
    this.#host.onSelect?.();
  }

  pickBend(bend: Bend | null): void {
    this.#picked.pick(bend);
  }

  letGoBend(): void {
    this.#picked.letGo();
  }

  pressDelete(repeated: boolean): boolean {
    return this.#picked.pressDelete(repeated);
  }

  spendBend(): Bend | null {
    return this.#picked.spend();
  }

  /** Read-only refuses before the Scene is touched. Unchanged bytes record no history step and write nothing. */
  land(edit: Edited | null, amend = false): void {
    if (edit === null || !this.#host.writable()) {
      return;
    }
    const after = sceneFile(edit.scene);
    const changed = after !== sceneFile(this.#scene);
    if (changed) {
      this.#scene = edit.scene;
    }
    if (edit.selection !== null) {
      this.select(edit.selection);
    }
    this.#host.onChange?.();
    if (changed) {
      this.#record(amend, after);
    }
  }

  nudge(dx: number, dy: number): void {
    const amend = this.#now() - this.#nudgedAt < NUDGE_BURST_MS;
    const edit = nudged(this.#scene, this.#selected, dx, dy);
    if (edit === null || !this.#host.writable()) {
      return;
    }
    this.land(edit, amend);
    this.#nudgedAt = this.#now();
  }

  /** Returns false when the Shaft is missing, so callers can refresh if needed. */
  switchCorner(bend: Bend, corner: Corner): boolean {
    const edit = cornerSwitched(this.#scene, bend, corner);
    if (edit === null) {
      return false;
    }
    this.land(edit);
    return true;
  }

  /** Returns false when the Shaft is missing or the removal would leave a two-point self-loop. */
  removeBend(bend: Bend): boolean {
    const edit = bendRemoved(this.#scene, bend);
    if (edit === null) {
      return false;
    }
    this.#picked.letGo();
    this.land(edit);
    return true;
  }

  remove(ids: ReadonlySet<string>): void {
    this.land(deleted(this.#scene, this.#selected, ids));
  }

  insert(elements: readonly SceneElement[], landing: Landing): void {
    this.land(pasted(this.#scene, elements, landing));
  }

  /** Never consumes a step when read-only. */
  undo(): void {
    this.#restore(() => this.#history.undo());
  }

  /** Never consumes a step when read-only. */
  redo(): void {
    this.#restore(() => this.#history.redo());
  }

  #record(amend: boolean, after: string): void {
    const changed = amend ? this.#history.amend(after) : this.#history.record(after);
    if (!amend) {
      this.#nudgedAt = 0;
    }
    if (changed) {
      this.#host.save(this.#scene);
    }
  }

  #restore(step: () => string | null): void {
    if (!this.#host.writable()) {
      return;
    }
    const source = step();
    if (source === null) {
      return;
    }
    const parsed = parseScene(source);
    if (!parsed.ok) {
      return;
    }
    this.#scene = parsed.scene;
    this.select(
      this.#selected.filter((id) => this.#scene.elements.some((element) => element.id === id)),
    );
    this.#nudgedAt = 0;
    this.#host.onChange?.();
    this.#host.save(this.#scene);
  }
}
