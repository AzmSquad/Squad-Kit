import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * US-64 Resize or hide the chat panel in the sketch page (AB-189.1), on the board: the chat starts at 340 px, the line
 * between it and the screen drags or moves with the arrow keys between 280 and 560 px; Hide chat gives the screen the
 * whole width and a small Show chat button, first in the row of screen tabs, brings it back at its width, with a dot
 * when the AI Designer's work ended while it was hidden; the width and the hidden chat stay in this browser for every
 * sketch; a phone and Prototype keep their own layout. Real React in a jsdom page, the board server answered by the test.
 */

const { JSDOM } = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/jsdom/lib/api.js', import.meta.url)))) as { JSDOM: new (html: string, opts: object) => { window: any } };
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://127.0.0.1:4809/p/mawid/studio', pretendToBeVisual: true });
const page = dom.window.document;
dom.window.scrollTo = () => undefined;
/** True while the test is a phone: the board's phone width matches. */
let phone = false;
dom.window.matchMedia = (q: string) => ({ matches: phone && /max-width: 760px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
vi.stubGlobal('self', dom.window);
vi.stubGlobal('window', dom.window);
vi.stubGlobal('HTMLElement', dom.window.HTMLElement);
vi.stubGlobal('document', dom.window.document);
vi.stubGlobal('navigator', dom.window.navigator);
vi.stubGlobal('localStorage', dom.window.localStorage);
vi.stubGlobal('sessionStorage', dom.window.sessionStorage);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const React = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/react/index.js', import.meta.url)))) as { createElement(...a: unknown[]): unknown; act(fn: () => unknown): Promise<void> };
const { createRoot } = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/react-dom/client.js', import.meta.url)))) as unknown as { createRoot(el: unknown): { render(n: unknown): void; unmount(): void } };
const { QueryClient, QueryClientProvider } = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/@tanstack/react-query/build/modern/index.js', import.meta.url)))) as { QueryClient: new (o: object) => unknown; QueryClientProvider: unknown };
const Router = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/@tanstack/react-router/dist/esm/index.js', import.meta.url)))) as any;
const { act } = React;
const board = (file: string) => import(/* @vite-ignore */ fileURLToPath(new URL(`../../console-ui/${file}`, import.meta.url)));
const { SketchWorkspacePage } = await board('src/pages/studio/SketchWorkspace.tsx');
const Size = await board('src/lib/studio-chat-size.ts');
const h = React.createElement;

const BASE = '/p/mawid/api/v1/studio';
const html = (words: string) => `<!doctype html><html><body><button>${words}</button></body></html>`;
const CSS = readFileSync(new URL('../../console-ui/src/styles/app.css', import.meta.url), 'utf8');

let root: { render(n: unknown): void; unmount(): void } | null = null;
let changes: { method: string; url: string; body: any }[];
let conversation: { messages: any[]; working: any };

const sketchOf = (id: string, name: string) => ({
  id,
  name,
  designSystem: null,
  frames: ['desktop'],
  stamp: `stamp-${id}`,
  screens: [
    { id: 'form', name: 'Form', order: 1, status: 'draft', chosen: 1, variants: [{ version: 1, frames: ['desktop'], html: { desktop: html(`${name} form`) } }] },
    { id: 'done', name: 'Done', order: 2, status: 'draft', chosen: 1, variants: [{ version: 1, frames: ['desktop'], html: { desktop: html('Done') } }] },
  ],
});
const drafts = () => [
  { key: 'form:A', screen: 'form', name: 'Form', letter: 'A', state: 'drawing' },
  { key: 'form:B', screen: 'form', name: 'Form', letter: 'B', state: 'waiting' },
];
const working = () => ({ doing: 'Drawing variant 1 of 2: Form', since: new Date().toISOString(), language: 'English', steps: [{ id: 'draw:form:A', words: 'Drawing variant A: Form', state: 'now' }], drafts: drafts() });

async function open(at: string, ready = () => !!page.querySelector('.dc-head') && !!page.querySelector('.dc-msg, .dc-empty, .dc-working')) {
  await close();
  root = createRoot(page.getElementById('root'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const top = Router.createRootRoute();
  const ws = Router.createRoute({ getParentRoute: () => top, path: '/studio/sketches/$id', component: SketchWorkspacePage });
  const studio = Router.createRoute({ getParentRoute: () => top, path: '/studio', component: () => null });
  const router = Router.createRouter({ routeTree: top.addChildren([studio, ws]), history: Router.createMemoryHistory({ initialEntries: [at] }) });
  await act(async () => root!.render(h(QueryClientProvider, { client }, h(Router.RouterProvider, { router }))));
  await until(ready);
}
async function close() {
  if (root) await act(async () => root!.unmount());
  root = null;
}
const until = async (ok: () => boolean, tries = 200) => {
  for (let i = 0; i < tries && !ok(); i++) await act(() => new Promise((r) => setTimeout(r, 5)));
};
const text = (sel: string) => page.querySelector(sel)?.textContent?.trim();
const all = (sel: string) => [...page.querySelectorAll(sel)] as any[];
const button = (name: string) => [...page.querySelectorAll('button')].find((b: any) => b.textContent.trim() === name || b.getAttribute('aria-label') === name) as any;
const press = async (el: any) => {
  await act(async () => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
  await until(() => false, 4);
};
const line = () => page.querySelector('[role="separator"]') as any;
const ws = () => page.querySelector('.ws') as any;
const width = () => ws().style.getPropertyValue('--chat-w');
const saved = () => JSON.parse(dom.window.localStorage.getItem(Size.CHAT_LAYOUT_KEY) ?? 'null');
const pointer = async (type: string, x: number) => {
  await act(async () => line().dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x })));
};
const key = async (k: string) => {
  await act(async () => line().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));
};
/** The Show chat button: first in the row of screen tabs. */
const show = () => page.querySelector('.ws-bar > .ws-show') as any;

beforeEach(() => {
  dom.window.sessionStorage.clear();
  dom.window.localStorage.clear();
  dom.window.localStorage.setItem('squad.console.token', 'a-token');
  phone = false;
  changes = [];
  conversation = { messages: [{ role: 'person', text: 'Draw 2 variants of the Form screen', pictures: [] }], working: null };
  const fetchSpy = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (method !== 'GET') changes.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : null });
    const one = /^\/p\/mawid\/api\/v1\/studio\/sketches\/(booking|login)(\/.*)?$/.exec(url);
    if (one) {
      const [, id, rest = ''] = one;
      const s = sketchOf(id!, id === 'booking' ? 'Booking' : 'Login');
      if (method === 'GET' && rest === '') return json(s);
      if (method === 'GET' && rest === '/chats') return json({ conversations: [{ id: 'main', startedAt: null, messages: 1, first: 'x', lastAt: null }], current: 'main' });
      if (method === 'GET' && rest === '/chats/main') return json({ id: 'main', owner: { kind: 'sketch', id, name: s.name }, startedAt: null, ...conversation });
      if (method === 'GET' && rest === '/prototype')
        return json({ sketch: { id, name: s.name, frames: s.frames, stamp: s.stamp }, screens: [], links: [], tabs: [{ id: 'in-use', label: 'In use', screens: [], start: null, links: [] }], start: null, markedStart: null, left: [{ id: 'form', name: 'Form' }], working: null, problem: null });
    }
    throw new Error(`The page must not call ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchSpy);
  dom.window.fetch = fetchSpy;
});
afterEach(close);

describe('done when 1: a little narrower to start; the line drags between a smallest and a largest width', () => {
  it('starts at 340 px, narrower than the 380 px before, within 280 and 560 px and never more than half the page', async () => {
    await open('/studio/sketches/booking');
    expect(width()).toBe('340px');
    expect(line().getAttribute('aria-orientation')).toBe('vertical');
    expect(line().getAttribute('aria-label')).toBe('Chat width');
    expect([line().getAttribute('aria-valuenow'), line().getAttribute('aria-valuemin'), line().getAttribute('aria-valuemax')]).toEqual(['340', '280', '560']);
    // The line sits between the chat and the screen; the chat stays first.
    expect(ws().firstElementChild.getAttribute('aria-label')).toBe('Chat with the AI Designer');
    expect(line().previousElementSibling.getAttribute('aria-label')).toBe('Chat with the AI Designer');
    expect(line().nextElementSibling.getAttribute('aria-label')).toBe('Screens');
    // The column follows the width, kept within the limits and half the page by the page itself too.
    expect(CSS).toContain('grid-template-columns: clamp(280px, min(var(--chat-w, 340px), 50%), 560px) minmax(0, 1fr);');
    expect(CSS).not.toContain('minmax(300px, 380px)');
    expect([Size.CHAT_WIDTH, Size.CHAT_MIN, Size.CHAT_MAX]).toEqual([340, 280, 560]);
    expect(Size.chatMaxWidth(1000)).toBe(500);
    expect(Size.chatMaxWidth(1400)).toBe(560);
    expect(Size.chatMaxWidth(400)).toBe(280);
    expect(Size.clampChatWidth(900, 1000)).toBe(500);
    expect(changes).toEqual([]);
  });

  it('drags wider and narrower, live, stops at 280 and 560 px, and is saved only when the drag ends', async () => {
    await open('/studio/sketches/booking');
    await pointer('pointerdown', 600);
    await pointer('pointermove', 700);
    expect(width()).toBe('440px');
    expect(saved()).toBeNull();
    await pointer('pointermove', 2000);
    expect(width()).toBe('560px');
    await pointer('pointermove', 0);
    expect(width()).toBe('280px');
    await pointer('pointermove', 650);
    expect(width()).toBe('390px');
    expect(saved()).toBeNull();
    await pointer('pointerup', 650);
    expect(saved()).toEqual({ width: 390, hidden: false });
    // A move after the drag ended changes nothing.
    await pointer('pointermove', 900);
    expect(width()).toBe('390px');
    expect(changes).toEqual([]);
  });

  it('the arrow keys move the line, Home and End go to the limits, and a double click returns to the default', async () => {
    await open('/studio/sketches/booking');
    expect(line().getAttribute('tabindex')).toBe('0');
    await key('ArrowRight');
    expect(width()).toBe('360px');
    expect(saved()).toEqual({ width: 360, hidden: false });
    await key('ArrowLeft');
    await key('ArrowLeft');
    expect(width()).toBe('320px');
    await key('End');
    expect(width()).toBe('560px');
    await key('ArrowRight');
    expect(width()).toBe('560px');
    await key('Home');
    expect(width()).toBe('280px');
    await key('ArrowLeft');
    expect(width()).toBe('280px');
    expect(line().getAttribute('aria-valuenow')).toBe('280');
    await act(async () => line().dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true, cancelable: true })));
    expect(width()).toBe('340px');
    expect(saved()).toEqual({ width: 340, hidden: false });
  });
});

describe('done when 2: Hide chat gives the screen the whole width; Show chat brings it back at its width', () => {
  it('has no turn label in the header; hides and shows the chat at the width it had', async () => {
    await open('/studio/sketches/booking');
    expect(page.querySelector('.dc-turn')).toBeNull();
    expect(text('.dc-head')).not.toMatch(/Your turn|Working/);
    await key('ArrowRight');
    await key('ArrowRight');
    expect(width()).toBe('380px');
    expect(show()).toBeNull();

    await press(button('Hide chat'));
    expect(ws().classList.contains('chat-off')).toBe(true);
    expect(line()).toBeNull();
    // Only a small Show chat button is left, first in the row of screen tabs.
    expect(page.querySelector('.ws-bar').firstElementChild).toBe(show());
    expect(show().getAttribute('aria-label')).toBe('Show chat');
    expect(show().querySelector('.ws-show-dot')).toBeNull();
    // Hide chat goes out of sight with the chat itself.
    expect(button('Hide chat').closest('.ws.chat-off > aside.dc')).toBeTruthy();
    // The screen takes the whole width; the chat keeps running out of sight.
    expect(CSS).toContain('.ws.chat-off, .ws.proto { grid-template-columns: minmax(0, 1fr); }');
    expect(CSS).toContain('.ws.chat-off > .dc, .ws.proto > .dc { display: none; }');
    expect(page.querySelector('aside.dc')).toBeTruthy();
    expect(saved()).toEqual({ width: 380, hidden: true });

    await press(show());
    expect(ws().classList.contains('chat-off')).toBe(false);
    expect(show()).toBeNull();
    expect(width()).toBe('380px');
    expect(line().getAttribute('aria-valuenow')).toBe('380');
    expect(saved()).toEqual({ width: 380, hidden: false });
    expect(changes).toEqual([]);
  });
});

describe('done when 3: while hidden, the screen shows the work; a dot when it ends, until the chat opens', () => {
  it('keeps the Drawing marks while hidden, has no sign on the button while it works, and a dot once it is done', async () => {
    conversation.working = working();
    await open('/studio/sketches/booking', () => all('.df-card').length === 2);
    await press(button('Hide chat'));
    expect(all('.df-card .df-mark').map((m) => m.textContent)).toEqual(['Drawing', 'Waiting']);
    expect(show().querySelector('.ws-show-dot')).toBeNull();
    expect(show().textContent).toBe('');

    conversation.working = null;
    conversation.messages.push({ role: 'designer', kind: 'changed', text: 'Done. 2 variants of Form are drawn.', pictures: [], saved: [{ screen: 'form', name: 'Form', version: 2 }] });
    await until(() => !!show()?.querySelector('.ws-show-dot'), 600);
    expect(show().querySelector('.ws-show-dot')).toBeTruthy();
    expect(show().getAttribute('aria-label')).toBe('Show chat, the AI Designer has news');
    // The dot stays until the chat opens.
    await press(button('Done'));
    expect(text('.dc-at')).toBe('Booking / Done, desktop');
    expect(show().querySelector('.ws-show-dot')).toBeTruthy();

    await press(show());
    expect(show()).toBeNull();
    expect(text('.dc-msg.designer .dc-text')).toBe('Done. 2 variants of Form are drawn.');
    await press(button('Hide chat'));
    expect(show().querySelector('.ws-show-dot')).toBeNull();
  });

  it('a question or drawings Not saved put the dot too', async () => {
    conversation.working = working();
    await open('/studio/sketches/booking', () => all('.df-card').length === 2);
    await press(button('Hide chat'));
    conversation.working = null;
    conversation.messages.push({
      role: 'designer',
      kind: 'not-saved',
      text: 'Not saved: Form was changed elsewhere while I drew.',
      pictures: [],
      unsaved: { id: 'u-1', screens: ['Form'], drafts: [{ key: 'form:A', screen: 'form', name: 'Form', letter: 'A', state: 'done', pages: { desktop: html('A') } }] },
    });
    await until(() => !!show()?.querySelector('.ws-show-dot'), 600);
    expect(show().querySelector('.ws-show-dot')).toBeTruthy();
    expect(all('.df-card .df-mark').map((m) => m.textContent)).toEqual(['Not saved']);
  });

  it('no dot when the work ends with the chat showing', async () => {
    conversation.working = working();
    await open('/studio/sketches/booking', () => all('.df-card').length === 2);
    conversation.working = null;
    conversation.messages.push({ role: 'designer', kind: 'answer', text: 'Which screen should I start with?', pictures: [] });
    await until(() => text('.dc-msg.designer .dc-text') === 'Which screen should I start with?', 600);
    expect(text('.dc-head .sr-only')).toBe('The AI Designer is done');
    await press(button('Hide chat'));
    expect(show().querySelector('.ws-show-dot')).toBeNull();
  });
});

describe('done when 4: the width and the hidden chat stay in this browser, in every sketch', () => {
  it('comes back after a reload and in another sketch; writes nothing to the project', async () => {
    await open('/studio/sketches/booking');
    await key('End');
    await key('ArrowLeft');
    expect(width()).toBe('540px');
    await open('/studio/sketches/booking');
    expect(width()).toBe('540px');
    await open('/studio/sketches/login');
    expect(text('.dc-at')).toBe('Login / Form, desktop');
    expect(width()).toBe('540px');
    await press(button('Hide chat'));
    await open('/studio/sketches/booking');
    expect(ws().classList.contains('chat-off')).toBe(true);
    expect(show()).toBeTruthy();
    await press(show());
    expect(width()).toBe('540px');
    // Apart from the tab memory, which keeps the picked screen and frame.
    expect(Object.keys(dom.window.sessionStorage).some((k) => /chat-?size|studioChat/i.test(k))).toBe(false);
    expect(changes).toEqual([]);
  });

  it('a missing, refused or out-of-range value falls back to the default', async () => {
    dom.window.localStorage.setItem(Size.CHAT_LAYOUT_KEY, JSON.stringify({ width: 9000, hidden: 'yes' }));
    expect(Size.readChatLayout()).toEqual({ width: 340, hidden: false });
    dom.window.localStorage.setItem(Size.CHAT_LAYOUT_KEY, '{not json');
    expect(Size.readChatLayout()).toEqual({ width: 340, hidden: false });
    dom.window.localStorage.setItem(Size.CHAT_LAYOUT_KEY, JSON.stringify({ width: 120 }));
    await open('/studio/sketches/booking');
    expect(width()).toBe('340px');
    const get = dom.window.localStorage.getItem;
    dom.window.Storage.prototype.getItem = () => {
      throw new Error('refused');
    };
    try {
      expect(Size.readChatLayout()).toEqual({ width: 340, hidden: false });
    } finally {
      dom.window.Storage.prototype.getItem = get;
    }
  });
});

describe('done when 5: a phone keeps the chat and the screen one under the other; Prototype keeps the chat hidden', () => {
  it('on a phone: no line, no Hide chat and no Show chat, even when the chat was hidden on a computer', async () => {
    dom.window.localStorage.setItem(Size.CHAT_LAYOUT_KEY, JSON.stringify({ width: 500, hidden: true }));
    phone = true;
    await open('/studio/sketches/booking');
    expect(line()).toBeNull();
    expect(button('Hide chat')).toBeUndefined();
    expect(show()).toBeNull();
    expect(ws().classList.contains('chat-off')).toBe(false);
    expect(page.querySelector('aside.dc')).toBeTruthy();
    expect(page.querySelector('.ws-frame')).toBeTruthy();
    // One under the other, at the board's phone width.
    const phoneRules = CSS.slice(CSS.indexOf('/* A phone: the chat and the screen one under the other'));
    expect(phoneRules).toMatch(/^[^]*?@media \(max-width: 760px\) \{\s*\.ws \{ display: flex; flex-direction: column; overflow-y: auto; \}/);
    expect(phoneRules).toContain('.ws .ws-sep, .ws .ws-show, .ws .dc-hide { display: none; }');
    // The choice made on a computer is left as it was.
    expect(saved()).toEqual({ width: 500, hidden: true });
  });

  it('on Prototype: the chat stays hidden, with no Show chat button and no line', async () => {
    await open('/studio/sketches/booking');
    await press(button('Prototype'));
    await until(() => ws().classList.contains('proto'));
    expect(show()).toBeNull();
    expect(page.querySelector('.ws-show')).toBeNull();
    expect(line()).toBeNull();
    await press(button('Screens'));
    await press(button('Hide chat'));
    await press(button('Prototype'));
    expect(page.querySelector('.ws-show')).toBeNull();
    await press(button('Screens'));
    expect(show()).toBeTruthy();
  });
});
