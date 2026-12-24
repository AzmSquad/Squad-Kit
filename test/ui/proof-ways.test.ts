import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import { wayOptions } from '../../src/board/actions.js';
import type { StuckChoice } from '../../src/board/types.js';

/**
 * The card of a story whose "done when" is not shown yet (BUG-6), with the board's own choices. Real React in a jsdom
 * page. With no fault named in the app, Let the Builder try again opens a box for what to fix, and nothing is sent until
 * it has words. With a fault named, it goes at once.
 */

const file = (f: string) => fileURLToPath(new URL(`../../console-ui/${f}`, import.meta.url));
const { JSDOM } = (await import(/* @vite-ignore */ file('node_modules/jsdom/lib/api.js'))) as { JSDOM: new (html: string, opts: object) => { window: any } };
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://127.0.0.1:4809/p/shop/board', pretendToBeVisual: true });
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
const { StuckCard } = await import(/* @vite-ignore */ file('src/components/ErrorCard.tsx'));
const { act } = React;
const h = React.createElement;

let root: { render(n: unknown): void; unmount(): void };
let sent: { url: string; body: unknown }[];

const wait = () => act(async () => new Promise((r) => dom.window.setTimeout(r, 10)));
const buttons = () => [...page.querySelectorAll('.drafterr-ways button')].map((b: any) => b.textContent.trim());
const button = (name: string) => [...page.querySelectorAll('button')].find((b: any) => b.textContent.trim() === name) as any;
const press = async (name: string) => {
  await act(async () => button(name).click());
  await wait();
};
const write = (text: string) =>
  act(async () => {
    const box = page.querySelector('textarea') as any;
    Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
    box.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });

async function card(fault: boolean): Promise<void> {
  const stuck: StuckChoice = { gate: 'proof', kind: 'not-shown', question: 'Not shown yet.', options: wayOptions({ gate: 'proof', kind: 'not-shown', copy: true, fault }) };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(h(QueryClientProvider, { client }, h(PrefsProvider, null, h(StuckCard, { t: { id: 'SK-1', title: 'A thing', stuck } })))));
  await wait();
}

beforeEach(() => {
  globals();
  dom.window.localStorage.clear();
  dom.window.localStorage.setItem('squad.console.token', 'a-token');
  sent = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (init.method === 'POST') sent.push({ url: String(url), body: JSON.parse(init.body as string) });
    return new Response('{}', { status: 200 });
  });
  page.body.innerHTML = '<div id="root"></div>';
  root = createRoot(page.getElementById('root'));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  globals();
});

describe('the ways out of a "done when" not shown yet', () => {
  it('with no fault named: asks what to fix, and sends nothing until it is written', async () => {
    await card(false);
    expect(buttons().slice(0, 5)).toEqual(['Take the screenshots again', 'Let the Builder try again', 'Fix it yourself', 'Continue anyway', 'Send it back to the plan']);
    await press('Let the Builder try again');
    expect(page.body.textContent).toContain('What should the Builder fix?');
    expect(button('Send it to the Builder').disabled).toBe(true);
    await write('   ');
    expect(button('Send it to the Builder').disabled).toBe(true);
    expect(sent.filter((s) => s.url.endsWith('/decide'))).toEqual([]);
    await write('The name box is read only.');
    // The card's terminal twin carries the same note.
    expect(page.querySelector('.errcard-cmd button').getAttribute('aria-label')).toContain('squad decide SK-1 2 --note "The name box is read only."');
    await press('Send it to the Builder');
    expect(sent.filter((s) => s.url.endsWith('/decide')).map((s) => s.body)).toEqual([{ choice: 1, note: 'The name box is read only.' }]);
  });

  it('with a fault named: the Builder comes first and goes at once, with a note only when you add one', async () => {
    await card(true);
    expect(buttons()[0]).toBe('Let the Builder try again');
    await press('Let the Builder try again');
    expect(sent.filter((s) => s.url.endsWith('/decide')).map((s) => s.body)).toEqual([{ choice: 0 }]);
    sent = [];
    await press('Add a note for the squad first');
    await write('It worked last week.');
    await press('Let the Builder try again');
    expect(sent.filter((s) => s.url.endsWith('/decide')).map((s) => s.body)).toEqual([{ choice: 0, note: 'It worked last week.' }]);
  });
});
