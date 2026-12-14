import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import { Hono } from 'hono';
import type { RunOptions, RunResult } from '../src/modules/claude/direct.js';

// The Studio is on in these tests: they are about the Studio itself. Its off switch is tested in test/studio-switch.test.ts.
vi.mock('../src/board/studio-switch.js', async (real) => ({ ...(await real<object>()), studioOn: () => true }));

/**
 * US-61 Drop screen approval: "Use this one" is the only pick (AB-186). A screen approved before this change is read
 * as its pick, at the version it was approved at, and its files stay exactly as they were until its next change, which
 * saves a plain pick (AB-186.1). No screen is locked: the AI Designer changes any screen as a new version, and an older
 * one is picked again with "Use this one". The ticket's design card lists every screen with a drawing at its version
 * in use, and the PDF offers every option of every screen. The old approve and reopen, from the board and the
 * terminal, say that approval is no longer part of the Studio and save nothing. Claude Code itself never starts: its
 * direct run is replaced.
 */

const calls: RunOptions[] = [];
const answers: unknown[] = [];
vi.mock('../src/modules/claude/direct.js', async (orig) => ({
  ...(await orig<typeof import('../src/modules/claude/direct.js')>()),
  runClaude: async (opts: RunOptions): Promise<RunResult> => {
    calls.push(opts);
    return { ok: true, text: '', structured: answers.shift(), sessionId: opts.resume ?? 'session-1' } as RunResult;
  },
}));

const { boardPaths, readMeta, updateTicket, writeMeta } = await import('../src/board/store.js');
const { seedDemoBoard } = await import('../src/board/demo.js');
const studio = await import('../src/board/studio.js');
const actions = await import('../src/board/studio-actions.js');
const { screenFile } = await import('../src/board/studio-paths.js');
const { readConversation } = await import('../src/board/studio-chats.js');
const { createTicket } = await import('../src/board/actions/new-ticket.js');
const { designAskDue, waitForDesign } = await import('../src/board/design-ask.js');
const designs = await import('../src/board/ticket-designs.js');
const { sendChatMessage } = await import('../src/engine/studio-chat.js');
const { demoSort } = await import('../src/engine/studio-chat-demo.js');
const { CHAT_WORDS } = await import('../src/engine/studio-chat-words.js');
const { mountStudioApi } = await import('../src/console/api/studio.js');
const { mountTicketDesignsApi } = await import('../src/console/api/ticket-designs.js');
const { buildPaths, chooseProject } = await import('../src/core/paths.js');
const { chatJobsDone } = await import('../src/engine/studio-chat-runs.js');
const cli = await import('../src/commands/studio.js');

const GONE = "Approval is no longer part of the Studio. Pick a screen's option with Use this one.";

let tmp: string;
let bp: ReturnType<typeof boardPaths>;
let app: Hono;
const place = async () => () => undefined;
const BOTH = ['desktop', 'mobile'];
const page = (words: string) => `<!doctype html><html><body><h1>${words}</h1><button>Book visit</button></body></html>`;
const pages = (words: string) => ({ desktop: page(`${words}, wide`), mobile: page(`${words}, small`) });
const AT = '2026-11-20T09:30:00.000Z';

/**
 * "Booking" as saved before US-61: Form drawn as Options A, B and C of one ask (v1, v2, v3), approved at v2 by Sara, and
 * Confirmation drawn once (v1). Form's screen.yaml is written the way the old Approve screen wrote it.
 */
function booking(chosen = 2) {
  const made = actions.createSketch(bp, { name: 'Booking', frames: BOTH, screens: [{ name: 'Form' }, { name: 'Confirmation' }] });
  let s = studio.saveAskVariants(
    bp,
    'booking',
    { id: 'ask-1', words: 'Draw 3 variants of Form' },
    [
      {
        id: 'form',
        name: 'Form',
        variants: [
          { letter: 'A', name: 'One page', idea: 'All on one page.', frames: pages('Form A') },
          { letter: 'B', name: 'Step by step', idea: 'One question at a time.', frames: pages('Form B') },
          { letter: 'C', name: 'Short', idea: 'Only the must-haves.', frames: pages('Form C') },
        ],
      },
    ],
    made.stamp,
  ).sketch;
  s = studio.saveDrawnScreens(bp, 'booking', [{ id: 'confirmation', name: 'Confirmation', frames: pages('Done v1') }], s.stamp).sketch;
  const file = screenFile(bp, 'booking', 'form');
  const was = yaml.load(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  fs.writeFileSync(file, yaml.dump({ ...was, status: 'approved', chosen, approved: { version: 2, at: AT, by: 'Sara' }, edited: { at: AT, by: 'Sara' } }));
  return actions.getSketch(bp, 'booking');
}

const form = () => actions.getSketch(bp, 'booking').screens.find((s) => s.id === 'form')!;
const formYaml = () => yaml.load(fs.readFileSync(screenFile(bp, 'booking', 'form'), 'utf8')) as Record<string, unknown>;
const lines = () => readConversation(bp, { kind: 'sketch', id: 'booking' }, 'main').messages.map((m) => m.text);
const send = (text: string) => sendChatMessage(bp, { owner: { kind: 'sketch', id: 'booking' }, chat: 'main', text, lookingAt: { screen: 'form', frame: 'desktop' } }, { place });
const call = (p: string, method = 'GET', body?: unknown) => app.request(p, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** Every file in the project's Studio folder, with its bytes. */
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, rel: string) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name), `${rel}/${e.name}`);
      else out[`${rel}/${e.name}`] = fs.readFileSync(path.join(d, e.name), 'utf8');
    }
  };
  walk(bp.studioDir, 'studio');
  return out;
}

beforeEach(() => {
  calls.length = 0;
  answers.length = 0;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-pick-only-')));
  vi.stubEnv('SQUAD_KIT_HOME', path.join(tmp, 'home'));
  bp = boardPaths(path.join(tmp, '.squad'));
  seedDemoBoard(bp, { speed: 50, studio: false });
  writeMeta(bp, { ...readMeta(bp), engine: 'live', runner: 'direct', quality: 'thrifty', user: { ...(readMeta(bp).user ?? {}), name: 'Alaa' } } as never);
  app = new Hono();
  mountStudioApi(app, { paths: buildPaths(tmp) });
  mountTicketDesignsApi(app, { paths: buildPaths(tmp) });
});

afterEach(async () => {
  await chatJobsDone();
  vi.unstubAllEnvs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('done when 1: an approved Form opens as a plain pick, with no approval anywhere', () => {
  it('the store, the board read, the sketch card and the terminal list carry no approval, no lock and no count', async () => {
    booking();
    const was = snapshot();
    expect(form()).toMatchObject({ status: 'draft', chosen: 2 });
    expect(form()).not.toHaveProperty('approved');
    const read = (await (await call('/api/v1/studio/sketches/booking')).json()) as { screens: Record<string, unknown>[] };
    expect(read.screens.find((x) => x.id === 'form')).toMatchObject({ status: 'draft', chosen: 2 });
    expect(read.screens.every((x) => !('approved' in x))).toBe(true);
    const card = actions.sketchList(bp).find((c) => c.id === 'booking')!.card;
    expect(card).toEqual({ cover: expect.anything(), screens: 2, designSystem: null, edited: expect.anything() });
    const list = (await (await call('/api/v1/studio/sketches')).json()) as { sketches: { card: Record<string, unknown> }[] };
    expect(list.sketches.every((s) => !('approved' in s.card))).toBe(true);
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      cli.studioSketchList(bp);
      expect(out.mock.calls.map((c) => String(c[0])).join('')).not.toMatch(/approved/i);
    } finally {
      out.mockRestore();
    }
    // Opening wrote nothing: the old file is as it was.
    expect(snapshot()).toEqual(was);
  });

  it('the approved version wins over an older pick on the same file; a hand-broken mark falls back to the pick', () => {
    booking(3);
    expect(form().chosen).toBe(2);
    const file = screenFile(bp, 'booking', 'form');
    fs.writeFileSync(file, yaml.dump({ ...formYaml(), approved: { version: 'two' } }));
    expect(form()).toMatchObject({ status: 'draft', chosen: 3 });
    // A mark left on a file that does not say "approved" is not read either.
    fs.writeFileSync(file, yaml.dump({ ...formYaml(), status: 'ready', chosen: 1, approved: { version: 2, at: AT } }));
    expect(form()).toMatchObject({ status: 'ready', chosen: 1 });
  });

  it('a screen can no longer be marked "approved" by a save', () => {
    const s = booking();
    expect(() => actions.changeScreen(bp, 'booking', 'confirmation', { status: 'approved' as never }, s.stamp)).toThrow();
  });
});

describe('done when 2: the AI Designer changes Form to v4, and "Use this one" picks v2 again', () => {
  it('saves v4 without being refused, keeps v2 and v3, and v2 is in use everywhere after the pick', async () => {
    booking();
    answers.push(
      { kind: 'change', reply: 'I will make the button bigger.', screens: [{ id: 'form', name: 'Form', change: 'Bigger button' }] },
      { screens: [{ name: 'Form', frames: [{ frame: 'desktop', html: page('Form v4, wide') }, { frame: 'mobile', html: page('Form v4, small') }] }], note: 'Bigger.' },
    );
    const r = await send('Make the Form button bigger');
    expect(r.reply).toMatchObject({ kind: 'changed', saved: [{ screen: 'form', name: 'Form', version: 4 }] });
    expect(r.reply.text).not.toMatch(/approv|reopen/i);
    // The Designer was told nothing of a lock, and matched the other screen's drawing in use.
    expect(calls[0]!.prompt).toContain('- Form (id form): desktop:');
    expect(calls.map((c) => c.prompt).join('\n')).not.toMatch(/approved|Reopen|locked/);
    expect(calls[1]!.prompt).toContain('The drawing each other screen of the sketch uses now');
    expect(form()).toMatchObject({ status: 'draft', chosen: 4 });
    expect(form().variants.map((v) => v.version)).toEqual([1, 2, 3, 4]);
    // The change saved Form as a plain pick: no approval on its file any more.
    expect(formYaml()).toMatchObject({ status: 'draft', chosen: 4 });
    expect(formYaml()).not.toHaveProperty('approved');

    const picked = actions.pickScreenVariant(bp, 'booking', 'form', 2, actions.getSketch(bp, 'booking').stamp, { chat: 'main' });
    expect(picked.picked).toMatchObject({ screen: 'form', version: 2, letter: 'B' });
    expect(form().chosen).toBe(2);
    expect(form().variants.find((v) => v.version === 2)!.frames.desktop).toBe(page('Form B, wide'));
    expect(lines().at(-1)).toBe('You picked Variant B · Step by step');
    // In use everywhere: the card, the prototype, the PDF and the design card.
    const s = studio.readSketch(bp, 'booking')!;
    expect(studio.prototypeMap(s, studio.readPrototypeFile(bp, 'booking')).screens.find((x) => x.id === 'form')!.version).toBe(2);
    expect(studio.exportPlan(s, { screens: ['form'], frames: ['desktop'] }).pages.map((p) => p.version)).toEqual([2]);
    expect(designs.studioScreens(bp).find((x) => x.screen === 'form')!.version).toBe(2);
  });

  it('every store change goes through on a screen approved before: a pick, a delete, a new drawing and a new status', () => {
    let s = booking();
    s = actions.pickScreenVariant(bp, 'booking', 'form', 1, s.stamp).sketch;
    expect(form().chosen).toBe(1);
    s = actions.getSketch(bp, studio.addVariant(bp, 'booking', 'form', { frames: pages('Form v4'), choose: true }, s.stamp).id);
    s = actions.changeScreen(bp, 'booking', 'form', { status: 'ready' }, s.stamp);
    expect(form()).toMatchObject({ status: 'ready', chosen: 4 });
    actions.deleteScreen(bp, 'booking', 'form', s.stamp);
    expect(actions.getSketch(bp, 'booking').screens.map((x) => x.id)).toEqual(['confirmation']);
  });

  it('asking the chat to approve, reopen or lock gets the plain answer and saves nothing, in the sample chat too', async () => {
    booking();
    const was = snapshot();
    answers.push({ kind: 'unavailable', action: 'approve-screen', reply: 'I cannot approve from here.' });
    const r = await send('Approve the Form screen');
    expect(r.reply).toMatchObject({ kind: 'unavailable', text: GONE });
    expect(snapshot()).toEqual(was);
    expect(demoSort('Approve the Form screen', 'English', undefined, [{ id: 'form', name: 'Form' }])).toMatchObject({ kind: 'unavailable', action: 'approve-screen', reply: GONE });
    expect(demoSort('Reopen Form', 'English', undefined, [{ id: 'form', name: 'Form' }])).toMatchObject({ kind: 'unavailable', reply: GONE });
    expect(demoSort('اعتمد شاشة النموذج', 'Arabic', undefined, [{ id: 'form', name: 'Form' }])).toMatchObject({ kind: 'unavailable', reply: CHAT_WORDS.Arabic.approvalGone });
  });
});

describe('done when 3: the design card lists every drawn screen at its version in use; older picks stay', () => {
  it('with no screen approved, the card shows and lists every drawn screen as "Sketch / Screen", and not an undrawn one', async () => {
    let s = booking();
    // A plain pick on Form now, and a new screen with no drawing.
    s = actions.pickScreenVariant(bp, 'booking', 'form', 3, s.stamp).sketch;
    actions.addScreen(bp, 'booking', { name: 'Payment' }, s.stamp);
    const t = createTicket(bp, { title: 'Book a visit', ask: 'People book a visit online.' });
    expect(designAskDue(bp, t)).toBe(true);
    const waiting = updateTicket(bp, t.id, (x) => void waitForDesign(bp, x, 'read'));
    expect(waiting.waiting).toMatchObject({ kind: 'design', summary: 'Does this ticket follow a design from the Studio?' });
    const r = (await (await call(`/api/v1/tickets/${t.id}/designs/screens`)).json()) as { screens: { name: string; version: number; picked: boolean }[] };
    expect(r.screens.map((x) => [x.name, x.version])).toEqual([
      ['Booking / Form', 3],
      ['Booking / Confirmation', 1],
    ]);
    // The old address is gone.
    expect((await call(`/api/v1/tickets/${t.id}/designs/approved`)).status).toBe(404);
    // A pick copies the version in use.
    const done = await call(`/api/v1/tickets/${t.id}/designs/answer`, 'POST', { picks: [{ sketch: 'booking', screen: 'form' }] });
    expect(done.status).toBe(200);
    expect(((await done.json()) as { designs: { name: string; version: number }[] }).designs).toMatchObject([{ name: 'Booking / Form', version: 3 }]);
  });

  it('an older ticket that picked Booking / Form keeps its screen and version after the Studio changes', () => {
    const s = booking();
    const older = createTicket(bp, { title: 'Older ticket', ask: 'Booking.' });
    // Picked before US-61, at Form's approved version 2.
    designs.addTicketDesigns(bp, older.id, [{ sketch: 'booking', screen: 'form' }]);
    const dir = designs.designDir(bp, older.id, 'booking', 'form', 2);
    const copy = fs.readFileSync(path.join(dir, 'desktop.html'), 'utf8');
    actions.pickScreenVariant(bp, 'booking', 'form', 3, s.stamp);
    const t = updateTicket(bp, older.id, () => undefined);
    expect(t.designs).toMatchObject([{ sketch: 'booking', screen: 'form', name: 'Booking / Form', version: 2 }]);
    expect(fs.readFileSync(path.join(dir, 'desktop.html'), 'utf8')).toBe(copy);
    expect(copy).toBe(page('Form B, wide'));
    // It is not asked again.
    expect(designAskDue(bp, t)).toBe(false);
  });

  it('a screen with no drawing is refused when picked by hand', () => {
    const s = booking();
    actions.addScreen(bp, 'booking', { name: 'Payment' }, s.stamp);
    const t = createTicket(bp, { title: 'Pay', ask: 'Pay.' });
    expect(() => designs.addTicketDesigns(bp, t.id, [{ sketch: 'booking', screen: 'payment' }])).toThrow('Booking / Payment has no drawing yet, so it cannot be built. Draw it in the Studio first.');
  });
});

describe('done when 4: the PDF shows Form at v2, and every option with "all variants"; Form\'s files stay as they were', () => {
  it('as it is: Form at v2; with every option: Form\'s A, B and C pages, like any other screen', async () => {
    booking();
    const was = snapshot();
    const s = studio.readSketch(bp, 'booking')!;
    const plain = studio.exportPlan(s, { screens: ['form', 'confirmation'], frames: ['desktop'] });
    expect(plain.pages.map((p) => [p.screen, p.version, p.option?.letter])).toEqual([
      ['form', 2, undefined],
      ['confirmation', 1, undefined],
    ]);
    expect(plain.pages[0]!.html).toBe(page('Form B, wide'));
    const all = studio.exportPlan(s, { screens: ['form', 'confirmation'], frames: ['desktop'], allVariants: true });
    expect(all.pages.map((p) => [p.screen, p.version, p.option?.letter])).toEqual([
      ['form', 1, 'A'],
      ['form', 2, 'B'],
      ['form', 3, 'C'],
      ['confirmation', 1, undefined],
    ]);
    expect(all.screens.find((x) => x.id === 'form')).toEqual({ id: 'form', name: 'Form', firstPage: 1, options: 3 });
    // The Studio's view and every read leave Form's files byte for byte as they were.
    await call('/api/v1/studio/sketches/booking');
    await call('/api/v1/studio/sketches/booking/prototype');
    actions.sketchList(bp);
    designs.studioScreens(bp);
    expect(snapshot()).toEqual(was);
    expect(formYaml()).toMatchObject({ status: 'approved', chosen: 2, approved: { version: 2, by: 'Sara' } });
  });
});

describe('done when 5: the old approve and reopen answer that approval is gone, and save nothing', () => {
  it('the board addresses answer 410 with the plain words', async () => {
    const s = booking();
    const was = snapshot();
    for (const what of ['approve', 'reopen']) {
      const res = await call(`/api/v1/studio/sketches/booking/screens/form/${what}`, 'POST', { stamp: s.stamp, chat: 'main' });
      expect(res.status).toBe(410);
      expect(await res.json()).toEqual({ error: GONE, approvalGone: true });
    }
    expect(snapshot()).toEqual(was);
    expect(lines()).toEqual([]);
  });

  it('the whole project API answers the same, with a stale stamp, the right stamp, no stamp or no body at all', async () => {
    const s = booking();
    const { mountApi } = await import('../src/console/api/index.js');
    const project = new Hono();
    mountApi(project, { paths: buildPaths(tmp) });
    const was = snapshot();
    const bodies: (unknown | undefined)[] = [{ stamp: 'x' }, { stamp: s.stamp, chat: 'main' }, {}, undefined];
    for (const what of ['approve', 'reopen']) {
      for (const screen of ['form', 'Form']) {
        for (const body of bodies) {
          const res = await project.request(`/api/v1/studio/sketches/booking/screens/${screen}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
          expect(res.status).toBe(410);
          expect(await res.json()).toEqual({ error: GONE, approvalGone: true });
        }
      }
    }
    // Nothing was saved: not Form's old file, not a chat line.
    expect(snapshot()).toEqual(was);
    expect(formYaml()).toMatchObject({ status: 'approved', approved: { version: 2 } });
    expect(lines()).toEqual([]);
  });

  it('the old commands say so too, with any words after them, and save nothing', async () => {
    booking();
    const was = snapshot();
    expect(() => cli.studioApprovalGone()).toThrow(GONE);
    const sketch = cli.studioCommand().commands.find((c) => c.name() === 'sketch')!;
    const screen = sketch.commands.find((c) => c.name() === 'screen')!;
    expect(screen.commands.map((c) => c.name())).toEqual(expect.arrayContaining(['add', 'delete', 'approve', 'reopen']));
    expect(screen.description()).not.toMatch(/approve|reopen/);
    // The commands run on this test's own board with the Studio on, not on whatever board the folder they run in has.
    writeMeta(bp, { ...readMeta(bp), studio: true });
    chooseProject(tmp);
    const errors: string[] = [];
    const err = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errors.push(a.join(' ')));
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((s: string | Uint8Array) => (errors.push(String(s)), true));
    try {
      for (const what of ['approve', 'reopen']) {
        await screen.parseAsync([what, 'Booking', 'Form', '--yes'], { from: 'user' }).catch(() => undefined);
      }
    } finally {
      err.mockRestore();
      exit.mockRestore();
      stderr.mockRestore();
      chooseProject(null);
    }
    expect(errors.join('\n')).toContain(GONE);
    expect(snapshot()).toEqual(was);
  });
});
