const LIMIT = 200;

const BYTE_BUDGET = 4 * 1024 * 1024;

const ENCODER = new TextEncoder();

function bytesOf(source: string): number {
  return ENCODER.encode(source).length;
}

export class History {
  #past: string[] = [];
  #future: string[] = [];
  #present: string;
  #pastBytes = 0;
  #futureBytes = 0;
  #presentBytes: number;

  constructor(present: string) {
    this.#present = present;
    this.#presentBytes = bytesOf(present);
  }

  get canUndo(): boolean {
    return this.#past.length > 0;
  }

  get canRedo(): boolean {
    return this.#future.length > 0;
  }

  /**
   * Returns false, and records nothing, when the change left the Scene as it
   * was.
   */
  record(after: string): boolean {
    if (after === this.#present) {
      return false;
    }
    this.#past.push(this.#present);
    this.#pastBytes += this.#presentBytes;
    this.#setPresent(after);
    this.#future = [];
    this.#futureBytes = 0;
    this.#trim();
    return true;
  }

  amend(after: string): boolean {
    if (after === this.#present) {
      return false;
    }
    if (this.#past.length === 0) {
      return this.record(after);
    }
    this.#setPresent(after);
    this.#future = [];
    this.#futureBytes = 0;
    this.#trim();
    return true;
  }

  undo(): string | null {
    const previous = this.#past.pop();
    if (previous === undefined) {
      return null;
    }
    this.#pastBytes -= bytesOf(previous);
    this.#future.push(this.#present);
    this.#futureBytes += this.#presentBytes;
    this.#setPresent(previous);
    return previous;
  }

  redo(): string | null {
    const next = this.#future.pop();
    if (next === undefined) {
      return null;
    }
    this.#futureBytes -= bytesOf(next);
    this.#past.push(this.#present);
    this.#pastBytes += this.#presentBytes;
    this.#setPresent(next);
    this.#trim();
    return next;
  }

  reset(present: string): void {
    this.#past = [];
    this.#future = [];
    this.#pastBytes = 0;
    this.#futureBytes = 0;
    this.#setPresent(present);
  }

  #setPresent(source: string): void {
    this.#present = source;
    this.#presentBytes = bytesOf(source);
  }

  #trim(): void {
    while (
      this.#past.length > LIMIT ||
      this.#pastBytes + this.#futureBytes + this.#presentBytes > BYTE_BUDGET
    ) {
      const dropped = this.#past.shift();
      if (dropped === undefined) {
        return;
      }
      this.#pastBytes -= bytesOf(dropped);
    }
  }
}
