import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';

/**
 * "How it will look" with the real page beside the mockup (BUG-5), real React in a jsdom page: with the design's
 * "before" picture a switch shows After and Before, After (the mockup) first; Before shows only the picture of the screen
 * the mockup draws. With no such picture there is no switch and the mockup shows alone.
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

beforeEach(() => {
  globals();
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
  dom.window.localStorage.setItem('squad.console.token', 'a'.repeat(64));
  page.body.innerHTML = '<div id="root"></div>';
  root = createRoot(page.getElementById('root'));
});

afterEach(async () => {
  await act(async () => root.unmount());
  dom.window.localStorage.clear();
});

const MOCKUP = '/home/p/.squad/tickets/SK-161/mockup.html';

const ticket = (more: object = {}) => ({
  id: 'SK-161',
  title: 'Status filter',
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
  story: 'As a clerk, I want to filter the case list by status.',
  criteria: [
    { given: 'the case list', when: 'I pick Open', then: 'I see only open cases' },
    { given: 'the hearings page', when: 'it opens', then: 'it shows today' },
  ],
  specApproved: { by: 'Momen', at: '2026-12-01T10:00:00.000Z' },
  steps: [{ title: 'Add the filter', status: 'todo' }],
  work: { steps: 1, tests: 1, screens: 2 },
  mockup: MOCKUP,
  // Two "before" pictures were taken; the mockup draws the first one.
  proof: [
    { criterion: 'Given the case list, when I pick Open, then I see only open cases', before: 'sk-161-before-1.png', after: '', beforeLabel: 'Before', afterLabel: 'After' },
    { criterion: 'Given the hearings page, when it opens, then it shows today', before: 'sk-161-before-2.png', after: '', beforeLabel: 'Before', afterLabel: 'After' },
  ],
  ...more,
});

async function show(t: object) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(['mockup-link', 'SK-161', MOCKUP], { url: '/mockup/SK-161?path=x&k=y' });
  await act(async () => root.render(h(QueryClientProvider, { client }, h(PrefsProvider, null, h(PlanPanel, { t })))));
}

const switchOf = () => page.querySelector('.mockswitch [role="group"]') as any;
const choice = (name: string) => [...(switchOf()?.querySelectorAll('button') ?? [])].find((b: any) => b.textContent.trim() === name) as any;
const press = (b: any) => act(async () => b.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
const shown = (el: any) => Boolean(el) && !el.closest('[hidden]');

describe('"How it will look" with the real page', () => {
  it('opens on After: the mockup shows and the picture does not', async () => {
    await show(ticket({ mockupBefore: 'sk-161-before-1.png' }));
    expect(switchOf().classList.contains('seg')).toBe(true);
    expect([...switchOf().querySelectorAll('button')].map((b: any) => b.textContent.trim())).toEqual(['After', 'Before']);
    expect(choice('After').getAttribute('aria-pressed')).toBe('true');
    expect(choice('Before').getAttribute('aria-pressed')).toBe('false');
    expect(shown(page.querySelector('iframe.mockframe'))).toBe(true);
    expect(page.querySelector('.mockbefore')).toBeNull();
  });

  it('Before shows only the picture of the screen the mockup draws, and After brings the mockup back', async () => {
    await show(ticket({ mockupBefore: 'sk-161-before-1.png' }));
    await press(choice('Before'));
    expect(choice('Before').getAttribute('aria-pressed')).toBe('true');
    expect(choice('After').getAttribute('aria-pressed')).toBe('false');
    const imgs = [...page.querySelectorAll('.mockswitch img')] as any[];
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute('src')).toContain('/api/v1/proof/sk-161-before-1.png');
    expect(page.querySelector('.mockswitch')!.innerHTML).not.toContain('sk-161-before-2.png');
    expect(imgs[0].getAttribute('alt')).toBe('The page as it is now, before SK-161');
    // The mockup waits, hidden, with its pins, for After.
    expect(shown(page.querySelector('iframe.mockframe'))).toBe(false);

    await press(choice('After'));
    expect(page.querySelector('.mockbefore')).toBeNull();
    expect(shown(page.querySelector('iframe.mockframe'))).toBe(true);
  });

  it('the switch is real buttons, so the keyboard reaches it', async () => {
    await show(ticket({ mockupBefore: 'sk-161-before-1.png' }));
    for (const b of switchOf().querySelectorAll('button')) expect((b as any).getAttribute('type')).toBe('button');
    expect(switchOf().getAttribute('aria-label')).toBeTruthy();
  });

  it('with no picture of the screen there is no switch: the mockup shows alone', async () => {
    await show(ticket({ proof: undefined }));
    expect(page.querySelector('.mockswitch')).toBeNull();
    expect([...page.querySelectorAll('button')].some((b: any) => b.textContent.trim() === 'Before')).toBe(false);
    expect(shown(page.querySelector('iframe.mockframe'))).toBe(true);
    expect(page.querySelector('.mockbefore')).toBeNull();
  });

  it('pins stay on After: Comment sits on the mockup, not on the picture', async () => {
    await show(ticket({ mockupBefore: 'sk-161-before-1.png' }));
    await press(choice('Before'));
    expect(page.querySelector('.mockbefore button')).toBeNull();
    const comment = [...page.querySelectorAll('button')].find((b: any) => b.textContent.trim() === 'Comment') as any;
    expect(comment.closest('.mockup')).not.toBeNull();
  });
});
