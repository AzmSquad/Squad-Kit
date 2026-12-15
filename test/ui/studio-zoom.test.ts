import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * US-65 See a screen full screen, and zoom in on it (AB-190.1), on the board: the screen alone is drawn at its frame's
 * real size and scaled to Fit; zoom is in Full screen only (decided with the product owner): its bar is −, the
 * level, +, Fit and 100%, and ⌘+, ⌘− and ⌘0 zoom it and not the board, while the sketch page has no bar and leaves the
 * keys to the browser; another screen or frame goes back to Fit; Full screen shows the screen alone, switches frame
 * and option without saving anything, and Esc or × goes back to the sketch page on the same screen. Real React in a jsdom page, the board server answered by the test.
 */

const { JSDOM } = (await import(/* @vite-ignore */ new URL('../../console-ui/node_modules/jsdom/lib/api.js', import.meta.url).pathname)) as { JSDOM: new (html: string, opts: object) => { window: any } };
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://127.0.0.1:4809/p/mawid/studio', pretendToBeVisual: true });
const page = dom.window.document;
dom.window.scrollTo = () => undefined;
dom.window.matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
vi.stubGlobal('self', dom.window);
vi.stubGlobal('window', dom.window);
vi.stubGlobal('HTMLElement', dom.window.HTMLElement);
vi.stubGlobal('document', dom.window.document);
vi.stubGlobal('navigator', dom.window.navigator);
vi.stubGlobal('localStorage', dom.window.localStorage);
vi.stubGlobal('sessionStorage', dom.window.sessionStorage);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

// The zoom area measures 688 × 548 px: 640 × 500 inside its 24 px padding, so Desktop (1280 × 800) fits at 50%.
Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.classList?.contains('zv') ? 688 : 0; } });
Object.defineProperty(dom.window.HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.classList?.contains('zv') ? 548 : 0; } });
// The browser's own full screen, as a browser does it: the element fills the monitor, and leaving it says so.
let fullscreen: any = null;
Object.defineProperty(dom.window.document, 'fullscreenElement', { configurable: true, get: () => fullscreen });
const requestFullscreen = vi.fn(async function (this: any) {
  fullscreen = this;
  page.dispatchEvent(new dom.window.Event('fullscreenchange'));
});
const exitFullscreen = vi.fn(async () => {
  fullscreen = null;
  page.dispatchEvent(new dom.window.Event('fullscreenchange'));
});
dom.window.HTMLElement.prototype.requestFullscreen = requestFullscreen;
dom.window.document.exitFullscreen = exitFullscreen;

const React = (await import(/* @vite-ignore */ new URL('../../console-ui/node_modules/react/index.js', import.meta.url).pathname)) as { createElement(...a: unknown[]): unknown; act(fn: () => unknown): Promise<void> };
const { createRoot } = (await import(/* @vite-ignore */ new URL('../../console-ui/node_modules/react-dom/client.js', import.meta.url).pathname)) as unknown as { createRoot(el: unknown): { render(n: unknown): void; unmount(): void } };
const { QueryClient, QueryClientProvider } = (await import(/* @vite-ignore */ new URL('../../console-ui/node_modules/@tanstack/react-query/build/modern/index.js', import.meta.url).pathname)) as { QueryClient: new (o: object) => unknown; QueryClientProvider: unknown };
const Router = (await import(/* @vite-ignore */ new URL('../../console-ui/node_modules/@tanstack/react-router/dist/esm/index.js', import.meta.url).pathname)) as any;
const { act } = React;
const board = (file: string) => import(/* @vite-ignore */ new URL(`../../console-ui/${file}`, import.meta.url).pathname);
const { SketchWorkspacePage } = await board('src/pages/studio/SketchWorkspace.tsx');
const Z = await board('src/lib/studio-zoom.ts');
const h = React.createElement;

const html = (words: string) => `<!doctype html><html><body><button>${words}</button></body></html>`;
const CSS = readFileSync(new URL('../../console-ui/src/styles/studio-zoom.css', import.meta.url), 'utf8');
const MAIN = readFileSync(new URL('../../console-ui/src/main.tsx', import.meta.url), 'utf8');

let root: { render(n: unknown): void; unmount(): void } | null = null;
let changes: { method: string; url: string; body: any }[];

const pages = (w: string) => ({ desktop: html(`${w} desktop`), mobile: html(`${w} mobile`) });
/** Booking: Form has options A (in use) and B from one ask. Login: Form is one drawing, no options. */
const sketchOf = (id: string) => ({
  id,
  name: id === 'booking' ? 'Booking' : 'Login',
  designSystem: null,
  frames: ['desktop', 'mobile'],
  stamp: `stamp-${id}`,
  screens: [
    id === 'booking'
      ? {
          id: 'form',
          name: 'Form',
          order: 1,
          status: 'draft',
          chosen: 1,
          variants: [
            { version: 1, frames: ['desktop', 'mobile'], html: pages('A form'), ask: 'ask-1', letter: 'A', name: 'Calm', idea: 'One column' },
            { version: 2, frames: ['desktop', 'mobile'], html: pages('B form'), ask: 'ask-1', letter: 'B', name: 'Steps', idea: 'Step by step' },
          ],
        }
      : { id: 'form', name: 'Form', order: 1, status: 'draft', chosen: 1, variants: [{ version: 1, frames: ['desktop', 'mobile'], html: pages('Form') }] },
    { id: 'done', name: 'Done', order: 2, status: 'draft', chosen: 1, variants: [{ version: 1, frames: ['desktop', 'mobile'], html: pages('Done') }] },
  ],
});

async function open(at: string, ready = () => !!page.querySelector('.dc-head') && !!page.querySelector('.ws-full')) {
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
const $ = (sel: string) => page.querySelector(sel) as any;
const all = (sel: string) => [...page.querySelectorAll(sel)] as any[];
const button = (name: string, within: any = page) => [...within.querySelectorAll('button')].find((b: any) => b.textContent.trim() === name || b.getAttribute('aria-label') === name) as any;
const press = async (el: any) => {
  await act(async () => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
  await until(() => false, 4);
};
/** A key press as the browser sends it, on `at` (the page's body unless named): whether the page kept it from the browser. */
const key = async (k: string, at: any = page.body, mods: object = { metaKey: true }) => {
  const e = new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
  await act(async () => at.dispatchEvent(e));
  return e.defaultPrevented as boolean;
};
const level = () => $('.zv-bar .zv-level')?.textContent;
const zoomOf = (within: any = page) => within.querySelector('.zv')?.getAttribute('data-zoom');
const shown = (within: any = page) => within.querySelector('.zv iframe')?.getAttribute('srcdoc');
const fs = () => $('.zfs');
const tab = (list: string, name: string, within: any = page) => button(name, within.querySelector(`[role="tablist"][aria-label="${list}"]`));

beforeEach(() => {
  dom.window.sessionStorage.clear();
  dom.window.localStorage.clear();
  dom.window.localStorage.setItem('squad.console.token', 'a-token');
  fullscreen = null;
  requestFullscreen.mockClear();
  exitFullscreen.mockClear();
  changes = [];
  const fetchSpy = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (method !== 'GET') changes.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : null });
    const one = /^\/p\/mawid\/api\/v1\/studio\/sketches\/(booking|login)(\/.*)?$/.exec(url);
    if (one) {
      const [, id, rest = ''] = one;
      const s = sketchOf(id!);
      if (method === 'GET' && rest === '') return json(s);
      if (method === 'GET' && rest === '/chats') return json({ conversations: [{ id: 'main', startedAt: null, messages: 1, first: 'x', lastAt: null }], current: 'main' });
      if (method === 'GET' && rest === '/chats/main') return json({ id: 'main', owner: { kind: 'sketch', id, name: s.name }, startedAt: null, messages: [{ role: 'person', text: 'Draw the Form', pictures: [] }], working: null });
    }
    throw new Error(`The page must not call ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchSpy);
  dom.window.fetch = fetchSpy;
});
afterEach(close);

describe('the zoom helper: steps from 25% to 400%, Fit never above 100%, the keys outside a text box', () => {
  it('goes by fixed steps from any level, and fits the whole frame', () => {
    expect(Z.ZOOM_STEPS[0]).toBe(0.25);
    expect(Z.ZOOM_STEPS.at(-1)).toBe(4);
    expect(Z.ZOOM_STEPS).toContain(1);
    expect(Z.zoomIn(0.5)).toBe(0.67);
    expect(Z.zoomIn(0.62)).toBe(0.67);
    expect(Z.zoomIn(1)).toBe(1.1);
    expect(Z.zoomIn(4)).toBe(4);
    expect(Z.zoomOut(0.62)).toBe(0.5);
    expect(Z.zoomOut(1.5)).toBe(1.25);
    expect(Z.zoomOut(0.25)).toBe(0.25);
    expect(Z.zoomText(1.5)).toBe('150%');
    expect(Z.fitLevel('desktop', { width: 640, height: 500 })).toBe(0.5);
    expect(Z.fitLevel('mobile', { width: 640, height: 500 })).toBe(0.592);
    // A screen smaller than the space shows at its real size, never bigger.
    expect(Z.fitLevel('mobile', { width: 2000, height: 2000 })).toBe(1);
    expect(Z.fitLevel('desktop', { width: 0, height: 0 })).toBe(1);
  });

  it('reads ⌘ or Ctrl with +, − and 0, and leaves text boxes and other keys alone', () => {
    const input = page.createElement('textarea');
    const checkbox = Object.assign(page.createElement('input'), { type: 'checkbox' });
    const k = (key: string, mods: object = { metaKey: true }, target: any = page.body) => Z.zoomKey({ key, metaKey: false, ctrlKey: false, target, ...mods });
    expect([k('='), k('+'), k('-'), k('0')]).toEqual(['in', 'in', 'out', 'fit']);
    expect([k('=', { ctrlKey: true }), k('_', { ctrlKey: true })]).toEqual(['in', 'out']);
    expect(k('=', {})).toBeNull();
    expect(k('=', { metaKey: true, altKey: true })).toBeNull();
    expect(k('s')).toBeNull();
    expect(k('=', { metaKey: true }, input)).toBeNull();
    expect(k('=', { metaKey: true }, checkbox)).toBe('in');
  });
});

describe('done when 3: −, the level, +, Fit and 100% in Full screen only; scrolls when zoomed', () => {
  it('the sketch page shows the screen alone at Fit, with no zoom bar', async () => {
    await open('/studio/sketches/login');
    expect($('.zv-bar')).toBeNull();
    // Full screen comes right after the frame switch.
    expect($('.ws-bar .ws-frames').nextElementSibling).toBe($('.ws-full'));
    // Fit: the whole Desktop screen (1280 × 800) inside 640 × 500.
    expect(zoomOf()).toBe('fit');
    const frame = $('.zv iframe');
    expect([frame.style.width, frame.style.height, frame.style.transform]).toEqual(['1280px', '800px', 'scale(0.5)']);
    expect([$('.zv-page').style.width, $('.zv-page').style.height]).toEqual(['640px', '400px']);
    // The same sealed frame as before: no scripts, the drawing as saved.
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.classList.contains('ws-frame')).toBe(true);
    expect(shown()).toBe(html('Form desktop'));
  });

  it('in Full screen: starts at Fit, zooms by steps, 100% is the real size, Fit goes back', async () => {
    await open('/studio/sketches/login');
    await press(button('Full screen'));
    const bar = fs().querySelector('.zv-bar');
    expect(bar).toBeTruthy();
    expect([...bar.children].map((b: any) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Zoom out', 'Zoom 50%, Fit', 'Zoom in', 'Fit', '100%']);
    expect(zoomOf(fs())).toBe('fit');
    expect(level()).toBe('50%');
    expect(button('Fit', fs()).getAttribute('aria-pressed')).toBe('true');
    const page$ = () => fs().querySelector('.zv-page');
    expect([page$().style.width, page$().style.height]).toEqual(['640px', '400px']);

    await press(button('Zoom in', fs()));
    expect(level()).toBe('67%');
    await press(button('Zoom in', fs()));
    await press(button('Zoom in', fs()));
    expect(level()).toBe('90%');
    await press(button('Zoom out', fs()));
    expect(level()).toBe('75%');
    expect(button('Fit', fs()).getAttribute('aria-pressed')).toBe('false');

    await press(button('100%', fs()));
    expect(level()).toBe('100%');
    expect(button('100%', fs()).getAttribute('aria-pressed')).toBe('true');
    expect([fs().querySelector('.zv iframe').style.transform, page$().style.width, page$().style.height]).toEqual(['scale(1)', '1280px', '800px']);
    await press(button('Zoom in', fs()));
    await press(button('Zoom in', fs()));
    await press(button('Zoom in', fs()));
    expect(level()).toBe('150%');
    // Bigger than its space: the area scrolls both ways to every part, and nothing is cut off at the start.
    expect([page$().style.width, page$().style.height]).toEqual(['1920px', '1200px']);
    expect(CSS).toMatch(/\.zv \{[^}]*overflow: auto;/);
    expect(CSS).toMatch(/\.zv-page \{[^}]*flex: none; margin: auto;/);
    expect(MAIN).toContain("import './styles/studio-zoom.css';");

    await press(button('Fit', fs()));
    expect(zoomOf(fs())).toBe('fit');
    expect(level()).toBe('50%');
    // Never smaller than 25%, never bigger than 400%.
    for (let i = 0; i < 12; i++) await press(button('Zoom out', fs()));
    expect(level()).toBe('25%');
    expect(button('Zoom out', fs()).disabled).toBe(true);
    for (let i = 0; i < 20; i++) await press(button('Zoom in', fs()));
    expect(level()).toBe('400%');
    expect(button('Zoom in', fs()).disabled).toBe(true);
    // The page under it never zoomed, and zooming writes nothing.
    expect(zoomOf()).toBe('fit');
    expect(changes).toEqual([]);
    expect(Object.keys(dom.window.localStorage).filter((k) => /zoom|full/i.test(k))).toEqual([]);
    expect(Object.keys(dom.window.sessionStorage).filter((k) => /zoom|full/i.test(k))).toEqual([]);
  });

  it('options shown as cards side by side have no zoom either; Full screen has it', async () => {
    await open('/studio/sketches/booking', () => all('.vc-card').length === 2);
    expect($('.zv-bar')).toBeNull();
    expect($('.zv')).toBeNull();
    expect(await key('=')).toBe(false);
    await press(button('Full screen'));
    expect(fs().querySelector('.zv-bar')).toBeTruthy();
    expect(level()).toBe('50%');
  });
});

describe('done when 4: in Full screen ⌘+, ⌘− and ⌘0 zoom the screen, not the board; the sketch page leaves them be', () => {
  it('the sketch page never takes the keys, on the page or in the chat box', async () => {
    await open('/studio/sketches/login');
    expect(await key('=')).toBe(false);
    expect(await key('-', page.body, { ctrlKey: true })).toBe(false);
    expect(await key('0')).toBe(false);
    expect(zoomOf()).toBe('fit');
    const box = $('.dc-box textarea');
    expect(box).toBeTruthy();
    box.focus();
    expect(await key('=', box)).toBe(false);
    expect(zoomOf()).toBe('fit');
  });

  it('in Full screen the keys zoom it and stop the browser zooming; closing it gives them back', async () => {
    await open('/studio/sketches/login');
    await press(button('Full screen'));
    expect(await key('=')).toBe(true);
    expect(level()).toBe('67%');
    expect(await key('+', page.body, { metaKey: true, shiftKey: true })).toBe(true);
    expect(level()).toBe('75%');
    expect(await key('-', page.body, { ctrlKey: true })).toBe(true);
    expect(level()).toBe('67%');
    expect(await key('0')).toBe(true);
    expect(zoomOf(fs())).toBe('fit');
    expect(level()).toBe('50%');
    // A plain key or another shortcut is never taken.
    expect(await key('=', page.body, {})).toBe(false);
    expect(await key('s')).toBe(false);

    await press(button('Close full screen', fs()));
    expect(fs()).toBeNull();
    expect(await key('=')).toBe(false);
    expect(changes).toEqual([]);
  });

  it('a click inside the drawing gives the keys back to Full screen', async () => {
    await open('/studio/sketches/login');
    await press(button('Full screen'));
    const frame = fs().querySelector('.zv iframe');
    frame.focus();
    expect(page.activeElement).toBe(frame);
    await act(async () => dom.window.dispatchEvent(new dom.window.Event('blur')));
    await until(() => page.activeElement !== frame, 20);
    expect(page.activeElement).toBe(fs().querySelector('.zv'));
    expect(await key('=', page.activeElement)).toBe(true);
    expect(level()).toBe('67%');
  });
});

describe('done when 1: Full screen shows the screen alone; switch frame and option; nothing is picked', () => {
  it('fills the monitor with Form alone, opens on the option in use, shows B in Mobile, and saves nothing', async () => {
    await open('/studio/sketches/booking', () => all('.vc-card').length === 2);
    expect(fs()).toBeNull();
    await press(button('Full screen'));
    // Over everything, at the page's top level, with the browser's own full screen so its bars go too.
    expect(fs()).toBeTruthy();
    expect(fs().parentElement).toBe(page.body);
    expect(fs().getAttribute('role')).toBe('dialog');
    expect(fs().getAttribute('aria-label')).toBe('Form, full screen');
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(fullscreen).toBe(fs());
    expect(CSS).toMatch(/\.zfs \{ position: fixed; inset: 0; z-index: 1000;/);
    // One thin top line: the name, Desktop / Mobile, A / B, the zoom bar and close.
    expect(fs().querySelector('.zfs-name').textContent).toBe('Form');
    expect(tab('Frames', 'Desktop', fs()).getAttribute('aria-selected')).toBe('true');
    expect(all('.zfs [aria-label="Options"] button').map((b) => b.textContent)).toEqual(['A', 'B']);
    // It opens on the option in use: A.
    expect(tab('Options', 'A', fs()).getAttribute('aria-selected')).toBe('true');
    expect(tab('Options', 'A', fs()).getAttribute('aria-label')).toBe('Option A · Calm, in use');
    expect(shown(fs())).toBe(html('A form desktop'));
    expect(fs().querySelector('.zv-bar')).toBeTruthy();
    expect(button('Close full screen', fs())).toBeTruthy();
    // Nothing else: no cards, no Use this one, no chat.
    expect(fs().querySelector('.vc-card, .dc, .ws-bar')).toBeNull();
    expect(button('Use this one: Variant B · Steps', fs())).toBeUndefined();
    expect([...fs().querySelectorAll('button')].some((b: any) => /Use this one/.test(b.textContent))).toBe(false);

    await press(tab('Frames', 'Mobile', fs()));
    expect(shown(fs())).toBe(html('A form mobile'));
    await press(tab('Options', 'B', fs()));
    expect(tab('Options', 'B', fs()).getAttribute('aria-selected')).toBe('true');
    expect(shown(fs())).toBe(html('B form mobile'));
    expect(fs().querySelector('.zv').classList.contains('mobile')).toBe(true);

    // Looking at B picked nothing: the page still uses A, and nothing was sent.
    expect(changes).toEqual([]);
    expect($('.vc-card.using').getAttribute('aria-label')).toBe('Variant A · Calm');
    expect($('.ws-in-use').textContent).toBe('v1 in use');
  });

  it('fills the window when the browser refuses its full screen', async () => {
    requestFullscreen.mockImplementationOnce(async () => {
      throw new Error('refused');
    });
    await open('/studio/sketches/login');
    await press(button('Full screen'));
    expect(fs()).toBeTruthy();
    expect(fullscreen).toBeNull();
    expect(shown(fs())).toBe(html('Form desktop'));
    // A screen with no options has no A / B.
    expect(fs().querySelector('[aria-label="Options"]')).toBeNull();
  });
});

describe('done when 2: Esc or the close button goes back to the sketch page, on the same screen', () => {
  it('Esc closes, leaves the browser full screen, and keeps the screen and the frame picked there', async () => {
    await open('/studio/sketches/booking', () => all('.vc-card').length === 2);
    await press(button('Full screen'));
    await press(tab('Frames', 'Mobile', fs()));
    await press(tab('Options', 'B', fs()));
    // The browser takes Esc to leave its full screen: the view closes with it.
    await act(async () => exitFullscreen());
    await until(() => !fs(), 20);
    expect(fs()).toBeNull();
    expect($('[role="tab"][aria-selected="true"] .ws-tab-name, .ws-tab [aria-selected="true"]')?.textContent).toContain('Form');
    expect(tab('Frames', 'Mobile').getAttribute('aria-selected')).toBe('true');
    expect($('.vc-card.using').getAttribute('aria-label')).toBe('Variant A · Calm');
    expect(changes).toEqual([]);
  });

  it('Esc on the page (no browser full screen) and the × close it too', async () => {
    await open('/studio/sketches/login');
    await press(button('Done'));
    await press(button('Full screen'));
    expect(fs().querySelector('.zfs-name').textContent).toBe('Done');
    expect(await key('Escape', page.body, {})).toBe(true);
    await until(() => !fs(), 20);
    expect(fs()).toBeNull();
    expect(exitFullscreen).toHaveBeenCalled();
    expect(shown()).toBe(html('Done desktop'));

    exitFullscreen.mockClear();
    await press(button('Full screen'));
    expect(fullscreen).toBe(fs());
    await press(button('Close full screen', fs()));
    expect(fs()).toBeNull();
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(fullscreen).toBeNull();
    expect(shown()).toBe(html('Done desktop'));
    expect(tab('Frames', 'Desktop').getAttribute('aria-selected')).toBe('true');
    expect(changes).toEqual([]);
  });
});

describe('done when 5: another screen or frame goes back to Fit', () => {
  it('in Full screen, 150% in Desktop then Mobile starts at Fit; another screen opens at Fit', async () => {
    await open('/studio/sketches/login');
    await press(button('Full screen'));
    await press(button('100%', fs()));
    await press(button('Zoom in', fs()));
    await press(button('Zoom in', fs()));
    await press(button('Zoom in', fs()));
    expect(level()).toBe('150%');
    await press(tab('Frames', 'Mobile', fs()));
    expect(zoomOf(fs())).toBe('fit');
    // The whole Mobile screen (390 × 844) inside 640 × 500.
    expect(level()).toBe('59%');
    expect([fs().querySelector('.zv iframe').style.width, fs().querySelector('.zv iframe').style.height]).toEqual(['390px', '844px']);
    expect(shown(fs())).toBe(html('Form mobile'));
    await key('=');
    expect(zoomOf(fs())).not.toBe('fit');

    await press(button('Close full screen', fs()));
    await press(button('Done'));
    await press(button('Full screen'));
    expect(fs().querySelector('.zfs-name').textContent).toBe('Done');
    expect(zoomOf(fs())).toBe('fit');
    expect(level()).toBe('59%');
    expect(shown(fs())).toBe(html('Done mobile'));
    expect(changes).toEqual([]);
  });
});
