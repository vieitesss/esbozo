/**
 * The Style note: what the selection's style, order and lining up are, on a note
 * a person drags anywhere on the page by its tape, its title or its paper.
 *
 * One function returns the note's markup for a selection, and the editor swaps
 * it in when the selection or its style changes. Buttons carry what they do in
 * their dataset: `data-style` and `data-value` pick a style (see `style.ts`),
 * `data-act` names an action in the registry (see `actions.ts`). Each button also names itself, the
 * row and the value together, so a control is known by what it says rather than
 * by the markup around it. Nothing here reads or writes the Scene, so the menu
 * can be rebuilt at any time without losing an edit.
 *
 * A button's face is drawn: the value's icon from `note-icons.ts`, with the
 * words kept as its name and its tooltip, so the note holds one line per row
 * and a person still reads what a pick does. Grey's swatches, the Size track
 * and the Snap switch keep their own looks: a colour, a bare segment, a word.
 *
 * The note is shorter than the prototype's: each row puts its name above its
 * buttons, and the rows are grouped into the Element's look, its words, Snap,
 * and one ruled group of Line up and Spread, so a whole selection's controls fit
 * a 768px-high window. Order sits in the header, beside the name of what is
 * selected: the title, the four Order buttons and the id are one line at 220px.
 * The rows are one box of their own, which scrolls when the window is too short
 * to show them, so the note never hangs a row past its border. A group only
 * shows the controls every selected Element can use, and a row whose Elements
 * share no value says `mixed`. A button whose action has nothing it can move is
 * offered disabled, rather than silently saving nothing.
 */
import { greyColour } from '../renderer.js';
import type { ArrowOrLineElement, Element } from '../scene.js';
import { snapTargetId } from '../scene.js';
import { ACTIONS } from './actions.js';
import type { ActionGroup, ActionState } from './actions.js';
import { movableCount } from './arrange.js';
import { actIcon, styleIcon } from './note-icons.js';
import { ENDS, endPoint, snapOn } from './snap.js';
import type { End } from './snap.js';
import { controlsFor, sharedValue } from './style.js';
import type { StyleControl } from './style.js';

const TYPE_NAMES: Record<Element['type'], string> = {
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  diamond: 'Diamond',
  arrow: 'Arrow',
  line: 'Line',
  text: 'Text',
};

/** What the note shows for this selection, as markup. */
export function styleNote(elements: readonly Element[]): string {
  if (elements.length === 0) {
    return '';
  }
  return `${GRIP}${head(elements)}${rows(elements)}`;
}

/**
 * The note's rows, in one box: the note caps its own height, so a window too
 * short to show every row scrolls this box rather than hanging the last rows
 * past the note's border. The header stays above it, so what is selected and its
 * Order buttons are always on the paper.
 */
function rows(elements: readonly Element[]): string {
  return `<div class="rows">${styleRows(elements)}${snapRows(elements)}${lineUpRows(elements)}</div>`;
}

/**
 * The tape's own press. The tape is a pseudo-element, which takes no press it
 * can tell from the paper's, so the drag needs a real one where the tape is: it
 * is hidden from the page's own reading, and holds nothing.
 */
const GRIP = '<span class="grip" aria-hidden="true"></span>';

/**
 * What is selected, the Order buttons, and the id of the one Element: the title,
 * the four Order buttons and the id, on one line at 220px. Order always has the
 * selection it needs, so the header carries its buttons rather than a row.
 */
function head(elements: readonly Element[]): string {
  const first = elements[0]!;
  const name = elements.length === 1 ? TYPE_NAMES[first.type] : `${elements.length} Elements`;
  const id = elements.length === 1 ? `<span title="${escapeHtml(first.id)}">${escapeHtml(first.id)}</span>` : '';
  const state: ActionState = { selected: elements.length, movable: movableCount(elements) };
  return (
    `<div class="head"><b>${name}</b>` +
    `<div class="acts" role="group" aria-label="Order">${actButtons('Order', state)}</div>` +
    `${id}</div>`
  );
}

/**
 * A rebuild key for the note: the fields the note renders, and nothing else.
 * Moving or resizing an Element leaves every one of them alone, so a drag that
 * changes no style leaves the markup as it is.
 */
export function menuSignature(elements: readonly Element[]): string {
  const first = elements[0];
  if (first === undefined) {
    return '';
  }
  const head = elements.length === 1 ? `${first.type}:${first.id}` : `${elements.length}`;
  const styles = controlsFor(elements).map(
    (control) => `${control.key}=${sharedValue(elements, control.key) ?? 'mixed'}`,
  );
  return `${head}|${movableCount(elements)}|${snapSignature(elements)}|${styles.join(',')}`;
}

/**
 * What each end of the selected arrow or line is attached to, and whether its
 * Snap switch is on. Attaching, freeing or switching an end has to rebuild the
 * note, because a Snap is not a style: the rows it shows are not among the
 * controls.
 *
 * The pair is written as JSON so a target id can never be mistaken for the
 * absence of one: an Element may be called `-`, `null` or anything else, and a
 * row for it is not the row a free end shows. A free end's switch is part of
 * the pair too, so turning one off over the paper leaves no stale row behind.
 */
function snapSignature(elements: readonly Element[]): string {
  const first = elements.length === 1 ? elements[0] : undefined;
  if (first === undefined || (first.type !== 'arrow' && first.type !== 'line')) {
    return '';
  }
  return JSON.stringify(
    ENDS.map((end) => [snapTargetId(endPoint(first, end)), snapOn(first, end)]),
  );
}

function styleRows(elements: readonly Element[]): string {
  const rows = controlsFor(elements).map((control) => controlRow(control, elements));
  return rows.length === 0 ? '' : `<div class="group">${rows.join('')}</div>`;
}

/**
 * The Snap rows: for one arrow or line, each end says what it is attached to, or
 * that it is free, and carries its own Snap switch. A mixed selection has no
 * Snap rows: there is one end per Element, and the note would have to say which
 * Element each row belonged to.
 */
function snapRows(elements: readonly Element[]): string {
  const first = elements.length === 1 ? elements[0] : undefined;
  if (first === undefined || (first.type !== 'arrow' && first.type !== 'line')) {
    return '';
  }
  const rows = ENDS.map((end) => endRow(first, end));
  return `<div class="group">${rows.join('')}</div>`;
}

/**
 * One end of an arrow or line: `attached to post`, or `free`, and its Snap
 * switch, named for the end it belongs to so a row and its control read as one.
 * The switch is a button, so Tab reaches it and Space or Enter flips it.
 */
function endRow(element: ArrowOrLineElement, end: End): string {
  const attached = snapTargetId(endPoint(element, end));
  const label = end === 'start' ? 'Snap start' : 'Snap end';
  const state =
    attached === null
      ? '<span class="end">free</span>'
      : `<span class="end on">attached to <b>${escapeHtml(attached)}</b></span>`;
  const toggle =
    `<button type="button" data-act="snap-${end}" aria-pressed="${snapOn(element, end)}"` +
    ` aria-label="${label}">snap</button>`;
  return (
    `<div class="row"><span class="row-label">${label}</span>` +
    `<div class="acts" role="group" aria-label="${label}">${state}${toggle}</div></div>`
  );
}

function controlRow(control: StyleControl, elements: readonly Element[]): string {
  const shared = sharedValue(elements, control.key);
  const buttons = control.choices
    .map((choice) => choiceButton(control, choice.value, choice.label, choice.value === shared))
    .join('');
  const mixed = shared === null ? '<span class="mix">mixed</span>' : '';
  const kind = `seg${control.swatches === true ? ' greys' : ''}${control.track === true ? ' track' : ''}`;
  return (
    `<div class="row"><span class="row-label">${control.label}</span>` +
    `<div class="${kind}" role="group" aria-label="${control.label}">${buttons}${mixed}</div></div>`
  );
}

/** One button, named by its row and its value: `Grey: grey 6`. */
function buttonName(label: string, choice: string): string {
  return `${label}: ${choice}`;
}

/**
 * One button: the value's icon where it has one. Grey keeps its swatch and the
 * Size track keeps a bare segment, because its four steps are a ladder a person
 * reads from the filled one rather than from letters.
 */
function choiceButton(
  control: StyleControl,
  value: string,
  label: string,
  pressed: boolean,
): string {
  const name = buttonName(control.label, label);
  const state =
    ` data-style="${control.key}" data-value="${value}" aria-pressed="${pressed}"` +
    ` aria-label="${name}"`;
  if (control.swatches === true) {
    const colour = greyColour(Number(value));
    return `<button type="button"${state} title="${label}" style="background: ${colour}"></button>`;
  }
  const art = styleIcon(control.key, value);
  const face = art ?? (control.track === true ? '' : label);
  return `<button type="button"${state} title="${name}">${face}</button>`;
}

/**
 * The rows that line a selection up, under one rule of their own: Line up needs
 * two Elements selected and Spread three (`minSelected`), and a button is
 * disabled when the action's own rule says it has nothing it can move. So the
 * note and the palette cannot offer different things.
 *
 * The registry's group stays `Arrange`, which is the palette's heading; the note
 * reads `Line up`. Both rows are the same set of actions, named by the group
 * they belong to.
 */
const RULED_ROWS: readonly { readonly group: ActionGroup; readonly label: string }[] = [
  { group: 'Arrange', label: 'Line up' },
  { group: 'Spread', label: 'Spread' },
];

function lineUpRows(elements: readonly Element[]): string {
  const state: ActionState = { selected: elements.length, movable: movableCount(elements) };
  const rows = RULED_ROWS.map((row) => actRow(row.group, row.label, state)).filter(
    (row) => row !== '',
  );
  return rows.length === 0 ? '' : `<div class="group ruled">${rows.join('')}</div>`;
}

/** One group's buttons, in registry order: the row's own markup, without a row. */
function actButtons(group: ActionGroup, state: ActionState): string {
  return ACTIONS.filter(
    (action) => action.group === group && state.selected >= action.minSelected,
  )
    .map(
      (action) =>
        `<button type="button" class="art" data-act="${action.id}"` +
        `${action.reason(state) === null ? '' : ' disabled'}` +
        ` aria-label="${action.name}" title="${action.name}">${actIcon(action.id)}</button>`,
    )
    .join('');
}

function actRow(group: ActionGroup, label: string, state: ActionState): string {
  const markup = actButtons(group, state);
  if (markup === '') {
    return '';
  }
  return (
    `<div class="row"><span class="row-label">${label}</span>` +
    `<div class="acts" role="group" aria-label="${label}">${markup}</div></div>`
  );
}

/** An Element id, escaped: the note shows it, and an id is the author's text. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
