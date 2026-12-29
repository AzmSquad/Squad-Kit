import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';

/**
 * US-61 Drop screen approval (AB-186), on the board: a sketch's header and screen tabs stay as they are, and the end
 * of the header shows only the screen's version in use, "v2 in use". There is no "Approve screen" or "Reopen" button,
 * no Approved mark or lock, no Draft or Ready word and no approved count, for a screen approved before US-61 too (the
 * server reads it as its pick, AB-186.1). "Use this one" is the only pick, and it and a tab's Delete wait only while
 * the AI Designer works. Real React in a jsdom page, with the board server answered by the test.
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
vi.stubGlobal('FileReader', dom.window.FileReader);

const React = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/react/index.js', import.meta.url)))) as { createElement(...a: unknown[]): unknown; act(fn: () => unknown): Promise<void> };
const { createRoot } = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/react-dom/client.js', import.meta.url)))) as unknown as { createRoot(el: unknown): { render(n: unknown): void; unmount(): void } };
const { QueryClient, QueryClientProvider } = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/@tanstack/react-query/build/modern/index.js', import.meta.url)))) as { QueryClient: new (o: object) => unknown; QueryClientProvider: unknown };
const Router = (await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/node_modules/@tanstack/react-router/dist/esm/index.js', import.meta.url)))) as any;
const { act } = React;
const board = (file: string) => import(/* @vite-ignore */ fileURLToPath(new URL(`../../console-ui/${file}`, import.meta.url)));
const { SketchWorkspacePage } = await board('src/pages/studio/SketchWorkspace.tsx');
const lib = await board('src/lib/studio.ts');
const h = React.createElement;

const BASE = '/p/mawid/api/v1/studio';
const html = (words: string) => `<!doctype html><html><body><button>${words}</button></body></html>`;
const variant = (version: number, letter: string, name: string) => ({ version, frames: ['desktop'], ask: 'ask-1', letter, name, idea: `${name}.`, html: { desktop: html(name) } });

/**
 * Booking as the server reads it: Form, approved at v2 before US-61, comes as a plain draft whose pick is v2 (its
 * variants A, B and A again), and Confirmation at v1. The server sends no approval and no lock.
 */
const sketchAt = (chosen: number, stamp: string) => ({
  id: 'booking',
  name: 'Booking',
  designSystem: null,
  frames: ['desktop'],
  stamp,
  screens: [
    { id: 'form', name: 'Form', order: 1, status: 'draft', chosen, variants: [variant(1, 'A', 'One page'), variant(2, 'B', 'Step by step'), variant(3, 'A', 'One page')] },
    { id: 'confirmation', name: 'Confirmation', order: 2, status: 'ready', chosen: 1, variants: [{ version: 1, frames: ['desktop'], html: { desktop: html('Done') } }] },
  ],
});

let root: { render(n: unknown): void; unmount(): void } | null = null;
let changes: { method: string; url: string; body: any }[];
let sketch: ReturnType<typeof sketchAt>;
let conversation: { messages: any[]; working: { doing: string; since: string } | null };

async function open() {
  if (root) await act(async () => root!.unmount());
  root = createRoot(page.getElementById('root'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const top = Router.createRootRoute();
  const ws = Router.createRoute({ getParentRoute: () => top, path: '/studio/sketches/$id', component: SketchWorkspacePage });
  const router = Router.createRouter({ routeTree: top.addChildren([ws]), history: Router.createMemoryHistory({ initialEntries: ['/studio/sketches/booking'] }) });
  await act(async () => root!.render(h(QueryClientProvider, { client }, h(Router.RouterProvider, { router }))));
  await until(() => !!page.querySelector('.vc-card') && !!page.querySelector('.ws-in-use') && !!page.querySelector('.dc-msg, .dc-empty, .dc-working, .dc-line'));
}
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await act(() => new Promise((r) => setTimeout(r, 5)));
};
const press = async (el: any) => {
  await act(async () => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
};
const buttons = () => [...page.querySelectorAll('button')].map((b: any) => b.textContent.replace(/\s+/g, ' ').trim());
const tab = (name: string) => [...page.querySelectorAll('.ws-tabs [role="tab"]')].find((b: any) => b.textContent.trim() === name) as any;
const inUse = () => page.querySelector('.top .ws-in-use')?.textContent.replace(/\s+/g, ' ').trim();
/** Every word the page shows, and every hover title: none of them may speak of approval. */
const pageWords = () => `${page.body.textContent} ${[...page.querySelectorAll('[title],[aria-label]')].map((e: any) => `${e.getAttribute('title') ?? ''} ${e.getAttribute('aria-label') ?? ''}`).join(' ')}`;

beforeEach(() => {
  dom.window.sessionStorage.clear();
  dom.window.localStorage.setItem('squad.console.token', 'a-token');
  changes = [];
  sketch = sketchAt(2, 'stamp-1');
  conversation = { messages: [{ role: 'person', text: 'Draw 2 variants of the Form screen', pictures: [] }], working: null };
  const fetchSpy = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    const body = init.body ? JSON.parse(String(init.body)) : null;
    if (method !== 'GET') changes.push({ method, url, body });
    const view = () => ({ id: 'main', owner: { kind: 'sketch', id: 'booking', name: 'Booking' }, startedAt: null, ...conversation });
    if (method === 'GET' && url === `${BASE}/sketches/booking`) return json(sketch);
    if (method === 'GET' && url === `${BASE}/sketches/booking/chats`) return json({ conversations: [{ id: 'main', startedAt: null, messages: conversation.messages.length, first: 'Draw 2 variants', lastAt: null }], current: 'main' });
    if (method === 'GET' && url === `${BASE}/sketches/booking/chats/main`) return json(view());
    if (method === 'POST' && url === `${BASE}/sketches/booking/screens/form/pick`) {
      sketch = sketchAt(body.version, 'stamp-2');
      const picked = { screen: 'form', screenName: 'Form', version: body.version, letter: 'A', name: 'One page', at: '2026-11-29T10:00:00.000Z', by: 'Alaa' };
      conversation = { ...conversation, messages: [...conversation.messages, { role: 'action', text: 'You picked Variant A · One page', at: picked.at, picked, pictures: [] }] };
      return json({ sketch, picked, conversation: view() });
    }
    throw new Error(`The page must not call ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchSpy);
  dom.window.fetch = fetchSpy;
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
});

describe('done when 1: no approval anywhere in the sketch, only the version in use', () => {
  it('the header ends with "v2 in use", with no Approve screen, Reopen, Approved, lock, Draft or Ready, on each tab', async () => {
    await open();
    expect(inUse()).toBe('v2 in use');
    for (const name of ['Approve screen', 'Reopen', 'Approving…']) expect(buttons()).not.toContain(name);
    expect(page.querySelector('.ws-approval, .ws-status, .ws-tab-lock, .dc-locked, .ws-approved-by')).toBeNull();
    expect(pageWords()).not.toMatch(/approv|reopen|\bDraft\b|\bReady\b|\block/i);
    // The header and the tabs stay as they were: Screens | Prototype, the tabs, Add screen and the frames.
    expect(page.querySelector('.top .ws-modes')).not.toBeNull();
    expect([...page.querySelectorAll('.ws-tabs [role="tab"]')].map((b: any) => b.textContent.trim())).toEqual(['Form', 'Confirmation']);

    await press(tab('Confirmation'));
    await until(() => inUse() === 'v1 in use');
    expect(inUse()).toBe('v1 in use');
    expect(pageWords()).not.toMatch(/approv|reopen|\bDraft\b|\bReady\b|\block/i);
    expect(changes).toEqual([]);
  });

  it('"Use this one" is the only pick: it and every Delete are on, and the pick moves "in use" to the new version', async () => {
    await open();
    const uses = [...page.querySelectorAll('.vc-use')] as any[];
    expect(uses.length).toBeGreaterThan(0);
    expect(uses.every((b) => !b.disabled && !b.title)).toBe(true);
    expect((page.querySelector('[aria-label="Delete Form"]') as any).disabled).toBe(false);
    expect((page.querySelector('[aria-label="Delete Form"]') as any).title).toBe('Delete Form');
    await press(uses[0]);
    expect(changes).toEqual([{ method: 'POST', url: `${BASE}/sketches/booking/screens/form/pick`, body: { version: 3, stamp: 'stamp-1', chat: 'main' } }]);
    await until(() => inUse() === 'v3 in use');
    expect(inUse()).toBe('v3 in use');
  });

  it('while the AI Designer works, "Use this one" and Delete wait, with no word of a lock', async () => {
    conversation = { ...conversation, working: { doing: 'Changing screen 1 of 1: Form', since: new Date().toISOString() } };
    await open();
    await until(() => (page.querySelector('[aria-label="Delete Form"]') as any)?.disabled === true);
    expect((page.querySelector('[aria-label="Delete Form"]') as any).title).toBe('Wait for the AI Designer to finish');
    expect(([...page.querySelectorAll('.vc-use')] as any[]).every((b) => b.disabled)).toBe(true);
    expect(pageWords()).not.toMatch(/approv|reopen|\block/i);
  });

  it('the board library has no approval helpers left', () => {
    for (const gone of ['approvedText', 'approvedByText', 'reopenQuestion', 'statusLabel', 'isApproved', 'approvalPath', 'approvalTime']) expect(lib[gone]).toBeUndefined();
  });
});
