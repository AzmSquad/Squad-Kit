import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { MOCKUP_PINS } from '../../src/console/api/mockup.js';

/**
 * The small script inside every served mockup (BUG-4.1), run in a jsdom page: in comment mode a click reports the
 * element under it and does not press the mockup's own button; it finds a sent pin again on a new mockup by its id,
 * then its words, then its place in the page, and says which sent pins it could not find.
 */

const file = (f: string) => fileURLToPath(new URL(`../../console-ui/${f}`, import.meta.url));
const { JSDOM } = (await import(/* @vite-ignore */ file('node_modules/jsdom/lib/api.js'))) as { JSDOM: new (html: string, opts: object) => { window: any } };

type Said = { squadKit: string; [k: string]: any };

/** A mockup page with the pin script at its end. What it tells its frame is caught in `said`. */
function mockup(body: string) {
  const said: Said[] = [];
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${body}\n${MOCKUP_PINS}</body></html>`, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(w: any) {
      // The page's frame is the page itself here: catch what it says to it.
      w.postMessage = (m: Said) => said.push(m);
    },
  });
  const w = dom.window;
  const board = (data: object) => w.dispatchEvent(new w.MessageEvent('message', { data, source: w }));
  const click = (el: any) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  return { w, doc: w.document, said, board, click };
}

const CHAT = `<div class="app"><header class="chat-header"><span id="turn">Your turn</span><button id="go" onclick="document.body.dataset.pressed='yes'">Send</button></header><main><p>Hello</p></main></div>`;

describe('the pin script inside the mockup', () => {
  it('says it is ready, and stays out of the way until the board turns comment mode on', () => {
    const m = mockup(CHAT);
    expect(m.said).toEqual([{ squadKit: 'mockup-ready' }]);
    m.click(m.doc.getElementById('go'));
    expect(m.doc.body.dataset.pressed).toBe('yes');
    expect(m.said.filter((s) => s.squadKit === 'mockup-pin')).toHaveLength(0);
  });

  it('in comment mode a click reports the element under it and does not press the mockup', () => {
    const m = mockup(CHAT);
    m.board({ squadKit: 'mockup-pins', comment: true, pins: [] });
    expect(m.doc.documentElement.classList.contains('squad-kit-commenting')).toBe(true);
    m.click(m.doc.getElementById('turn'));
    m.click(m.doc.getElementById('go'));
    expect(m.doc.body.dataset.pressed).toBeUndefined();
    const pins = m.said.filter((s) => s.squadKit === 'mockup-pin');
    expect(pins).toHaveLength(2);
    expect(pins[0]!.el).toEqual({ tag: 'span', text: 'Your turn', area: 'chat header', id: 'turn', path: 'body>div:nth-of-type(1)>header:nth-of-type(1)>span:nth-of-type(1)' });
    expect(pins[1]!.el).toMatchObject({ tag: 'button', text: 'Send', area: 'chat header' });
    for (const k of ['x', 'y', 'dx', 'dy']) expect(pins[0]![k]).toBeGreaterThanOrEqual(0);
    m.click(m.doc.documentElement);
    expect(m.said.at(-1)!.el).toEqual({ tag: 'html', path: 'html' });

    m.board({ squadKit: 'mockup-pins', comment: false, pins: [] });
    m.click(m.doc.getElementById('go'));
    expect(m.doc.body.dataset.pressed).toBe('yes');
  });

  it('finds sent pins again on a new mockup by id, words or place, and lists the ones that are gone', () => {
    // The new design moved the label into a toolbar and dropped the old banner.
    const m = mockup(`<nav class="toolbar"><b>Menu</b></nav><div class="app"><header class="chat-header"><em>Room 4</em><span id="turn">Your turn</span></header><main><p>Hello</p></main></div>`);
    const el = (more: object) => ({ tag: 'span', path: 'body>div:nth-of-type(1)>header:nth-of-type(1)>span:nth-of-type(1)', ...more });
    m.board({
      squadKit: 'mockup-pins',
      comment: false,
      pins: [
        { n: 1, x: 62, y: 8, dx: 40, dy: 50, sent: true, el: el({ id: 'turn', text: 'Your turn' }) },
        { n: 2, x: 10, y: 10, dx: 0, dy: 0, sent: true, el: { tag: 'b', text: 'Menu' } },
        { n: 3, x: 50, y: 90, dx: 0, dy: 0, sent: true, el: { tag: 'p', path: 'body>div:nth-of-type(1)>main:nth-of-type(1)>p:nth-of-type(1)' } },
        { n: 4, x: 50, y: 2, dx: 0, dy: 0, sent: true, el: { tag: 'div', text: 'Old banner', id: 'banner' } },
        { n: 5, x: 30, y: 30, dx: 0, dy: 0, sent: false, el: { tag: 'div', text: 'Not drawn yet' } },
        // A pin on the empty page around the content.
        { n: 6, x: 50, y: 95, dx: 50, dy: 95, sent: true, el: { tag: 'html', path: 'html' } },
      ],
    });
    const found = m.said.filter((s) => s.squadKit === 'mockup-found');
    expect(found.at(-1)).toEqual({ squadKit: 'mockup-found', missing: [4] });
    // Each pin found, and the new one not sent yet, is drawn; the sent ones say so. The pins live in a closed shadow
    // root, so the page's own styles and scripts leave them alone.
    expect(m.doc.querySelector('squad-kit-pins')).not.toBeNull();
  });
});
