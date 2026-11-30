/**
 * The Style note's art: one pencil icon per pick, drawn the way the Rail draws
 * its tools.
 *
 * The table is keyed by the values the Scene holds, not by the words a button
 * says, so a value the schema offers with no art here is a type error. The
 * controls that show words or colours instead (Grey's swatches, the Size row's
 * letters and the Snap switch) are simply not keys of the table, so a lookup for
 * them answers null and the note keeps what it had.
 *
 * Every icon is drawn twice, the second pass as a `.ghost`, because the strip
 * this note lives beside draws its tools as two pencil passes. The stroke is
 * `currentColor`, so a pressed button's ink is the paper it sits on, and the
 * whole art is `aria-hidden`: a button is known by its name, never by its
 * picture.
 */
import { CORNERS, FILL_KINDS, HEADS, STROKE_STYLES, STROKE_WIDTHS, TEXT_ALIGNS, TONES } from '../scene.js';
import type { ArrangeAct } from './arrange.js';

type StrokeWidth = (typeof STROKE_WIDTHS)[number];
type StrokeStyle = (typeof STROKE_STYLES)[number];
type FillKind = (typeof FILL_KINDS)[number];
type Corner = (typeof CORNERS)[number];
type Tone = (typeof TONES)[number];
type TextAlign = (typeof TEXT_ALIGNS)[number];
type Head = (typeof HEADS)[number];
/** The roughness ladder as the Scene stores it: the steps from `ROUGHNESS_MIN` to `ROUGHNESS_MAX`. */
type Roughness = '0' | '1' | '2';

/** The art each of a control's values has. A value with no icon cannot compile. */
interface StyleArt {
  roughness: Record<Roughness, string>;
  'stroke.width': Record<StrokeWidth, string>;
  'stroke.style': Record<StrokeStyle, string>;
  'fill.kind': Record<FillKind, string>;
  tone: Record<Tone, string>;
  corners: Record<Corner, string>;
  'heads.start': Record<Head, string>;
  'heads.end': Record<Head, string>;
  textAlign: Record<TextAlign, string>;
}

/** A short shaft a Head sits on, drawn the same way for all four heads. */
const SHAFT = 'M4.5 12h10.4';

/** One head of a shaft: the end it is drawn with, on the right of a short line. */
const HEADS_ART: Record<Head, string> = {
  none: `<path d="M4.5 12h15"/>`,
  arrow: `<path d="${SHAFT}M15 12l-3.7-3.3M15 12l-3.7 3.3"/>`,
  dot: `<path d="${SHAFT}"/><circle cx="16.4" cy="12" r="2.5" fill="currentColor" stroke="none"/>`,
  bar: `<path d="${SHAFT}M17.7 7.7v8.6"/>`,
};

/** A small square, and the diagonals that hatch it. */
const SQUARE = 'x="5" y="7" width="14" height="10" rx="1.2"';

const ART: StyleArt = {
  roughness: {
    // A drawn line, straight, gently wavy, scribbly.
    '0': `<path d="M4 12h16"/>`,
    '1': `<path d="M4 13q2-3.6 4 0t4 0t4 0t4 0"/>`,
    '2': `<path d="M4 13.8l2.2-5 2 6.4 2.4-6.2 2.2 5.6 2.4-5.2 2.4 4.8"/>`,
  },
  'stroke.width': {
    thin: `<path d="M4 12h16" stroke-width="0.8"/>`,
    bold: `<path d="M4 12h16" stroke-width="1.8"/>`,
    extra: `<path d="M4 12h16" stroke-width="3"/>`,
  },
  'stroke.style': {
    solid: `<path d="M4 12h16"/>`,
    dashed: `<path d="M4 12h16" stroke-dasharray="4.4 2.8"/>`,
    dotted: `<path d="M4 12h16" stroke-dasharray="0.1 3.2"/>`,
  },
  'fill.kind': {
    none: `<rect ${SQUARE}/>`,
    solid: `<rect ${SQUARE} fill="currentColor"/>`,
    hachure: `<rect ${SQUARE}/><path d="M5 16.2L14.2 7M8.2 17L18.2 7M13 16.9L19 10.9"/>`,
    'cross-hatch': `<rect ${SQUARE}/><path d="M5 16.2L14.2 7M8.2 17L18.2 7M13 16.9L19 10.9M5 7.8L14.2 17M8.2 7L18.2 17M13 7.1L19 13.1"/>`,
  },
  tone: {
    ink: `<circle cx="12" cy="12" r="5.6"/>`,
    muted: `<circle cx="12" cy="12" r="2.3" fill="currentColor" stroke="none"/>`,
  },
  corners: {
    sharp: `<path d="M6 18.5V6h12.5"/>`,
    round: `<path d="M6 18.5V9.5a3.5 3.5 0 0 1 3.5-3.5h9"/>`,
  },
  'heads.start': HEADS_ART,
  'heads.end': HEADS_ART,
  textAlign: {
    left: `<path d="M4 6.5h16M4 12h10.4M4 17.5h13"/>`,
    center: `<path d="M4 6.5h16M6.8 12h10.4M5.5 17.5h13"/>`,
    right: `<path d="M4 6.5h16M9.6 12h10.4M7 17.5h13"/>`,
  },
};

/** The actions the note draws as art: every one of the registry's arrange acts. */
const ACT_ART: Record<ArrangeAct, string> = {
  'order-back': `<path d="M12 4.6v10.2M12 14.8l-3.2-3.2M12 14.8l3.2-3.2M6.8 19.2h10.4"/>`,
  'order-backward': `<path d="M12 4.6v14M12 18.6l-3.4-3.4M12 18.6l3.4-3.4"/>`,
  'order-forward': `<path d="M12 19.4v-14M12 5.4l-3.4 3.4M12 5.4l3.4 3.4"/>`,
  'order-front': `<path d="M12 19.4V9.2M12 9.2L8.8 12.4M12 9.2l3.2 3.2M6.8 4.8h10.4"/>`,
  // Line up: bars set against the axis line they are lined up with, drawn light
  // so the bars read as what moves.
  'align-left': `<path d="M4.5 4.5v15" stroke-width="1"/><path d="M6.6 8.6h11.4M6.6 15.4h7.2"/>`,
  'align-centre': `<path d="M12 4.5v15" stroke-width="1"/><path d="M6.3 8.6h11.4M8.4 15.4h7.2"/>`,
  'align-right': `<path d="M19.5 4.5v15" stroke-width="1"/><path d="M6 8.6h11.4M10.2 15.4h7.2"/>`,
  'align-top': `<path d="M4.5 4.5h15" stroke-width="1"/><path d="M8.6 6.6v12M15.4 6.6v7"/>`,
  'align-middle': `<path d="M4.5 12h15" stroke-width="1"/><path d="M8.6 4.8v14.4M15.4 8.2v7.6"/>`,
  'align-bottom': `<path d="M4.5 19.5h15" stroke-width="1"/><path d="M8.6 4.8v12.6M15.4 9.8v7.6"/>`,
  // Spread: the two ends it spreads between, and the arrow that spreads them.
  'distribute-horizontal': `<path d="M4.5 6.5v11M19.5 6.5v11M8 12h8M8 12l3-2.8M8 12l3 2.8M16 12l-3-2.8M16 12l-3 2.8"/>`,
  'distribute-vertical': `<path d="M6.5 4.5h11M6.5 19.5h11M12 8v8M12 8l-2.8 3M12 8l2.8 3M12 16l-2.8-3M12 16l2.8-3"/>`,
};

/** One icon, drawn twice so it reads as two pencil passes, like the Rail's. */
function drawn(art: string): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${art}<g class="ghost">${art}</g></svg>`;
}

/**
 * The icon for one value of one style control, or null where the control shows
 * something else: Grey's swatches, the Size row's letters and the Snap switch.
 */
export function styleIcon(key: string, value: string): string | null {
  if (!Object.hasOwn(ART, key)) {
    return null;
  }
  const art = ART[key as keyof StyleArt] as Record<string, string | undefined>;
  const found = art[value];
  return found === undefined ? null : drawn(found);
}

/** The icon for one registry action the note draws, or '' for an action it words. */
export function actIcon(id: string): string {
  return Object.hasOwn(ACT_ART, id) ? drawn(ACT_ART[id as ArrangeAct]) : '';
}
