import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';

/**
 * Pins on the design's mockup in the Plan tab (BUG-4.1), real React in a jsdom page: Comment above the mockup, a click
 * in the mockup reported by its own script drops a numbered pin with a note box, Send back counts the pins, an empty
 * note stops it, and the pins sent last time show again, grey and marked "sent", with their notes.
 */

const file = (f: string) => fileURLToPath(new URL(`../../console-ui/${f}`, import.meta.url));
const { JSDOM } = (await import(/* @vite-ignore */ file('node_modules/jsdom/lib/api.js'))) as { JSDOM: new (html: string, opts: object) => { window: any } };
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://127.0.0.1:4809/p/app/board', pretendToBeVisual: true });
const page = dom.window.document;
const globals = () => {
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('document', dom.window.document);
  vi.stubGlobal('navigator', dom.window.navigator);
  vi.stubGlobal('localStorage', dom.window.localStorage);
  vi.stubGlobal('sessionStorage', dom.window.sessionStorage);
  vi.stubGlobal('HTMLElement', dom.window.HTMLElement);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
};
globals();

const React = (await import(/* @vite-ignore */ file('node_modules/react/index.js'))) as { createElement(...a: unknown[]): unknown; act(fn: () => unknown): Promise<void> };
const { createRoot } = (await import(/* @vite-ignore */ file('node_modules/react-dom/client.js'))) as { createRoot(el: unknown): { render(n: unknown): void; unmount(): void } };
const { QueryClient, QueryClientProvider } = await import(/* @vite-ignore */ file('node_modules/@tanstack/react-query/build/modern/index.js'));
const { PrefsProvider } = await import(/* @vite-ignore */ file('src/lib/prefs.tsx'));
const { PlanPanel } = await import(/* @vite-ignore */ file('src/pages/drawer/Plan.tsx'));
const { act } = React;
const h = React.createElement;

let root: { render(n: unknown): void; unmount(): void };
let posted: { url: string; body: any }[];

beforeEach(() => {
  globals();
  posted = [];
  // The board's own calls: Send back is caught here, anything else answers empty.
  vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
    posted.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : undefined });
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  });
  dom.window.localStorage.setItem('squad.console.token', 'a'.repeat(64));
  page.body.innerHTML = '<div id="root"></div>';
  root = createRoot(page.getElementById('root'));
});

afterEach(async () => {
  await act(async () => root.unmount());
  dom.window.localStorage.clear();
});

const MOCKUP = '/home/p/.squad/tickets/SK-160/mockup.html';
const YOUR_TURN = { tag: 'span', text: 'Your turn', area: 'chat header', id: 'turn', path: 'body>div:nth-of-type(1)>header:nth-of-type(1)>span:nth-of-type(1)' };

const ticket = (more: object = {}) => ({
  id: 'SK-160',
  title: 'Chat panel',
  ask: '',
  kind: 'feature',
  source: { type: 'manual' },
  priority: 'normal',
  stage: 'specs',
  status: 'Design ready for you',
  waiting: { kind: 'plan', summary: 'The design is ready' },
  createdAt: '2026-12-01T10:00:00.000Z',
  createdBy: 'Momen',
  activity: [],
  track: 'full',
  story: 'As a player, I want to see whose turn it is.',
  criteria: [{ given: 'a game', when: 'it is my turn', then: 'the header says Your turn' }],
  specApproved: { by: 'Momen', at: '2026-12-01T10:00:00.000Z' },
  decision: { title: 'One header', options: [{ name: 'Header', note: '', chosen: true }], why: 'Simple' },
  steps: [{ title: 'Add the chat header', status: 'todo' }, { title: 'Write the tests', status: 'todo' }],
  work: { steps: 2, tests: 2, screens: 1 },
  mockup: MOCKUP,
  ...more,
});

async function show(t: object) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(['mockup-link', 'SK-160', MOCKUP], { url: '/mockup/SK-160?path=x&k=y' });
  await act(async () => root.render(h(QueryClientProvider, { client }, h(PrefsProvider, null, h(PlanPanel, { t })))));
}

const button = (name: string) => [...page.querySelectorAll('button')].find((b: any) => b.textContent.trim().startsWith(name)) as any;
const press = (b: any) => act(async () => b.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
/** What the mockup's own script says to the board, from that one frame. */
const fromFrame = (data: object) => {
  const frame = page.querySelector('iframe.mockframe') as any;
  return act(async () => dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data, source: frame.contentWindow })));
};
const type = (input: any, value: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });

describe('pins on the mockup in the Plan tab', () => {
  it('Comment above the mockup; two clicks drop pin 1 and pin 2 with their note boxes, and Send back counts them', async () => {
    await show(ticket());
    const comment = button('Comment');
    expect(comment).toBeTruthy();
    expect(comment.closest('.mockbar')).not.toBeNull();
    expect(comment.getAttribute('aria-pressed')).toBe('false');
    // A click before Comment is pressed drops nothing.
    await fromFrame({ squadKit: 'mockup-pin', x: 62, y: 8, dx: 40, dy: 50, el: YOUR_TURN });
    expect(page.querySelectorAll('.pinnote')).toHaveLength(0);

    await press(comment);
    expect(button('Commenting').getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelector('.mockbar span')!.textContent).toBe('Click a place on the mockup to pin a note there');
    await fromFrame({ squadKit: 'mockup-pin', x: 62, y: 8, dx: 40, dy: 50, el: YOUR_TURN });
    await fromFrame({ squadKit: 'mockup-pin', x: 20, y: 55, dx: 10, dy: 90, el: { tag: 'main' } });
    // Bad data from the page is dropped on the board too.
    await fromFrame({ squadKit: 'mockup-pin', x: 400, y: 8, dx: 0, dy: 0, el: YOUR_TURN });
    await fromFrame({ squadKit: 'mockup-pin', x: 4, y: 8, dx: 0, dy: 0, el: { tag: '<img onerror=x>' } });
    const notes = [...page.querySelectorAll('.pinnote')] as any[];
    expect(notes.map((n) => n.querySelector('.pinnum').textContent)).toEqual(['1', '2']);
    expect(notes[0].querySelector('input').getAttribute('aria-label')).toBe('Note for pin 1');
    expect(notes[0].querySelector('input').getAttribute('placeholder')).toBe('Note for pin 1, on “Your turn”');
    expect(button('Send back').textContent).toContain('Send back (2)');
  });

  it('an empty pin note stops Send back; with notes, one step comment and two pins go as 3 comments', async () => {
    await show(ticket());
    await press(button('Comment'));
    await fromFrame({ squadKit: 'mockup-pin', x: 62, y: 8, dx: 40, dy: 50, el: YOUR_TURN });
    await fromFrame({ squadKit: 'mockup-pin', x: 20, y: 55, dx: 10, dy: 90, el: { tag: 'main' } });
    // A comment on build step 1.
    await press(page.querySelectorAll('[aria-label="Comment on this"]')[page.querySelectorAll('[aria-label="Comment on this"]').length - 2]);
    const stepBox = page.querySelector('.pcomment.new input') as any;
    await type(stepBox, 'Use the existing header');
    await press(button('Add'));
    const inputs = [...page.querySelectorAll('.pinnote input')] as any[];
    await type(inputs[0], 'Make it bigger');
    expect(button('Send back').textContent).toContain('Send back (3)');

    await press(button('Send back'));
    expect(page.querySelector('.toasts')!.textContent).toContain('Write a note for pin 2 or remove it.');
    expect(posted.filter((p) => p.url.includes('send-back'))).toHaveLength(0);

    await type(inputs[1], 'Too much space here');
    await press(button('Send back'));
    const sent = posted.find((p) => p.url.includes('/plan/send-back'))!;
    expect(sent.body.comments).toHaveLength(3);
    expect(sent.body.comments.map((c: any) => c.part)).toEqual(['mockup', 'mockup', 'step']);
    expect(sent.body.comments[2]).toEqual({ part: 'step', index: 0, text: 'Use the existing header' });
    expect(sent.body.comments[0]).toMatchObject({ text: 'Make it bigger', pin: { n: 1, x: 62, y: 8, el: YOUR_TURN } });
    expect(page.querySelector('.toasts')!.textContent).toContain('Sent back to the Architect with 3 comments.');
  });

  it('removing pin 1 numbers the rest again', async () => {
    await show(ticket());
    await press(button('Comment'));
    await fromFrame({ squadKit: 'mockup-pin', x: 62, y: 8, dx: 40, dy: 50, el: YOUR_TURN });
    await fromFrame({ squadKit: 'mockup-pin', x: 20, y: 55, dx: 10, dy: 90, el: { tag: 'main' } });
    await press(page.querySelector('[aria-label="Remove pin 1"]'));
    expect([...page.querySelectorAll('.pinnote .pinnum')].map((n: any) => n.textContent)).toEqual(['1']);
    expect(button('Approve design')).toBeFalsy();
    expect(button('Send back').textContent).toContain('Send back (1)');
  });

  it('the new design shows the pins sent last time, marked "sent" with their notes, and the ones not found', async () => {
    await show(
      ticket({
        planReview: {
          before: { steps: ['Add the chat header'] },
          sent: [
            { part: 'mockup', text: 'Make it bigger', pin: { n: 1, x: 62, y: 8, dx: 40, dy: 50, el: YOUR_TURN } },
            { part: 'mockup', text: 'Drop the banner', pin: { n: 2, x: 50, y: 2, dx: 0, dy: 0, el: { tag: 'div', text: 'Old banner' } } },
          ],
        },
      }),
    );
    const sent = [...page.querySelectorAll('.pinnote.sent')] as any[];
    expect(sent.map((n) => n.textContent)).toEqual(['1sentMake it bigger', '2sentDrop the banner']);
    await fromFrame({ squadKit: 'mockup-found', missing: [2, 99] });
    const rows = [...page.querySelectorAll('.pinnote.sent')] as any[];
    expect(rows[0].querySelector('.pinlost')).toBeNull();
    expect(rows[1].querySelector('.pinlost').textContent).toBe('not found on the new mockup');
    // "Your comments" in What changed numbers them too.
    expect(page.querySelector('.sentlist')!.textContent).toContain('Pin 1 on the mockup: “Make it bigger”');
    // The board tells the mockup's script the pins to draw, never the notes.
    expect(button('Approve design')).toBeTruthy();
  });

  it('after pins 1 and 2 were sent, new pins are 3 and 4, never a second pin 1 beside the grey one', async () => {
    await show(
      ticket({
        planReview: {
          before: { steps: ['Add the chat header'] },
          sent: [
            { part: 'mockup', text: 'Make it bigger', pin: { n: 1, x: 62, y: 8, dx: 40, dy: 50, el: YOUR_TURN } },
            { part: 'mockup', text: 'Drop the banner', pin: { n: 2, x: 50, y: 2, dx: 0, dy: 0, el: { tag: 'div', text: 'Old banner' } } },
          ],
        },
      }),
    );
    await press(button('Comment'));
    await fromFrame({ squadKit: 'mockup-pin', x: 62, y: 8, dx: 40, dy: 50, el: YOUR_TURN });
    await fromFrame({ squadKit: 'mockup-pin', x: 20, y: 55, dx: 10, dy: 90, el: { tag: 'main' } });
    const fresh = () => [...page.querySelectorAll('.pinnote:not(.sent) .pinnum')].map((n: any) => n.textContent);
    expect(fresh()).toEqual(['3', '4']);
    expect(page.querySelector('.pinnote:not(.sent) input')!.getAttribute('aria-label')).toBe('Note for pin 3');
    // Removing pin 3 numbers the rest on from the sent ones too.
    await press(page.querySelector('[aria-label="Remove pin 3"]'));
    expect(fresh()).toEqual(['3']);
  });

  it('no Comment button when the design is not waiting for review', async () => {
    await show(ticket({ waiting: { kind: 'proof', summary: '' } }));
    expect(button('Comment')).toBeFalsy();
  });
});
