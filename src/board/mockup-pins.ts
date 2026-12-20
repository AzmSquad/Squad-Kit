import type { MockupPin, PinElement, PlanComment } from './types.js';
import { BoardActionError } from './actions/errors.js';

/*
 * Pins on the design's mockup (BUG-4.1): a pin is a plan comment on the part "mockup" with a place on it. The mockup
 * page itself reports the place and the element under it (MOCKUP_PINS in console/api/mockup.ts), so everything here
 * came from a page an agent wrote: each field is checked and cut to size before it is kept or quoted to the Architect.
 */

/** At most this many pins in one Send back. */
export const MAX_PINS = 50;
const MAX_NOTE = 2000;

const BAD_PIN = 'A pin on the mockup could not be read. Remove it and pin that place again.';

function percent(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) throw new BoardActionError(BAD_PIN);
  return Math.round(v * 10) / 10;
}

/** A short single line of words, or undefined. Control characters and quotes that would break the note go. */
function words(v: unknown, max: number): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || v.length > max * 4) throw new BoardActionError(BAD_PIN);
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return undefined;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function matching(v: unknown, re: RegExp, max: number): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || v.length > max || !re.test(v)) throw new BoardActionError(BAD_PIN);
  return v;
}

const TAG = /^[a-z][a-z0-9-]{0,30}$/;
/** body>div:nth-of-type(2)>header>span:nth-of-type(1): only tags and positions, so it is safe to look up again. */
const PATH = /^[a-z][a-z0-9-]*(:nth-of-type\(\d{1,4}\))?(>[a-z][a-z0-9-]*(:nth-of-type\(\d{1,4}\))?)*$/;

function cleanElement(raw: unknown): PinElement {
  if (!raw || typeof raw !== 'object') throw new BoardActionError(BAD_PIN);
  const e = raw as Record<string, unknown>;
  const tag = matching(e.tag, TAG, 31);
  if (!tag) throw new BoardActionError(BAD_PIN);
  const out: PinElement = { tag };
  const text = words(e.text, 80);
  const role = matching(e.role, /^[a-z][a-z-]{0,30}$/, 31);
  const area = words(e.area, 60);
  const id = words(e.id, 100);
  const path = matching(e.path, PATH, 400);
  if (text) out.text = text;
  if (role) out.role = role;
  if (area) out.area = area;
  if (id) out.id = id;
  if (path) out.path = path;
  return out;
}

/** A pin as the page sent it, checked field by field. Throws when any part of it is wrong. */
export function cleanPin(raw: unknown): MockupPin {
  if (!raw || typeof raw !== 'object') throw new BoardActionError(BAD_PIN);
  const p = raw as Record<string, unknown>;
  // The number goes on after the pins sent last time (pin 3 after pins 1 and 2), so it can pass MAX_PINS; the count cannot.
  if (typeof p.n !== 'number' || !Number.isSafeInteger(p.n) || p.n < 1) throw new BoardActionError(BAD_PIN);
  return { n: p.n, x: percent(p.x), y: percent(p.y), dx: percent(p.dx), dy: percent(p.dy), el: cleanElement(p.el) };
}

/** The mockup comments of a Send back, checked: each has a note, a good pin and its own number. */
export function cleanPinComments(comments: PlanComment[], hasMockup: boolean): PlanComment[] {
  const pins = comments.filter((c) => c?.part === 'mockup');
  if (!pins.length) return [];
  if (!hasMockup) throw new BoardActionError('This design has no mockup to pin notes on.');
  if (pins.length > MAX_PINS) throw new BoardActionError(`At most ${MAX_PINS} pins at once.`);
  const seen = new Set<number>();
  return pins.map((c) => {
    const pin = cleanPin(c.pin);
    if (seen.has(pin.n)) throw new BoardActionError(BAD_PIN);
    seen.add(pin.n);
    const text = typeof c.text === 'string' ? c.text.trim() : '';
    if (!text) throw new BoardActionError(`Write a note for pin ${pin.n} or remove it.`);
    if (text.length > MAX_NOTE) throw new BoardActionError(`The note for pin ${pin.n} is too long. Keep it under ${MAX_NOTE} characters.`);
    return { part: 'mockup', text, pin };
  });
}

const KIND: Record<string, string> = {
  button: 'button',
  a: 'link',
  input: 'field',
  textarea: 'field',
  select: 'list to pick from',
  img: 'picture',
  svg: 'icon',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  p: 'text',
  li: 'list item',
  ul: 'list',
  ol: 'list',
  table: 'table',
  tr: 'table row',
  td: 'table cell',
  th: 'table heading',
  span: 'label',
  label: 'label',
  small: 'label',
  b: 'label',
  strong: 'label',
  em: 'label',
  i: 'label',
  header: 'header',
  nav: 'navigation',
  footer: 'footer',
  aside: 'side panel',
  main: 'main area',
  form: 'form',
  dialog: 'dialog',
  body: 'page',
  html: 'page',
};

const ROLE: Record<string, string> = { button: 'button', link: 'link', tab: 'tab', checkbox: 'checkbox', textbox: 'field', heading: 'heading', img: 'picture', dialog: 'dialog', menuitem: 'menu item' };

/** "the 'Your turn' label in the chat header", from what the page said about the element. */
export function pinElementText(el: PinElement): string {
  const kind = (el.role && ROLE[el.role]) || KIND[el.tag] || 'box';
  if (kind === 'page') return 'the page itself';
  const text = el.text ? ` '${el.text.replace(/'/g, '’')}'` : '';
  const area = el.area && el.area !== kind ? ` in the ${el.area}` : '';
  return `the${text} ${kind}${area}`;
}

/** "Pin 1 on the mockup, 62% across and 8% down, on the 'Your turn' label in the chat header" */
export function pinText(pin: MockupPin): string {
  return `Pin ${pin.n} on the mockup, ${Math.round(pin.x)}% across and ${Math.round(pin.y)}% down, on ${pinElementText(pin.el)}`;
}
