import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';

/**
 * US-07 Search and filter (AB-132): the search box "Search sketches and screens" on the Studio's Sketches tab finds a
 * sketch by its name or by any of its screens' names, ignoring capital letters and spaces at the ends. A card found by
 * a screen shows it on a "Matches:" line, a link that opens the sketch at that screen. The search and the design
 * system filter live in the address (AB-132.1), so a reload or a new tab keeps them; "No match" offers Clear filters.
 * The design system filter reads the one Future switch (AB-185.1). Real React in a jsdom page, with a fake server.
 */

const { JSDOM } = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/jsdom/lib/api.js', import.meta.url)))) as { JSDOM: new (html: string, opts: object) => { window: any } };
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://127.0.0.1:4809/p/mawid/studio', pretendToBeVisual: true });
const page = dom.window.document;
dom.window.scrollTo = () => undefined;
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
const S = await board('src/lib/studio.ts');
const Q = await board('src/lib/studio-search.ts');
const { STUDIO_FUTURE } = await board('src/lib/studio-future.ts');
const { StudioPage } = await board('src/pages/Studio.tsx');
const { SketchWorkspacePage } = await board('src/pages/studio/SketchWorkspace.tsx');
const h = React.createElement;

interface FakeSketch {
  id: string;
  name: string;
  ds: string | null;
  screens: { id: string; name: string }[];
}
let sketches: FakeSketch[];
/** Every change the page asked the server for: searching must ask for none. */
let changes: string[];

const SYSTEMS = [
  { id: 'brand', name: 'Brand', isDefault: true, version: 1, colors: [], sketches: 2 },
  { id: 'clinic', name: 'Clinic', isDefault: false, version: 1, colors: [], sketches: 1 },
];
const dsOf = (s: FakeSketch) => (s.ds ? { id: s.ds, version: 1, name: SYSTEMS.find((d) => d.id === s.ds)!.name } : null);
const row = (s: FakeSketch) => ({ id: s.id, name: s.name, stamp: `st-${s.id}`, designSystem: dsOf(s), screens: s.screens, card: { cover: null, screens: s.screens.length, designSystem: dsOf(s)?.name ?? null, edited: null } });

function fakeServer(url: string, init: RequestInit = {}) {
  const method = init.method ?? 'GET';
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  if (method !== 'GET') changes.push(`${method} ${url}`);
  if (url === '/p/mawid/api/v1/studio/sketches') return json({ sketches: sketches.map(row) });
  if (url === '/p/mawid/api/v1/studio/design-systems') return json({ designSystems: SYSTEMS, default: { id: 'brand', name: 'Brand', version: 1 } });
  const m = /^\/p\/mawid\/api\/v1\/studio\/sketches\/([a-z0-9-]+)(\/chats(?:\/main)?)?$/.exec(url);
  const s = m ? sketches.find((x) => x.id === m[1]) : undefined;
  if (!m || !s) return json({ error: 'This project has no sketch.' }, 404);
  if (m[2] === '/chats') return json({ conversations: [], current: 'main' });
  if (m[2] === '/chats/main') return json({ id: 'main', owner: { kind: 'sketch', id: s.id, name: s.name }, startedAt: null, messages: [], working: null });
  return json({ ...row(s), frames: ['desktop'], screens: s.screens.map((x, i) => ({ ...x, order: i + 1, chosen: null, variants: [] })) });
}

let root: { render(n: unknown): void; unmount(): void } | null = null;
let router: any = null;

async function open(at = '/studio') {
  await close();
  root = createRoot(page.getElementById('root'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A sidebar with the same plain Studio link as the board's (Shell: `to: '/studio'`, no search), and a Board page.
  const sidebar = () => h('nav', { 'aria-label': 'Sidebar' }, h(Router.Link, { to: '/board' }, 'Board'), h(Router.Link, { to: '/studio' }, 'Studio'));
  const top = Router.createRootRoute({ component: () => h('div', null, sidebar(), h(Router.Outlet)) });
  const boardPage = Router.createRoute({ getParentRoute: () => top, path: '/board', component: () => h('h1', null, 'Board') });
  const studio = Router.createRoute({ getParentRoute: () => top, path: '/studio', validateSearch: Q.studioSearchFrom, component: () => h(StudioPage, { project: 'mawid' }) });
  const sketch = Router.createRoute({ getParentRoute: () => top, path: '/studio/sketches/$id', validateSearch: Q.sketchSearchFrom, component: SketchWorkspacePage });
  router = Router.createRouter({ routeTree: top.addChildren([boardPage, studio, sketch]), history: Router.createMemoryHistory({ initialEntries: [at] }) });
  await act(async () => root!.render(h(QueryClientProvider, { client }, h(Router.RouterProvider, { router }))));
  await settle();
}
async function close() {
  if (root) await act(async () => root!.unmount());
  root = null;
}
async function settle(ms = 40) {
  for (let i = 0; i < ms; i++) await act(() => new Promise((r) => setTimeout(r, 2)));
}

const all = (sel: string) => [...page.querySelectorAll(sel)] as any[];
const cardNames = () => all('.sk-card-name').map((n) => n.textContent);
const cardOf = (name: string) => all('.sk-card').find((c) => c.querySelector('.sk-card-name').textContent === name);
const box = () => page.querySelector('input[aria-label="Search sketches and screens"]') as any;
const address = () => router.state.location;
const button = (name: string) => all('button').find((b) => b.textContent.trim() === name);
async function press(el: any) {
  await act(async () => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  await settle();
}
async function type(value: string) {
  const set = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    set.call(box(), value);
    box().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  await settle();
}

beforeEach(() => {
  dom.window.sessionStorage.clear();
  dom.window.localStorage.clear();
  dom.window.localStorage.setItem('squad.console.token', 'a-token');
  STUDIO_FUTURE.designSystems = true;
  changes = [];
  sketches = [
    { id: 'booking', name: 'Booking', ds: 'brand', screens: [{ id: 'home', name: 'Home' }, { id: 'form', name: 'Form' }, { id: 'confirm', name: 'Confirm' }] },
    { id: 'checkout', name: 'Checkout', ds: 'clinic', screens: [{ id: 'cart', name: 'Cart' }, { id: 'pay', name: 'Pay' }] },
    { id: 'login', name: 'Login', ds: 'brand', screens: [{ id: 'sign-in', name: 'Sign in' }] },
  ];
  const spy = vi.fn(async (url: string, init?: RequestInit) => fakeServer(url, init));
  vi.stubGlobal('fetch', spy);
  dom.window.fetch = spy;
});
afterEach(async () => {
  STUDIO_FUTURE.designSystems = true;
  await close();
});

describe('the search helper: one matching rule for sketch and screen names', () => {
  const rows = () => sketches.map(row);
  const names = (found: { sketch: { name: string } }[]) => found.map((f) => f.sketch.name);

  it('finds a sketch by a screen name and says which screens matched', () => {
    const found = Q.findSketches(rows(), { q: 'form' });
    expect(names(found)).toEqual(['Booking']);
    expect(found[0].screens).toEqual([{ id: 'form', name: 'Form' }]);
  });

  it('ignores capital letters and spaces at the ends, and finds a sketch by its own name', () => {
    expect(names(Q.findSketches(rows(), { q: 'BOOK' }))).toEqual(['Booking']);
    expect(names(Q.findSketches(rows(), { q: '  login ' }))).toEqual(['Login']);
    expect(Q.findSketches(rows(), { q: 'login' })[0].screens).toEqual([]);
    expect(names(Q.findSketches(rows(), { q: 'zzz' }))).toEqual([]);
    expect(names(Q.findSketches(rows(), { q: '   ' }))).toEqual(['Booking', 'Checkout', 'Login']);
  });

  it('filters by design system only while design systems are not Future', () => {
    expect(names(Q.findSketches(rows(), { ds: 'brand' }, false))).toEqual(['Booking', 'Login']);
    expect(names(Q.findSketches(rows(), { ds: 'brand' }, true))).toEqual(['Booking', 'Checkout', 'Login']);
  });

  it('reads and writes the address keys, leaving empty ones out', () => {
    expect(Q.studioSearchFrom({ q: 'form', ds: '', other: 1 })).toEqual({ q: 'form' });
    expect(Q.withSearch({ q: 'form', ds: 'brand' }, { q: '' })).toEqual({ ds: 'brand' });
    expect(Q.sketchSearchFrom({ screen: 'form' })).toEqual({ screen: 'form' });
    expect(Q.hasStudioSearch({ q: '  ' })).toBe(false);
  });
});

describe('done when 1: the search box finds sketches and screens', () => {
  it('"form" keeps only Booking and shows Form as the screen that matched', async () => {
    await open();
    expect(box().getAttribute('placeholder')).toBe('Search sketches and screens');
    expect(cardNames()).toEqual(['Booking', 'Checkout', 'Login']);
    await type('form');
    expect(cardNames()).toEqual(['Booking']);
    const line = cardOf('Booking').querySelector('.sk-card-matches');
    expect(line.textContent).toBe('Matches:Form');
    // The line sits outside the card's main link, like the ⋯ menu.
    expect(line.closest('.sk-card-link')).toBeNull();
    expect(changes).toEqual([]);
  });

  it('"BOOK" shows Booking, and "login" shows Login by its own name', async () => {
    await open();
    await type('BOOK');
    expect(cardNames()).toEqual(['Booking']);
    await type('login');
    expect(cardNames()).toEqual(['Login']);
    expect(cardOf('Login').querySelector('.sk-card-matches')).toBeNull();
  });
});

describe('done when 2: a matched screen opens the sketch at that screen', () => {
  it('clicking "Form" opens Booking with Form showing, not its first screen nor the one remembered', async () => {
    S.saveWorkspaceView('mawid', 'booking', { screen: 'confirm' });
    await open();
    await type('form');
    const link = cardOf('Booking').querySelector('.sk-card-match');
    expect(link.textContent).toBe('Form');
    await press(link);
    expect(address().pathname).toBe('/studio/sketches/booking');
    expect(address().search).toEqual({ screen: 'form' });
    const selected = all('[role="tablist"][aria-label="Screens"] [role="tab"]').find((t) => t.getAttribute('aria-selected') === 'true');
    expect(selected.getAttribute('title')).toBe('Form');
    expect(page.body.textContent).toContain('Form has no Desktop page yet.');
  });

  it('picking another screen tab then takes `screen` out of the address', async () => {
    await open('/studio/sketches/booking?screen=form');
    const tab = (name: string) => all('[role="tablist"][aria-label="Screens"] [role="tab"]').find((t) => t.getAttribute('title') === name);
    expect(tab('Form').getAttribute('aria-selected')).toBe('true');
    await press(tab('Home'));
    expect(tab('Home').getAttribute('aria-selected')).toBe('true');
    expect(address().search).toEqual({});
  });
});

describe('done when 3: the search lives in the address', () => {
  it('typing writes `q` to the address without a Back step, and a reload or a new tab shows the same search', async () => {
    await open();
    await type('form');
    expect(address().search).toEqual({ q: 'form' });
    expect(router.history.length).toBe(1);

    // A reload, or the address in a new browser tab (a fresh tab memory too).
    dom.window.sessionStorage.clear();
    await open(`/studio?q=form`);
    expect(box().value).toBe('form');
    expect(cardNames()).toEqual(['Booking']);
  });

  it('a link with a search opens on the Sketches tab even when Design systems was the last tab', async () => {
    STUDIO_FUTURE.designSystems = false;
    S.saveStudioTab('mawid', 'systems');
    await open('/studio?q=form');
    expect(page.getElementById('studio-tab-sketches').getAttribute('aria-selected')).toBe('true');
    expect(cardNames()).toEqual(['Booking']);
  });

  it('clearing the box takes `q` out of the address and shows every sketch', async () => {
    await open('/studio?q=form');
    await type('');
    expect(address().search).toEqual({});
    expect(cardNames()).toEqual(['Booking', 'Checkout', 'Login']);
  });
});

describe('done when 4: No match', () => {
  it('"zzz" says No match, and Clear filters empties the box and shows every sketch again', async () => {
    await open();
    await type('zzz');
    expect(cardNames()).toEqual([]);
    expect(page.querySelector('.sk-no-match').textContent).toContain('No match');
    await press(button('Clear filters'));
    expect(box().value).toBe('');
    expect(address().search).toEqual({});
    expect(cardNames()).toEqual(['Booking', 'Checkout', 'Login']);
  });
});

/*
 * US-62 The Studio search box follows the address (AB-187): the box reads the address every time its words change from
 * outside (the sidebar's Studio, a link, Back and Forward), not only when the page opens. Typing still writes the
 * address in place, with no Back step.
 */
const sidebarLink = (name: string) => all('nav[aria-label="Sidebar"] a').find((a) => a.textContent === name);
const EVERY_CARD = ['Booking', 'Checkout', 'Login'];

describe('US-62 done when 1: the sidebar Studio clears the search', () => {
  it('with "book" in the box, clicking Studio in the sidebar empties the box and the address and shows every card', async () => {
    await open();
    await type('book');
    expect(cardNames()).toEqual(['Booking']);
    expect(address().search).toEqual({ q: 'book' });

    await press(sidebarLink('Studio'));
    expect(address().pathname).toBe('/studio');
    expect(address().search).toEqual({});
    expect(box().value).toBe('');
    expect(cardNames()).toEqual(EVERY_CARD);
    expect(changes).toEqual([]);
  });
});

describe('US-62 done when 2: a link with a search fills the box', () => {
  it('opening a Studio link with "login" in the same tab shows "login" in the box and only the Login card', async () => {
    await open();
    expect(box().value).toBe('');
    await act(async () => void router.navigate({ to: '/studio', search: { q: 'login' } }));
    await settle();
    expect(box().value).toBe('login');
    expect(cardNames()).toEqual(['Login']);
  });

  it('the link opens the Sketches tab even when the page was on Design systems, and saves no tab', async () => {
    STUDIO_FUTURE.designSystems = false;
    await open();
    await press(page.getElementById('studio-tab-systems'));
    expect(page.getElementById('studio-tab-systems').getAttribute('aria-selected')).toBe('true');
    await act(async () => void router.navigate({ to: '/studio', search: { q: 'login' } }));
    await settle();
    expect(page.getElementById('studio-tab-sketches').getAttribute('aria-selected')).toBe('true');
    expect(box().value).toBe('login');
    expect(cardNames()).toEqual(['Login']);
    expect(S.readStudioTab('mawid')).toBe('systems');
  });
});

describe('US-62 done when 3: Back and Forward show the right words', () => {
  it('after opening Booking from a "book" search, Back shows "book" and only Booking; Forward opens Booking again', async () => {
    await open();
    await type('book');
    await press(cardOf('Booking').querySelector('.sk-card-link'));
    expect(address().pathname).toBe('/studio/sketches/booking');

    await act(async () => router.history.back());
    await settle();
    expect(address().pathname).toBe('/studio');
    expect(box().value).toBe('book');
    expect(cardNames()).toEqual(['Booking']);

    await act(async () => router.history.forward());
    await settle();
    expect(address().pathname).toBe('/studio/sketches/booking');
  });

  it('Back from the sidebar Studio brings the earlier words back into the box', async () => {
    await open();
    await type('book');
    await press(sidebarLink('Studio'));
    expect(box().value).toBe('');
    await act(async () => router.history.back());
    await settle();
    expect(address().search).toEqual({ q: 'book' });
    expect(box().value).toBe('book');
    expect(cardNames()).toEqual(['Booking']);
  });
});

describe('US-62 done when 4: typing writes the address at once, with no Back step per letter', () => {
  it('coming from the Board, typing "book" shows it in the address as typed, and one Back lands on the Board', async () => {
    await open('/board');
    await press(sidebarLink('Studio'));
    expect(address().pathname).toBe('/studio');
    for (const words of ['b', 'bo', 'boo', 'book']) {
      await type(words);
      expect(address().search).toEqual({ q: words });
      expect(box().value).toBe(words);
    }
    expect(cardNames()).toEqual(['Booking']);

    await act(async () => router.history.back());
    await settle();
    expect(address().pathname).toBe('/board');
  });

  it('letters typed faster than the address follows are never undone by the address catching up', async () => {
    await open();
    const set = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      for (const words of ['b', 'bo', 'boo', 'book']) {
        set.call(box(), words);
        box().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      }
    });
    await settle();
    expect(box().value).toBe('book');
    expect(address().search).toEqual({ q: 'book' });
    expect(cardNames()).toEqual(['Booking']);
  });
});

describe('US-62: New sketch clears the search', () => {
  it('with "cart" in the box, New sketch takes the search out of the address and the box; All sketches shows every card', async () => {
    await open('/studio?q=cart');
    expect(cardNames()).toEqual(['Checkout']);
    await press(button('New sketch'));
    expect(address().search).toEqual({});
    expect(box()).toBeNull();
    expect(page.querySelector('.sk-start-back')).not.toBeNull();
    expect(router.history.length).toBe(1);

    await press(page.querySelector('.sk-start-back'));
    expect(box().value).toBe('');
    expect(cardNames()).toEqual(EVERY_CARD);
    expect(changes).toEqual([]);
  });

  it('when design systems come back, New sketch also takes the design system filter out of the address', async () => {
    STUDIO_FUTURE.designSystems = false;
    await open('/studio?q=sign&ds=brand');
    await press(button('New sketch'));
    expect(address().search).toEqual({});
  });
});

describe('done when 5: the design system filter follows the Future switch', () => {
  it('while design systems are Future, no design system filter and no status filter show', async () => {
    await open('/studio?ds=brand');
    expect(page.querySelector('[aria-label="Design system"]')).toBeNull();
    for (const name of ['All systems', 'Brand', 'All', 'Has drafts', 'All approved']) expect(button(name)).toBeUndefined();
    // A `ds` in the address hides no card while nothing shows the filter.
    expect(cardNames()).toEqual(['Booking', 'Checkout', 'Login']);
  });

  it('when design systems come back, "Brand" shows only the sketches that follow Brand, and the address keeps it', async () => {
    STUDIO_FUTURE.designSystems = false;
    await open();
    const filter = page.querySelector('[aria-label="Design system"]') as any;
    expect([...filter.querySelectorAll('button')].map((b: any) => b.textContent)).toEqual(['All systems', 'Brand', 'Clinic']);
    expect(button('Has drafts')).toBeUndefined();
    await press(button('Brand'));
    expect(cardNames()).toEqual(['Booking', 'Login']);
    expect(address().search).toEqual({ ds: 'brand' });
    expect(button('Brand').getAttribute('aria-pressed')).toBe('true');

    await open('/studio?ds=brand');
    expect(cardNames()).toEqual(['Booking', 'Login']);
    await type('sign');
    expect(cardNames()).toEqual(['Login']);
    expect(address().search).toEqual({ ds: 'brand', q: 'sign' });

    await press(button('All systems'));
    expect(address().search).toEqual({ q: 'sign' });
    expect(changes).toEqual([]);
  });
});
