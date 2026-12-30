import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';

/**
 * The proof kinds on the board: the chip on each "done when" of the spec with its reason, the menu that changes it
 * before the approval (other kinds off on a line squad-kit locked, with why), read only after it; one block per line on
 * the Proof tab, laid out by its kind; and the line's kind with a short form of its proof on a chat card. Real React and
 * the real parts in a jsdom page: what each press sends.
 */

const file = (f: string) => fileURLToPath(new URL(`../../console-ui/${f}`, import.meta.url));
const { JSDOM } = (await import(/* @vite-ignore */ file('node_modules/jsdom/lib/api.js'))) as { JSDOM: new (html: string, opts: object) => { window: any } };
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://127.0.0.1:4809/p/mawid/board', pretendToBeVisual: true });
const page = dom.window.document;
const globals = () => {
  vi.stubGlobal('self', dom.window);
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
const { RouterProvider, createRouter, createRootRoute, createMemoryHistory, createRoute } = await import(/* @vite-ignore */ file('node_modules/@tanstack/react-router/dist/esm/index.js'));
const { PrefsProvider } = await import(/* @vite-ignore */ file('src/lib/prefs.tsx'));
const K = await import(/* @vite-ignore */ file('src/lib/proof-kinds.ts'));
const { KindPick } = await import(/* @vite-ignore */ file('src/components/proof/KindPick.tsx'));
const { KindBlocks } = await import(/* @vite-ignore */ file('src/components/proof/KindBlocks.tsx'));
const { Body } = await import(/* @vite-ignore */ file('src/components/decide/Body.tsx'));
const { act } = React;
const h = React.createElement;

const SEES = 'About what someone sees, so it needs a picture';
const criteria = [
  { given: 'I confirm a booking', when: 'I pay by card', then: 'I see Paid and my receipt number', proof: { kind: 'screen', why: SEES, locked: true } },
  { given: 'the payment goes through', when: 'it is saved', then: 'the booking is saved as paid', proof: { kind: 'data', why: 'Nothing new on a screen: the bookings table shows it.' } },
  { given: 'a card', when: 'it is used', then: 'card numbers are never saved', proof: { kind: 'none', why: 'Nothing to show.' } },
];
const spec = (more: object = {}) => ({ id: 'MA-21', title: 'Pay by card when booking', ask: 'Customers pay by card.', kind: 'feature', stage: 'specs', status: 'Spec ready for you', waiting: { kind: 'spec', summary: 'The spec is ready' }, activity: [], criteria, ...more });

let root: { render(n: unknown): void; unmount(): void };
let sent: { url: string; body: any }[];
let files: Record<string, unknown>;

async function show(node: () => unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const top = createRootRoute();
  const route = createRoute({ getParentRoute: () => top, path: '/', component: node });
  const router = createRouter({ routeTree: top.addChildren([route]), history: createMemoryHistory({ initialEntries: ['/'] }) });
  await act(async () => root.render(h(QueryClientProvider, { client }, h(PrefsProvider, null, h(RouterProvider, { router })))));
  for (let i = 0; i < 40 && !page.body.textContent; i += 1) await act(async () => new Promise((r) => dom.window.setTimeout(r, 5)));
  await act(async () => new Promise((r) => dom.window.setTimeout(r, 30)));
}
const buttons = () => [...page.querySelectorAll('button')] as any[];
const click = async (el: any) => {
  await act(async () => el.click());
  await act(async () => new Promise((r) => dom.window.setTimeout(r, 20)));
};
const lines = (t: object) => () => h('ol', { className: 'ac' }, criteria.map((_, i) => h('li', { key: i }, h('span', null, criteria[i]!.then), h(KindPick, { t, i }))));

beforeEach(() => {
  globals();
  dom.window.localStorage.clear();
  dom.window.localStorage.setItem('squad.console.token', 'a-token');
  sent = [];
  files = {};
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if ((init.method ?? 'GET') !== 'GET') sent.push({ url: String(url), body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
    const name = String(url).split('?')[0]!.split('/').pop()!;
    return new Response(JSON.stringify(files[name] ?? {}), { status: 200 });
  });
  root = createRoot(page.getElementById('root'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  globals();
});

describe('the chips in the spec', () => {
  it('show each kind with its reason, and the locked line its rule', async () => {
    await show(lines(spec()));
    const text = page.body.textContent;
    expect(text).toContain('Screen');
    expect(text).toContain('Data');
    expect(text).toContain('Checked by the Reviewer');
    expect(text).toContain(SEES);
    expect(text).toContain('Nothing new on a screen: the bookings table shows it.');
    expect(page.querySelectorAll('.pkind.k-data').length).toBe(1);
  });

  it('the menu changes a kind with one call, and shows its terminal command', async () => {
    await show(lines(spec()));
    await click(buttons().find((b) => b.getAttribute('aria-label')?.includes('"done when" 2')));
    expect(page.body.textContent).toContain('How should line 2 be proved?');
    expect(page.body.textContent).toContain('Rows before and after, read only');
    expect(page.body.textContent).toContain('You see this proof when the story is ready to check.');
    expect(page.querySelector('.kindmenu .opt.on')?.textContent).toContain('Data');
    await click(buttons().find((b) => b.getAttribute('role') === 'menuitemradio' && b.textContent.includes('Test')));
    expect(sent).toEqual([{ url: '/p/mawid/api/v1/tickets/MA-21/prove', body: { line: 2, kind: 'test' } }]);
  });

  it('on a locked line the other kinds are off, with the lock note', async () => {
    await show(lines(spec()));
    await click(buttons().find((b) => b.getAttribute('aria-label')?.includes('"done when" 1')));
    const opts = buttons().filter((b) => b.getAttribute('role') === 'menuitemradio');
    expect(opts.filter((b) => b.disabled).map((b) => b.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Data'), expect.stringContaining('API call'), expect.stringContaining('Test'), expect.stringContaining('Checked by the Reviewer')]));
    expect(opts.find((b) => b.textContent.includes('Screen'))!.disabled).toBe(false);
    expect(page.body.textContent).toContain(K.LOCK_NOTE);
  });

  it('Checked by the Reviewer asks for a reason first', async () => {
    await show(lines(spec()));
    await click(buttons().find((b) => b.getAttribute('aria-label')?.includes('"done when" 2')));
    await click(buttons().find((b) => b.getAttribute('role') === 'menuitemradio' && b.textContent.includes('Checked by the Reviewer')));
    expect(sent).toEqual([]);
    const input = page.querySelector('.kindwhyask input');
    expect(input).toBeTruthy();
    expect(buttons().find((b) => b.textContent === 'Save').disabled).toBe(true);
  });

  it('read only once the spec is approved, and nothing at all on an old spec', async () => {
    await show(lines(spec({ specApproved: { by: 'Momen', at: '' }, waiting: { kind: 'plan', summary: '' } })));
    expect(page.querySelectorAll('.pkind').length).toBe(3);
    expect(buttons().filter((b) => b.className === 'kindbtn')).toHaveLength(0);
    expect(K.kindsOpen(spec({ live: true }))).toBe(false);
    expect(K.hasKinds({ criteria: criteria.map(({ proof: _p, ...c }) => c) })).toBe(false);
  });
});

describe('the Proof tab and the chat card', () => {
  const proof = [
    { criterion: 'I see Paid and my receipt number', before: 'a.png', after: 'b.png', beforeLabel: 'Before', afterLabel: 'After', kind: 'screen', shows: 'met' },
    { criterion: 'The booking is saved as paid', before: 'ma-21-after-rows-1.rows.json', after: 'ma-21-after-rows-1.rows.json', beforeLabel: 'New screen', afterLabel: 'After', kind: 'data', shows: 'met' },
    { criterion: 'A booking not paid in 15 minutes is freed', before: 'ma-21-test-3.test.json', after: 'ma-21-test-3.test.json', beforeLabel: 'Test', afterLabel: 'Test', kind: 'test', shows: 'met', test: { name: 'frees an unpaid slot', file: 'tests/booking.test.ts', steps: ['Makes a booking at 10:00 and does not pay', 'Moves the clock to 10:16'], before: 'failed', after: 'passed', seconds: 0.4 } },
    { criterion: 'Card numbers are never saved', before: 'ma-21-none-4.none.json', after: 'ma-21-none-4.none.json', beforeLabel: 'Not on a screen', afterLabel: 'Not on a screen', kind: 'none', shows: 'met', checked: 'The Reviewer checked the code and the tables: only the last 4 digits are kept.', note: 'Nothing to show.' },
  ];
  const rows = { table: 'bookings', columns: ['id', 'status', 'paid_at'], key: 'id', before: { rows: [{ id: '1042', status: 'waiting', paid_at: '–' }] }, after: { rows: [{ id: '1042', status: 'paid', paid_at: '10:31:07' }, { id: '1043', status: 'waiting', paid_at: '–' }] }, changes: { changed: [{ key: '1042', columns: ['status', 'paid_at'] }], added: ['1043'], removed: [] } };

  it('one block per line, by its kind: pictures, rows with the changed cells, the test before and after, the check', async () => {
    files['ma-21-after-rows-1.rows.json'] = rows;
    await show(() => h(KindBlocks, { t: { ...spec({ stage: 'review', waiting: { kind: 'proof', summary: '' } }), proof } }));
    const text = page.body.textContent;
    expect(page.querySelectorAll('.kindgrid .pf').length).toBe(4);
    expect(text).toContain('1 row changed, 1 row added');
    expect([...page.querySelectorAll('td.ch')].map((x: any) => x.textContent)).toEqual(['paid', '10:31:07']);
    expect(page.querySelector('tr.new')?.textContent).toContain('1043');
    expect(text).toContain('Moves the clock to 10:16');
    expect(text).toContain('It failed before the change');
    expect(text).toContain('and passes now');
    expect(text).toContain('only the last 4 digits are kept');
    expect(page.querySelectorAll('.kindgrid img').length).toBe(2);
  });

  it("the chat card shows each line's kind and a short form of its proof", async () => {
    await show(() => h(Body, { t: { ...spec({ waiting: { kind: 'proof', summary: '' } }), proof }, kind: 'proof' }));
    const text = page.body.textContent;
    expect(text).toContain('Failed before the change, passes now · 0.4 s');
    expect(text).toContain('Rows before and after');
    expect(text).toContain('Reviewer: The Reviewer checked the code and the tables: only the last 4 digits are kept.');
    expect(page.querySelectorAll('.shortproof .pkind').length).toBe(4);
    // Only real pictures in the card's strip.
    expect(page.querySelectorAll('.shots img').length).toBe(1);
  });

  it('the spec card has each line with its kind', async () => {
    await show(() => h(Body, { t: spec(), kind: 'spec' }));
    expect([...page.querySelectorAll('.pkind')].map((x: any) => x.textContent)).toEqual(['Screen', 'Data', 'Checked by the Reviewer']);
  });
});

describe('a Test line that stays as it is', () => {
  const kept = [criteria[0], { ...criteria[1], proof: { kind: 'test', keeps: true } }, criteria[2]];
  const keepRow = { criterion: 'Paid bookings stay as they are', before: 'ma-21-test-2.test.json', after: 'ma-21-test-2.test.json', beforeLabel: 'Test', afterLabel: 'Test', kind: 'test', shows: 'met', test: { name: 'keeps a paid slot', file: 'tests/booking.test.ts', steps: ['Pays for a booking', 'The slot stays taken'], before: 'passed', after: 'passed', seconds: 0.3, keeps: true } };

  it('the chip says so, and the menu turns it off with one call and shows its command', async () => {
    await show(lines(spec({ criteria: kept })));
    expect([...page.querySelectorAll('.pkind')].map((x: any) => x.textContent)).toContain('Test · stays as it is');
    await click(buttons().find((b) => b.getAttribute('aria-label')?.includes('"done when" 2')));
    const box = page.querySelector('.kindkeeps input') as any;
    expect(box.checked).toBe(true);
    expect(page.body.textContent).toContain('its test passes before and after');
    // The command is a small >_ chip (#27): it carries the command, shown when pointed at and copied when pressed.
    expect(page.querySelector('.kindmenu .mcmd .term')?.getAttribute('aria-label')).toContain('squad prove MA-21 2 test --keeps');
    await click(box);
    expect(sent).toEqual([{ url: '/p/mawid/api/v1/tickets/MA-21/prove', body: { line: 2, kind: 'test', keeps: false } }]);
  });

  it('only a Test line offers it', async () => {
    await show(lines(spec()));
    await click(buttons().find((b) => b.getAttribute('aria-label')?.includes('"done when" 2')));
    expect(page.querySelector('.kindkeeps')).toBeNull();
  });

  it('the Proof tab and the card say it passes before and after', async () => {
    await show(() => h(KindBlocks, { t: { ...spec({ stage: 'review', waiting: { kind: 'proof', summary: '' } }), proof: [keepRow] } }));
    expect(page.body.textContent).toContain('Stays as it is: passes before and after');
    expect(page.body.textContent).not.toContain('It passed before the change too');
    expect(page.querySelector('.pkind')?.textContent).toBe('Test · stays as it is');
    await act(async () => root.unmount());
    root = createRoot(page.getElementById('root'));
    await show(() => h(Body, { t: { ...spec({ waiting: { kind: 'proof', summary: '' } }), proof: [keepRow] }, kind: 'proof' }));
    expect(page.body.textContent).toContain('Stays as it is: passes before and after · 0.3 s');
  });

  it('the spec card shows it on the line', async () => {
    await show(() => h(Body, { t: spec({ criteria: kept }), kind: 'spec' }));
    expect([...page.querySelectorAll('.pkind')].map((x: any) => x.textContent)).toEqual(['Screen', 'Test · stays as it is', 'Checked by the Reviewer']);
  });

  it('the short words when it fails on main, and the command', () => {
    const row = { ...keepRow, test: { ...keepRow.test, before: 'failed' } };
    expect(K.shortProof(row, 'test')).toBe('Fails on main: it did not work before');
    expect(K.proveCommand('MA-21', 2, 'test', undefined, false)).toBe('squad prove MA-21 2 test --no-keeps');
    expect(K.proveCommand('MA-21', 2, 'data', undefined, true)).toBe('squad prove MA-21 2 data');
  });
});

describe('the short words for a test', () => {
  it('never says the test passes on main when its run there told nothing', () => {
    const row = (before: string, after: string) => ({ criterion: 'x', before: 'a', after: 'a', beforeLabel: '', afterLabel: '', kind: 'test', test: { name: 'n', file: 'f', steps: [], before, after } });
    expect(K.shortProof(row('unknown', 'passed'), 'test')).toBe('Could not run on the old code');
    expect(K.shortProof(row('passed', 'passed'), 'test')).toBe('The test passes on main too');
    expect(K.shortProof(row('failed', 'unknown'), 'test')).toBe('Could not run the test');
    expect(K.shortProof(row('failed', 'passed'), 'test')).toBe('Failed before the change, passes now');
  });
});
