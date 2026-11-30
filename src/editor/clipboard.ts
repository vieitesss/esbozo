/**
 * The clipboard, as the named actions use it: Copy, Cut and Paste off the async
 * Clipboard API rather than a clipboard event.
 *
 * The API answers later, and a page can name another Scene while it is still
 * answering — another connection, or another Scene opened from the file list
 * under the one in hand — so every call is bound to the Scene it was asked in.
 * A copy that lands after the page moved on says nothing about the one it was
 * for; a paste that arrives late lands in no Scene at all; and a cut deletes
 * exactly the Elements it copied, and none of them when the Scene is no longer
 * the one they came from — the write is awaited and the page keeps taking edits
 * while it runs, so what may be deleted is decided after it lands.
 *
 * A page without the API — a non-secure origin has none — says so in the status
 * line instead of offering a command that cannot run.
 */
import { parseFragment, serialiseScene } from '../scene.js';
import type { Element as SceneElement, Scene } from '../scene.js';
import { fragmentOf } from './elements.js';
import type { SaveTarget } from './connection.js';
import type { Landing } from './edits.js';
import type { Hand } from './hand.js';

export interface ClipboardHost {
  readonly hand: Hand;
  selected(): readonly SceneElement[];
  landing(): Landing;
  token(): number;
  target(): SaveTarget | null;
  status(detail: string): void;
}

function current(host: ClipboardHost, connection: number, target: SaveTarget | null): boolean {
  return connection === host.token() && target === host.target();
}

export function clipboardApi(): Clipboard | null {
  return (navigator as Navigator & { clipboard?: Clipboard }).clipboard ?? null;
}

export function copyTo(
  data: DataTransfer | null,
  scene: Scene,
  selected: readonly SceneElement[],
): boolean {
  if (selected.length === 0 || data === null) {
    return false;
  }
  data.setData('text/plain', fragmentOf(scene, selected));
  return true;
}

export async function copySelection(host: ClipboardHost): Promise<void> {
  const clipboard = clipboardApi();
  if (clipboard === null) {
    host.status('this page cannot use the clipboard: press ⌘C');
    return;
  }
  const connection = host.token();
  const target = host.target();
  try {
    await clipboard.writeText(fragmentOf(host.hand.scene, host.selected()));
  } catch (error) {
    if (current(host, connection, target)) {
      host.status(`cannot copy: ${(error as Error).message}`);
    }
  }
}

export async function cutSelection(host: ClipboardHost): Promise<void> {
  const clipboard = clipboardApi();
  if (clipboard === null) {
    host.status('this page cannot use the clipboard: press ⌘X');
    return;
  }
  const selected = host.selected();
  if (selected.length === 0) {
    return;
  }
  const connection = host.token();
  const target = host.target();
  const copied = new Set(selected.map((element) => element.id));
  const scene = host.hand.scene;
  const before = serialiseScene(scene);
  try {
    await clipboard.writeText(fragmentOf(scene, selected));
  } catch (error) {
    if (current(host, connection, target)) {
      host.status(`cannot cut: ${(error as Error).message}`);
    }
    return;
  }
  if (!current(host, connection, target)) {
    return;
  }
  if (serialiseScene(host.hand.scene) !== before) {
    host.status('the Scene changed during the cut, so nothing was deleted');
    return;
  }
  host.hand.remove(copied);
}

export async function pasteClipboard(host: ClipboardHost): Promise<void> {
  const clipboard = clipboardApi();
  if (clipboard === null) {
    host.status('this page cannot use the clipboard: press ⌘V');
    return;
  }
  const connection = host.token();
  const target = host.target();
  let text: string;
  try {
    text = await clipboard.readText();
  } catch (error) {
    if (current(host, connection, target)) {
      host.status(`cannot paste: ${(error as Error).message}`);
    }
    return;
  }
  if (!current(host, connection, target)) {
    return;
  }
  const scene = host.hand.scene;
  host.hand.insert(parseFragment(text, scene.defaults) ?? [], host.landing());
}
