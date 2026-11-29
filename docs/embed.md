# Embedding the editor

`ez bundle <dir>` writes the editor as one ES module, `<dir>/esbozo-<version>.js`, so a page that is not esbozo's own can hold it with a tag. The version is the one in `package.json`; an existing file of the same name is replaced, so a page pins the bundle with a one-file diff and a reviewer sees which editor version it pinned. Two files land beside it: `Kalam-Regular.ttf`, the font the element fetches from there when the page names none, and `OFL.txt`, that font's licence — both replaced like the module on a second run.

```sh
ez bundle public/     # public/esbozo-0.0.0.js, and Kalam-Regular.ttf and OFL.txt beside it
```

```html
<esbozo-editor
  scene="/sketches/flow.esbozo"
  save="/api/scenes/flow.esbozo"></esbozo-editor>
<script type="module" src="/esbozo-0.0.0.js"></script>
```

A host serving the font elsewhere sets `font` to its URL.

The module registers `<esbozo-editor>` and injects the editor's stylesheet, so the page needs no second file and no build step. It registers the element whatever the page holds at the time, so the tag may be anywhere — before the script, after it, or made by a script of its own later — and it reads each element's attributes whenever they change.

## The attributes

| Attribute | Meaning |
| --- | --- |
| `scene` | A URL a `GET` answers the Scene's source on. A `404` opens an empty canvas that says `new Scene`: a Scene nobody has drawn yet is not an error, and nothing is written until the first edit. Anything else that goes wrong with the read is the server's words in the status line, and a page that could not read its Scene never writes one. Required unless you supply storage through `mount()` (see [Storage functions](#storage-functions-mount)); without either, the status line says what is missing. |
| `save` | A URL a `PUT` takes `{ "scene": "...", "svg": "..." }` on — the body and the answers in [save-api.md](save-api.md), which is also what `ez serve` answers. Leave it out (unless `mount()` supplies a `save` function) and the editor is read-only: it draws, pans, zooms, selects and copies, refuses every edit, puts the tool back to Select, and its status line says `read-only`. A `403` on a save is the server saying the same thing, so from then on the page stops editing, stops asking, and takes no undo step it cannot show. |
| `font` | The URL of the Kalam file the page draws words in. Optional: leave it out and the bundle fetches `./Kalam-Regular.ttf` beside itself (resolved against the module's URL). The bundle carries no font, so the page decides where it lives and which version it is. Each element fetches these bytes once, measures every Label and Text with them (`src/font-metrics.ts`), read with the font's own tables rather than a font library: a full OpenType parser is bigger than the whole budget below. The face the words are drawn in is built from those same bytes, so nothing fetches the file a second time and the drawing always matches the measurement. Give two elements two different files and each measures and draws with its own. |

Every attribute is live. Changing `font` fetches and measures the new file and redraws the Scene in hand in it; a font that will not load leaves the face and the metrics already there, and says so. Changing `scene` or `save` is a new instance of the element: it lets go of the gesture, the half-typed words, the tool in hand, the selection, the history and the writes of the old one, and starts again from its attributes — reading the Scene the `scene` URL names now, whole URL and not file name, and writing nothing until the next edit. Removing `save` rebuilds it read-only, with the Scene still on the canvas.

One connection per element, numbered, and an answer that arrives for one the page has moved on from — a read, a font, a write — is dropped instead of drawn. A write is bound to the Scene it was made for when it is queued: it goes to that `save` URL and to no other, so an edit queued for the old destination lands there or not at all, and a `403` or a failure from an old connection changes nothing on the page.

The focus is the page's until a person clicks into the editor. The element is focusable, and while the focus is inside it the keys and the clipboard are the editor's: every `keydown` and `keyup` stops at the element, handled or not, so host bubble-phase listeners on `document` or `window` never see them. A host capture-phase listener registered before the bundle still sees the event first. With the focus anywhere else — before the first click, or after clicking the host's own words — <kbd>Space</kbd>, the arrows and the host's own shortcuts work as usual.

A load, a save or a font that fails is the server's or the browser's own words in the status line; the editor stays on screen.

## Storage functions: `mount()`

When a Scene does not live behind `GET` and `PUT` URLs, import `mount` from the bundle and pass storage functions to an `<esbozo-editor>` element.

```js
import { mount } from '/esbozo-0.0.0.js';
```

`mount(element, options)` accepts an object with three fields:

```ts
interface MountOptions {
  readonly font?: { readonly url: string };
  readonly load: () => Promise<string | null> | string | null;
  readonly save?: (scene: string, svg: string) => Promise<void> | void;
}
```

Attributes take precedence over `mount()` options:

- If the `scene` attribute is present, the element reads and writes through its URL attributes and ignores `load` and `save`.
- Font resolution checks the `font` attribute first, then `options.font.url`, and falls back to `./Kalam-Regular.ttf` beside the bundle.
- Calling `mount()` on an already connected element rebuilds it with the new options.

Omit `save` to open the editor in read-only mode. The editor displays `read-only` in the status line and refuses edits.

Writes queue one at a time per element. If `save` throws or returns a rejected Promise, the status line shows the error message and the element dispatches `esbozo:save` with `state: 'failed'` and `detail` set to that message.

The following example stores a Scene and its rendered SVG in `localStorage`:

```html
<esbozo-editor id="sketch"></esbozo-editor>
<script type="module">
  import { mount } from '/esbozo-0.0.0.js';

  const key = 'my-sketch';
  mount(document.getElementById('sketch'), {
    load: () => localStorage.getItem(key),
    save: (scene, svg) => {
      localStorage.setItem(key, scene);
      localStorage.setItem(`${key}:svg`, svg);
    },
  });
</script>
```

## Events

`<esbozo-editor>` dispatches a `CustomEvent` named `esbozo:save` on the element whenever its saved state changes (both the bundle and the served page dispatch it; the status line is unchanged). It does not bubble (`bubbles: false`, `composed: false`) and is not cancelable, so attach listeners directly on the element:

```js
editor.addEventListener('esbozo:save', ({ detail: { state, detail } }) => {
  // state: 'idle' | 'saving' | 'saved' | 'new' | 'failed'
  // detail: failure message when state === 'failed', '' otherwise
});
```

It fires only when `state` or `detail` differs from the last dispatched pair. Because the editor starts in `idle`, opening an existing Scene in read-only mode fires no event. An attribute-driven rebuild (such as changing `scene` or `save`) resets from `saved`, `failed`, or `new` back to `idle` and therefore fires `idle` before the new Scene loads.

## The tool rail

The Rail floats anywhere inside the editor's box, fixed to the screen regardless of pan, zoom, or Scene content. By default it starts at the middle of the top edge, `16px` in. Drag it from a tool tile or the padding around the tiles to move it. The editor box's two corner-to-corner diagonals divide the box into four spaces. The Rail lies horizontally in the top and bottom spaces and stands vertically in the left and right spaces. Orientation follows the pointer live during a drag and holds until the pointer crosses `16px` past a diagonal.

A press that moves only a few pixels still counts as a click and picks that tool. A longer drag moves the Rail and picks no tool. Pressing <kbd>Escape</kbd>, losing window focus, or cancelling the pointer returns the Rail to its previous place. Moving the Rail never changes the Scene. It works in read-only mode, writes no file, and adds no undo step.

Each drop stores the Rail's centre as fractions of the editor's box and its orientation in `localStorage` under `esbozo.rail` as JSON:

```json
{"x": 0.5, "y": 0.06, "orientation": "lying"}
```

The older bare side words `top`, `bottom`, `left`, and `right` still map to the middle of each edge, `16px` in. That key belongs to the origin, not to an element or Scene. Each editor reads `esbozo.rail` once at startup. Open editors do not follow each other live, and the last drop wins on the next load. When storage is blocked or holds an invalid value, the Rail starts at the middle of the top edge and still moves for that visit.

The command palette's four `Tool rail:` rows place the Rail at the middle of each edge, `16px` in, with no keyboard shortcut. When a standing Rail does not fit in a short editor, it lies. When a lying Rail does not fit in a narrow editor, it stands. If neither fits, it lies and clips at the box edge. The keys <kbd>V</kbd>, <kbd>R</kbd>, <kbd>E</kbd>, <kbd>D</kbd>, <kbd>A</kbd>, <kbd>S</kbd>, <kbd>T</kbd>, and <kbd>1</kbd> to <kbd>7</kbd>, plus the command palette, still reach every tool.

## Two elements on one page

Each element is an editor of its own: its own Scene, its own font, its own save URL and its own dot Grid — the Grid is a pattern of its own, so two editors never fill their dots from each other. The keyboard and the clipboard go to the element the focus is inside, so a nudge in one is never a save in the other, and a page nobody has clicked into keeps its own keys. Each Rail measures its own element's box and floats inside it, so two editors of different sizes position and orient their Rails independently.

## What it is, and what it is not

The element is the editor the served page shows — one implementation, `src/editor/`, with the same Renderer and the same Layout — and the single Scene is a third implementation of the storage seam in `src/editor/files.ts` (`src/editor/scene-url.ts`), after a picked folder and a served one. There is no fork of the editor in the bundle.

So it has the whole editor: the tool rail, the Grid, selection, Snap, the keyboard shortcuts, autosave on every change, and no unsaved-changes prompt. What it does not have is esbozo's page around it: there is no folder to browse and no second Scene to create, so those two handles are hidden, and no PNG export — a PNG draws its words from the font's outlines and its paper and ink from the served page's palette, and the bundle has the metrics alone. The command palette lists both Export rows greyed out, saying to use `ez png` on the Scene file instead.

## Where it sits

The element is a block in the host's content: `display: block`, full width, `480px` tall, and the page flows after it. Give it a height of your own to make it another size:

```css
esbozo-editor { height: 70vh }
```

Every rule the bundle writes is rooted at `esbozo-editor`, so the host page keeps its own margins, its own font, its own scrolling and its own custom properties: the editor's palette (`--ink`, `--paper`, `--font-hand` and the rest) is declared on the element, not on `:root`. The injected stylesheet goes in first, so a host rule of the same specificity wins.

When `<html data-theme>` is absent, the bundle follows `prefers-color-scheme` live. When `data-theme` is set on `<html>` (including late, after load), it wins over `prefers-color-scheme`: `"dark"` draws dark paper and any other value draws light.

A host that scales the element with CSS `transform: scale(...)` or `zoom` works as-is: pointer positions and layout measurements convert through the element's scale.

## Host integration walkthrough

If you embed `<esbozo-editor>` in an existing site, the bundle covers the editor chrome and browser plumbing so your host only handles files and page layout.

### What the bundle already does

The bundle ships with these host-facing behaviours built in:

- [Default font loading](#the-attributes) from `./Kalam-Regular.ttf` beside the bundle.
- [Live `prefers-color-scheme` tracking](#where-it-sits) with `<html data-theme>` override.
- [Key and clipboard isolation](#the-attributes) while focus stays inside the element.
- [The `esbozo:save` event](#events) for save state changes.
- [Function-based storage with `mount()`](#storage-functions-mount) when Scenes do not live at HTTP URLs.
- [Per-element write ordering](#the-attributes) that queues saves one at a time and drops responses from replaced connections, also used by [`mount()`](#storage-functions-mount).

### What the host must do

1. Serve the folder `ez bundle` wrote: `esbozo-<version>.js` and the `Kalam-Regular.ttf` and `OFL.txt` beside it.
2. Expose two Scene endpoints following [save-api.md](save-api.md). `GET` returns the Scene text or `404` for a new Scene. `PUT` or `POST` accepts `{ "scene": "...", "svg": "..." }` with `content-type: application/json`, writes the Scene and sibling `.svg`, and returns `200` with `{}`.
3. Check SVG freshness when your host caches or serves rendered SVGs. The Renderer stamps each `<svg>` with `data-scene-hash="sha256:<hash>"` from the Scene's canonical form, described in [schema.md](schema.md#canonical-form). Neither `ez serve` nor the reference server checks that attribute on save, so compare it against the Scene's canonical SHA-256 or re-render with `ez render`.

Use [examples/host-server/](../examples/host-server/) and [its README](../examples/host-server/README.md) as a reference server for nested Scene paths. It shows the path-safety rules for percent-encoding, dot segments, hidden segments, and symlinks, along with a per-SVG write queue, atomic temp-plus-rename writes, and a `--render` flag that runs `ez render` on save.

### What a host adds on top

A blog host adds page-specific glue around the element, such as figure layout around the rendered diagram and a prompt for creating a new diagram. Key isolation used to be host glue as well, and it now lives in the bundle.

## Size

The bundle is one minified file, Rough.js and the editor's stylesheet included, of about 60 kB gzipped. `test/embed-bundle.test.ts` measures it and prints the number on every run, and fails if it grows past 64 kB gzipped, so a dependency that quietly doubles it cannot land unnoticed.
