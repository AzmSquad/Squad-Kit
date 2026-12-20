import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RunOptions, RunResult } from '../src/modules/claude/direct.js';

/**
 * US-63 Renaming a sketch doesn't block the AI Designer's drawing (AB-188.1): when the one save at the end finds the
 * sketch changed, each screen just drawn is judged on its own, on its drawings and its pick only. A renamed sketch, an
 * empty screen added, another screen deleted, or the drawn screen renamed, saves by itself. A new drawing or a pick of
 * the drawn screen keeps it "Not saved" with "Save them anyway". A deleted screen's drawing is dropped, with its reason
 * and no button. Claude Code itself never starts here.
 */

type Answer = unknown | ((opts: RunOptions) => Promise<RunResult>);
const answers: Answer[] = [];
vi.mock('../src/modules/claude/direct.js', async (orig) => ({
  ...(await orig<typeof import('../src/modules/claude/direct.js')>()),
  runClaude: async (opts: RunOptions): Promise<RunResult> => {
    const next = answers.shift();
    if (typeof next === 'function') return (next as (o: RunOptions) => Promise<RunResult>)(opts);
    return { ok: true, text: '', structured: next, sessionId: opts.resume ?? 'session-1' } as RunResult;
  },
}));

const { boardPaths, readMeta, writeMeta } = await import('../src/board/store.js');
const { seedDemoBoard } = await import('../src/board/demo.js');
const studio = await import('../src/board/studio.js');
const actions = await import('../src/board/studio-actions.js');
const { readConversation } = await import('../src/board/studio-chats.js');
const { screenFile } = await import('../src/board/studio-paths.js');
const { readUnsaved, screenStampsOf, sortDrawnScreens } = await import('../src/board/studio-unsaved.js');
const { sendChatMessage } = await import('../src/engine/studio-chat.js');
const { saveUnsaved } = await import('../src/engine/studio-chat-save.js');
const { CHAT_WORDS } = await import('../src/engine/studio-chat-words.js');
const { chatJobsDone } = await import('../src/engine/studio-chat-runs.js');

let tmp: string;
let bp: ReturnType<typeof boardPaths>;
const BOTH = ['desktop', 'mobile'];
const OWNER = { kind: 'sketch' as const, id: 'booking' };
const page = (words: string) => `<!doctype html><html><head><style>body{font-family:Inter,sans-serif;color:#0f172a}</style></head><body><h1>${words}</h1><button>Book</button></body></html>`;
const both = (words: string) => ({ desktop: page(words), mobile: page(`${words}, small`) });
/** The Designer's drawing of one screen, as its answer brings it. */
const drawing = (name: string, words: string) => ({ screens: [{ name, frames: [{ frame: 'desktop', html: page(words) }, { frame: 'mobile', html: page(`${words}, small`) }] }], note: '' });
const change = (...screens: { id: string; name: string }[]) => ({ kind: 'change', reply: 'I will change it.', screens: screens.map((s) => ({ ...s, change: 'Make it calmer' })) });
const variant = (name: string) => ({ screens: [{ name: 'Form', frames: [{ frame: 'desktop', html: page(`${name}, wide`) }, { frame: 'mobile', html: page(`${name}, small`) }] }], note: '', variantName: name, idea: `${name} idea.` });
const askFor = (n: number) => ({ kind: 'change', reply: 'I will draw the variants.', variants: n, screens: [{ id: 'form', name: 'Form', change: 'Draw variants of it' }] });
/** An answer given after `before` runs, as if the teammate did it while the Designer drew. */
const after = (before: () => void, value: unknown) => async (opts: RunOptions): Promise<RunResult> => {
  before();
  return { ok: true, text: '', structured: value, sessionId: opts.resume ?? 'session-1' } as RunResult;
};
const noPlace = async () => () => undefined;

/** "Booking" with Form, Summary and Login, each drawn once (v1 in use). */
function booking() {
  actions.createDesignSystem(bp, { name: 'Patient app', tokens: { colors: { primary: '#1f6fb2', ink: '#0f172a' } } });
  const s = actions.createSketch(bp, { name: 'Booking', designSystem: { id: 'patient-app' }, frames: BOTH, screens: [{ name: 'Form' }, { name: 'Summary' }, { name: 'Login' }] });
  studio.saveDrawnScreens(bp, 'booking', ['Form', 'Summary', 'Login'].map((n) => ({ id: n.toLowerCase(), name: n, frames: both(n) })), s.stamp);
}
const stampNow = () => studio.readSketch(bp, 'booking')!.stamp;
const screenOf = (id: string) => studio.readSketch(bp, 'booking')!.screens.find((s) => s.id === id);
const teammateDraws = (id: string, name: string) => () => studio.saveDrawnScreens(bp, 'booking', [{ id, name, frames: both(`Teammate ${name}`) }], stampNow());
const send = (text: string) => sendChatMessage(bp, { owner: OWNER, text, lookingAt: { screen: 'form', frame: 'desktop' } }, { place: noPlace });

beforeEach(() => {
  answers.length = 0;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-drawn-')));
  vi.stubEnv('SQUAD_KIT_HOME', path.join(tmp, 'home'));
  bp = boardPaths(path.join(tmp, '.squad'));
  seedDemoBoard(bp, { speed: 50, studio: false });
  writeMeta(bp, { ...readMeta(bp), engine: 'live', runner: 'direct', quality: 'thrifty', user: { ...(readMeta(bp).user ?? {}), name: 'Sara' } } as never);
});
afterEach(async () => {
  await chatJobsDone();
  vi.unstubAllEnvs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('done when 1: a renamed sketch, a new empty screen or another screen deleted does not stop the drawing', () => {
  const teammates: [string, () => void][] = [
    ['renames the sketch to "Booking 2"', () => actions.changeSketch(bp, 'booking', { name: 'Booking 2' }, stampNow())],
    ['adds a new empty screen', () => actions.addScreen(bp, 'booking', {}, stampNow())],
    ['deletes the screen "Login"', () => actions.deleteScreen(bp, 'booking', 'login', stampNow())],
  ];

  it.each(teammates)('a redraw of "Form": someone %s; "Form" saves by itself as v2, with no "Not saved" and no button', async (_what, teammate) => {
    booking();
    answers.push(change({ id: 'form', name: 'Form' }), after(teammate, drawing('Form', 'Calmer form')));
    const r = await send('Make the Form calmer');
    expect(r.reply.kind).toBe('changed');
    expect(r.reply.unsaved).toBeUndefined();
    expect(r.reply.text).not.toMatch(/Not saved|Changed elsewhere|deleted/);
    expect(r.reply.text).toContain(CHAT_WORDS.English.changed('Form v2'));
    expect(r.reply.saved).toEqual([{ screen: 'form', name: 'Form', version: 2 }]);
    expect(screenOf('form')!.chosen).toBe(2);
  });

  it.each(teammates)('variants of "Form": someone %s; the variants save by themselves', async (_what, teammate) => {
    booking();
    answers.push(askFor(2), variant('One page'), after(teammate, variant('Step by step')));
    const r = await send('Draw 2 variants of the Form screen');
    expect(r.reply.kind).toBe('changed');
    expect(r.reply.unsaved).toBeUndefined();
    expect(screenOf('form')!.variants.map((v) => v.letter ?? null)).toEqual([null, 'A', 'B']);
  });

  it('the rename of the sketch and the new empty screen stay as the teammate made them', async () => {
    booking();
    answers.push(
      change({ id: 'form', name: 'Form' }),
      after(() => {
        actions.changeSketch(bp, 'booking', { name: 'Booking 2' }, stampNow());
        actions.addScreen(bp, 'booking', {}, stampNow());
      }, drawing('Form', 'Calmer form')),
    );
    const r = await send('Make the Form calmer');
    expect(r.reply.kind).toBe('changed');
    const s = studio.readSketch(bp, 'booking')!;
    expect(s.name).toBe('Booking 2');
    expect(s.screens.map((x) => x.name)).toEqual(['Form', 'Summary', 'Login', 'New screen']);
  });
});

describe('done when 2: the drawn screen renamed outside the Studio page saves by itself and keeps its new name', () => {
  it('renamed through a store save: saved as the next version, named "Booking form", nothing held back', async () => {
    booking();
    const rename = () => {
      const s = studio.readSketch(bp, 'booking')!;
      studio.saveSketch(bp, { id: 'booking', name: s.name, designSystem: s.designSystem, frames: s.frames, screens: [{ id: 'form', name: 'Booking form' }] }, stampNow());
    };
    answers.push(change({ id: 'form', name: 'Form' }), after(rename, drawing('Form', 'Calmer form')));
    const r = await send('Make the Form calmer');
    expect(r.reply.kind).toBe('changed');
    expect(r.reply.unsaved).toBeUndefined();
    expect(r.reply.saved).toEqual([{ screen: 'form', name: 'Booking form', version: 2 }]);
    expect(screenOf('form')).toMatchObject({ name: 'Booking form', chosen: 2 });
    expect(studio.readSketch(bp, 'booking')!.screens.filter((x) => x.name === 'Form')).toEqual([]);
  });

  it("renamed by a teammate's change that arrives through git (the screen file edited by hand): the same", async () => {
    booking();
    const pull = () => {
      const file = screenFile(bp, 'booking', 'form');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^name: .*$/m, 'name: Booking form'));
    };
    answers.push(change({ id: 'form', name: 'Form' }), after(pull, drawing('Form', 'Calmer form')));
    const r = await send('Make the Form calmer');
    expect(r.reply.kind).toBe('changed');
    expect(r.reply.unsaved).toBeUndefined();
    expect(screenOf('form')).toMatchObject({ name: 'Booking form', chosen: 2 });
  });

  it("a screen's name, order and marks are not part of its drawing stamp; its drawings and pick are", () => {
    booking();
    const seen = screenStampsOf(bp, 'booking');
    const file = screenFile(bp, 'booking', 'form');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^name: .*$/m, 'name: Booking form').replace(/^order: .*$/m, 'order: 9'));
    expect(screenStampsOf(bp, 'booking').form).toBe(seen.form);
    studio.saveDrawnScreens(bp, 'booking', [{ id: 'form', name: 'Form', frames: both('Second') }], stampNow());
    expect(screenStampsOf(bp, 'booking').form).not.toBe(seen.form);
  });
});

describe('done when 3: a new drawing or a pick of the same screen still stops the save, with "Save them anyway"', () => {
  it('a new drawing of "Form" in another tab: "Not saved", kept with the button, as today', async () => {
    booking();
    answers.push(change({ id: 'form', name: 'Form' }), after(teammateDraws('form', 'Form'), drawing('Form', 'Calmer form')));
    const r = await send('Make the Form calmer');
    expect(r.reply.kind).toBe('not-saved');
    expect(r.reply.text).toBe(CHAT_WORDS.English.notSaved(['Form']));
    expect(r.reply.unsaved?.screens).toEqual(['Form']);
    expect(r.reply.saved).toBeUndefined();
    expect(screenOf('form')!.variants.map((v) => v.version)).toEqual([1, 2]);
    expect(readUnsaved(bp, OWNER, r.reply.unsaved!.id)?.screens.map((s) => s.name)).toEqual(['Form']);
  });

  it('another version of "Form" picked with "Use this one": "Not saved", kept with the button', async () => {
    booking();
    studio.saveDrawnScreens(bp, 'booking', [{ id: 'form', name: 'Form', frames: both('Form two') }], stampNow());
    answers.push(change({ id: 'form', name: 'Form' }), after(() => studio.pickVariant(bp, 'booking', 'form', 1, stampNow()), drawing('Form', 'Calmer form')));
    const r = await send('Make the Form calmer');
    expect(r.reply.kind).toBe('not-saved');
    expect(r.reply.unsaved?.screens).toEqual(['Form']);
    expect(screenOf('form')).toMatchObject({ chosen: 1 });
    expect(screenOf('form')!.variants).toHaveLength(2);
  });

  it('variants of "Form" drawn while a teammate draws it too: kept "Not saved"', async () => {
    booking();
    answers.push(askFor(2), variant('One page'), after(teammateDraws('form', 'Form'), variant('Step by step')));
    const r = await send('Draw 2 variants of the Form screen');
    expect(r.reply.kind).toBe('not-saved');
    expect(r.reply.unsaved?.screens).toEqual(['Form']);
  });
});

describe('done when 4: the drawn screen deleted while it is drawn: not saved, no button, and the reply says why', () => {
  it('a redraw: nothing saved, "Form" not made again, the reason plainly, no button and nothing kept', async () => {
    booking();
    answers.push(change({ id: 'form', name: 'Form' }), after(() => actions.deleteScreen(bp, 'booking', 'form', stampNow()), drawing('Form', 'Calmer form')));
    const r = await send('Make the Form calmer');
    expect(r.reply.unsaved).toBeUndefined();
    expect(r.reply.saved).toBeUndefined();
    expect(r.reply.text).toBe(CHAT_WORDS.English.deletedWhileDrawn('Form'));
    expect(r.reply.text).toBe('"Form" was deleted while I drew it, so its drawing was not saved.');
    expect(r.reply.kind).not.toBe('not-saved');
    expect(screenOf('form')).toBeUndefined();
    expect(fs.existsSync(path.dirname(screenFile(bp, 'booking', 'form')))).toBe(false);
    const kept = readConversation(bp, OWNER, 'main').messages.at(-1)!;
    expect(kept.unsaved).toBeUndefined();
  });

  it('variants: the same', async () => {
    booking();
    answers.push(askFor(2), variant('One page'), after(() => actions.deleteScreen(bp, 'booking', 'form', stampNow()), variant('Step by step')));
    const r = await send('Draw 2 variants of the Form screen');
    expect(r.reply.unsaved).toBeUndefined();
    expect(r.reply.text).toBe(CHAT_WORDS.English.deletedWhileDrawn('Form'));
    expect(screenOf('form')).toBeUndefined();
  });

  it('in Arabic, when the message is in Arabic', async () => {
    booking();
    answers.push(change({ id: 'form', name: 'Form' }), after(() => actions.deleteScreen(bp, 'booking', 'form', stampNow()), drawing('Form', 'Calmer form')));
    const r = await send('اجعل شاشة النموذج أهدأ');
    expect(r.reply.text).toBe(CHAT_WORDS.Arabic.deletedWhileDrawn('Form'));
    expect(r.reply.unsaved).toBeUndefined();
  });
});

describe('done when 5: two screens in one message are each judged on their own', () => {
  it('"Summary" gets a new drawing elsewhere: "Form" saves by itself, only "Summary" waits behind "Save them anyway"', async () => {
    booking();
    answers.push(change({ id: 'form', name: 'Form' }, { id: 'summary', name: 'Summary' }), drawing('Form', 'Calmer form'), after(teammateDraws('summary', 'Summary'), drawing('Summary', 'Calmer summary')));
    const r = await send('Make the Form and the Summary calmer');
    expect(r.reply.kind).toBe('not-saved');
    expect(r.reply.saved).toEqual([{ screen: 'form', name: 'Form', version: 2 }]);
    expect(r.reply.unsaved?.screens).toEqual(['Summary']);
    expect(r.reply.text).toContain(CHAT_WORDS.English.changed('Form v2'));
    expect(r.reply.text).toContain(CHAT_WORDS.English.notSaved(['Summary']));
    expect(screenOf('form')!.chosen).toBe(2);
    // Only the teammate's drawing of Summary is in the project; the Designer's is kept on this computer.
    expect(screenOf('summary')!.variants.map((v) => v.version)).toEqual([1, 2]);
    const kept = readUnsaved(bp, OWNER, r.reply.unsaved!.id)!;
    expect(kept.screens.map((s) => s.name)).toEqual(['Summary']);

    // "Save them anyway" adds Summary to what the reply saved, and keeps Form there.
    saveUnsaved(bp, OWNER, 'main', r.reply.unsaved!.id, stampNow());
    expect(screenOf('summary')!.variants.map((v) => v.version)).toEqual([1, 2, 3]);
    expect(screenOf('form')!.variants.map((v) => v.version)).toEqual([1, 2]);
    const reply = readConversation(bp, OWNER, 'main').messages.find((m) => m.role === 'designer')!;
    expect(reply.saved).toEqual([
      { screen: 'form', name: 'Form', version: 2 },
      { screen: 'summary', name: 'Summary', version: 3 },
    ]);
    expect(reply.unsaved).toBeUndefined();
  });

  it('"Summary" is deleted: "Form" saves by itself, "Summary" is dropped with its reason, and there is no button', async () => {
    booking();
    answers.push(
      change({ id: 'form', name: 'Form' }, { id: 'summary', name: 'Summary' }),
      drawing('Form', 'Calmer form'),
      after(() => actions.deleteScreen(bp, 'booking', 'summary', stampNow()), drawing('Summary', 'Calmer summary')),
    );
    const r = await send('Make the Form and the Summary calmer');
    expect(r.reply.kind).toBe('changed');
    expect(r.reply.unsaved).toBeUndefined();
    expect(r.reply.saved).toEqual([{ screen: 'form', name: 'Form', version: 2 }]);
    expect(r.reply.text).toContain(CHAT_WORDS.English.changed('Form v2'));
    expect(r.reply.text).toContain(CHAT_WORDS.English.deletedWhileDrawn('Summary'));
    expect(screenOf('summary')).toBeUndefined();
  });

  it('the sort itself: unchanged, changed and deleted, each on its own', () => {
    booking();
    const seen = screenStampsOf(bp, 'booking');
    teammateDraws('summary', 'Summary')();
    actions.deleteScreen(bp, 'booking', 'login', stampNow());
    actions.addScreen(bp, 'booking', { name: 'Payment' }, stampNow());
    const drawn = [{ id: 'form', name: 'Form' }, { id: 'summary', name: 'Summary' }, { id: 'login', name: 'Login' }, { name: 'Payment' }, { name: 'Receipt' }];
    expect(sortDrawnScreens(bp, 'booking', seen, drawn)).toEqual({
      unchanged: [0, 4],
      changed: [
        { at: 1, name: 'Summary' },
        { at: 3, name: 'Payment' },
      ],
      deleted: [{ at: 2, name: 'Login' }],
    });
  });
});
