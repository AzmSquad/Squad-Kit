import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * BUG-7.1 on the board: while the AI Designer draws variant C into a screen that shows A and B, A and B stay on the
 * page, with C's frame next to them ("Drawing", then its drawing), in the order A, B, C. Before, the page showed only
 * C's frame until the work ended. A fresh set (A and B on a screen with one drawing) still shows only its frames.
 * Real React in a jsdom page, the board server answered by the test.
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

const React = (await import(/* @vite-ignore */ new URL('../../console-ui/node_modules/react/index.js', import.meta.url).pathname)) as { createElement(...a: unknown[]): unknown; act(fn: () => unknown): Promise<void> };
const { createRoot } = (await import(/* @vite-ignore */ new URL('../../console-ui/node_modules/react-dom/client.js', import.meta.url).pathname)) as unknown as { createRoot(el: unknown): { render(n: unknown): void; unmount(): void } };
const { QueryClient, QueryClientProvider } = (await import(/* @vite-ignore */ new URL('../../console-ui/node_modules/@tanstack/react-query/build/modern/index.js', import.meta.url).pathname)) as { QueryClient: new (o: object) => unknown; QueryClientProvider: unknown };
const Router = (await import(/* @vite-ignore */ new URL('../../console-ui/node_modules/@tanstack/react-router/dist/esm/index.js', import.meta.url).pathname)) as any;
const { act } = React;
const board = (file: string) => import(/* @vite-ignore */ new URL(`../../console-ui/${file}`, import.meta.url).pathname);
const { SketchWorkspacePage } = await board('src/pages/studio/SketchWorkspace.tsx');
const W = await board('src/lib/studio-work.ts');
const h = React.createElement;

const BASE = '/p/mawid/api/v1/studio';
const html = (words: string) => `<!doctype html><html><body><button>${words}</button></body></html>`;
const variant = (version: number, letter: string, name: string) => ({ version, frames: ['desktop'], ask: 'ask-1', letter, name, idea: `${name}.`, html: { desktop: html(name) } });

/** Booking's Confirm with A "Summary" (v1, in use) and B "Receipt" (v2), as one ask's set. */
const sketch = () => ({
  id: 'booking',
  name: 'Booking',
  designSystem: { id: 'patient-app', version: 1, name: 'Patient app' },
  frames: ['desktop'],
  stamp: 'stamp-1',
  screens: [{ id: 'confirm', name: 'Confirm', order: 1, status: 'draft', chosen: 1, variants: [variant(1, 'A', 'Summary'), variant(2, 'B', 'Receipt')] }],
});
const drawingC = (state: 'waiting' | 'drawing' | 'done') => ({
  doing: 'Drawing variant C: Confirm',
  since: new Date(Date.now() - 4000).toISOString(),
  language: 'English',
  steps: [{ id: 'draw:confirm:C', words: 'Drawing variant C: Confirm', state: 'now' }],
  drafts: [{ key: 'confirm:C', screen: 'confirm', name: 'Confirm', letter: 'C', state, ...(state === 'done' ? { variantName: 'Ticket', pages: { desktop: html('C ticket') } } : {}) }],
});

let root: { render(n: unknown): void; unmount(): void } | null = null;
let current: any;
let conversation: { messages: any[]; working: any };

async function open(ready: () => boolean) {
  await close();
  root = createRoot(page.getElementById('root'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const top = Router.createRootRoute();
  const ws = Router.createRoute({ getParentRoute: () => top, path: '/studio/sketches/$id', component: SketchWorkspacePage });
  const router = Router.createRouter({ routeTree: top.addChildren([ws]), history: Router.createMemoryHistory({ initialEntries: ['/studio/sketches/booking'] }) });
  await act(async () => root!.render(h(QueryClientProvider, { client }, h(Router.RouterProvider, { router }))));
  await until(ready);
}
async function close() {
  if (root) await act(async () => root!.unmount());
  root = null;
}
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await act(() => new Promise((r) => setTimeout(r, 5)));
};
const cards = () => [...page.querySelectorAll('.vc-cards > li')] as any[];
const labels = () => cards().map((c) => c.getAttribute('aria-label') ?? c.querySelector('.vc-head strong')?.textContent?.trim());

beforeEach(() => {
  dom.window.sessionStorage.clear();
  dom.window.localStorage.setItem('squad.console.token', 'a-token');
  current = sketch();
  conversation = { messages: [{ role: 'person', text: 'Add a third variant of Confirm', pictures: [] }], working: null };
  const fetchSpy = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
    if (method === 'GET' && url === `${BASE}/sketches/booking`) return json(current);
    if (method === 'GET' && url === `${BASE}/sketches`) return json({ sketches: [] });
    if (method === 'GET' && url === `${BASE}/design-systems`) return json({ designSystems: [], default: null });
    const chats = /^\/p\/mawid\/api\/v1\/studio\/sketches\/booking\/chats(?:\/([a-z0-9-]+))?(\/.*)?$/.exec(url);
    if (chats && method === 'GET' && !chats[1]) return json({ conversations: [{ id: 'main', startedAt: null, messages: 1, first: 'x', lastAt: null }], current: 'main' });
    if (chats && method === 'GET') return json({ id: 'main', owner: { kind: 'sketch', id: 'booking', name: 'Booking' }, startedAt: null, ...conversation });
    if (chats && chats[2] === '/stop') return json({ stopped: true });
    throw new Error(`The page must not call ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchSpy);
  dom.window.fetch = fetchSpy;
});
afterEach(close);

describe('C being drawn into the set of A and B (BUG-7.1)', () => {
  it('keeps A and B on the page, with C marked Drawing next to them, in the order A, B, C', async () => {
    conversation.working = drawingC('drawing');
    await open(() => cards().length === 3);
    expect(labels()).toEqual(['Variant A · Summary', 'Variant B · Receipt', 'Variant C']);
    const [a, b, c] = cards();
    expect(a.querySelector('iframe').getAttribute('srcdoc')).toContain('Summary');
    expect(b.querySelector('iframe').getAttribute('srcdoc')).toContain('Receipt');
    expect(c.querySelector('.df-mark')?.textContent).toBe('Drawing');
    expect(c.querySelector('.df-blank.drawing')).toBeTruthy();
    // A stays in use, and no pick can be made while C draws.
    expect(a.textContent).toContain('Using this one');
    expect([...b.querySelectorAll('button')].every((x: any) => x.disabled)).toBe(true);
    expect(page.querySelector('.vc-cards')!.getAttribute('style')).toContain('repeat(3,');
  });

  it('shows C\'s drawing next to A and B as soon as it is done, before the save', async () => {
    conversation.working = drawingC('done');
    await open(() => cards().length === 3);
    expect(labels()).toEqual(['Variant A · Summary', 'Variant B · Receipt', 'Variant C · Ticket']);
    expect(cards()[2].querySelector('iframe').getAttribute('srcdoc')).toContain('C ticket');
  });

  it('a fresh set on a screen with one drawing still shows only its frames', async () => {
    current.screens[0].variants = [{ version: 1, frames: ['desktop'], html: { desktop: html('Plain') } }];
    conversation.working = {
      ...drawingC('drawing'),
      drafts: [
        { key: 'confirm:A', screen: 'confirm', name: 'Confirm', letter: 'A', state: 'drawing' },
        { key: 'confirm:B', screen: 'confirm', name: 'Confirm', letter: 'B', state: 'waiting' },
      ],
    };
    await open(() => cards().length === 2);
    expect(labels()).toEqual(['Variant A', 'Variant B']);
    expect(cards().every((c) => c.classList.contains('df-card'))).toBe(true);
  });
});

describe('which drafts join a set', () => {
  const set = [{ letter: 'A' }, { letter: 'B' }];
  const d = (letter: string | undefined, more: object = {}) => ({ key: `confirm:${letter}`, screen: 'confirm', name: 'Confirm', letter, state: 'drawing', ...more });

  it('new letters on the set\'s screen join it; anything else is not a join', () => {
    expect(W.joiningDrafts(set, [d('C')], 'confirm').map((x: { letter: string }) => x.letter)).toEqual(['C']);
    expect(W.joiningDrafts(null, [d('C')], 'confirm')).toBeNull();
    expect(W.joiningDrafts(set, [], 'confirm')).toBeNull();
    expect(W.joiningDrafts(set, [d('C', { screen: 'form' })], 'confirm')).toBeNull();
    expect(W.joiningDrafts(set, [d(undefined)], 'confirm')).toBeNull();
    expect(W.joiningDrafts(set, [d('C', { redraw: true })], 'confirm')).toBeNull();
    // A new A being drawn is a new set, not a join.
    expect(W.joiningDrafts(set, [d('A')], 'confirm')).toBeNull();
  });

  it('C already read back as a card, done, is not shown twice', () => {
    expect(W.joiningDrafts([...set, { letter: 'C' }], [d('C', { state: 'done' })], 'confirm')).toEqual([]);
  });

  it('puts the cards and the drafts in letter order', () => {
    const order = W.withDrafts([{ letter: 'B' }, { letter: 'A' }], [{ letter: 'C' }]).map((x: { card?: { letter: string }; draft?: { letter: string } }) => (x.card ?? x.draft)!.letter);
    expect(order).toEqual(['A', 'B', 'C']);
  });
});
