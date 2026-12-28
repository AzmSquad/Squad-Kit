import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RunOptions, RunResult } from '../src/modules/claude/direct.js';

/**
 * BUG-7: "Add another variant" named the new drawing A and showed it alone, in a set of its own. Now a new variant joins
 * the set the screen shows (the set of the variant in use) with the next free letter and that set's ask mark, so C shows
 * next to A and B and A stays in use. A screen with A, B and C draws nothing and the Designer offers to replace one.
 * Claude Code itself never starts: its direct run is replaced.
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

const { boardPaths, readMeta, writeMeta } = await import('../src/board/store.js');
const { seedDemoBoard } = await import('../src/board/demo.js');
const studio = await import('../src/board/studio.js');
const actions = await import('../src/board/studio-actions.js');
const { sendChatMessage } = await import('../src/engine/studio-chat.js');
const { chatJobsDone } = await import('../src/engine/studio-chat-runs.js');
const { exampleChatPrompt, joinText } = await import('../src/engine/studio-chat-prompts.js');
const { demoSort, demoVariantsAsked } = await import('../src/engine/studio-chat-demo.js');

let tmp: string;
let bp: ReturnType<typeof boardPaths>;
const place = async () => () => undefined;
const THIRD = 'Add a third variant C to this screen, next to A and B, with a new look';

const page = (words: string) => `<!doctype html><html><body><h1>${words}</h1><button>Go</button></body></html>`;
const drawn = (letter: string, name: string) => ({ letter, name, idea: `${name}, the idea.`, frames: { mobile: page(`${letter} ${name}`) } });
/** The Designer's answer for one variant of a screen. */
const answer = (screen: string, name: string) => ({ screens: [{ name: screen, frames: [{ frame: 'mobile', html: page(name) }] }], note: `${name}.`, variantName: name, idea: `${name}, the idea.` });
/** The sorting answer: `variants` new drawings of each screen listed. */
const askFor = (screens: { id: string; name: string }[], variants: number) => ({ kind: 'change', reply: 'I will draw it.', variants, screens: screens.map((s) => ({ ...s, change: 'A new look' })) });

const SIGN_IN = { id: 'sign-in', name: 'Sign in' };
const CREATE = { id: 'create-account', name: 'Create account' };

/** "Login": Sign in and Create account, in the Mobile frame. Each screen gets the letters given, in one ask, A in use. */
function login(sets: { signIn?: string[]; create?: string[] } = {}) {
  let stamp = actions.createSketch(bp, { name: 'Login', designSystem: null, frames: ['mobile'], screens: [{ name: 'Sign in' }, { name: 'Create account' }] }).stamp;
  const names: Record<string, string> = { A: 'One page', B: 'Step by step', C: 'Big card' };
  for (const [screen, letters, ask] of [[SIGN_IN, sets.signIn, 'ask-sign-in'], [CREATE, sets.create, 'ask-create']] as const) {
    if (!letters?.length) continue;
    stamp = studio.saveAskVariants(bp, 'login', { id: ask, words: 'Draw variants' }, [{ ...screen, variants: letters.map((l) => drawn(l, names[l]!)) }], stamp).sketch.stamp;
  }
  return { stamp };
}

const screenOf = (screen: string) => actions.getSketch(bp, 'login').screens.find((s) => s.id === screen)!;
/** The cards the screen shows: its set, found by the ask mark of the variant in use, as the board finds it. */
const cards = (screen: string) => {
  const s = screenOf(screen);
  const chosen = s.variants.find((v) => v.version === s.chosen)!;
  return s.variants.filter((v) => v.ask === chosen.ask).map((v) => v.letter).sort();
};
const using = (screen: string) => {
  const s = screenOf(screen);
  return s.variants.find((v) => v.version === s.chosen)!.letter;
};

const send = (text: string, screen = CREATE.id) => sendChatMessage(bp, { owner: { kind: 'sketch', id: 'login' }, text, lookingAt: { screen, frame: 'mobile' } }, { place });

beforeEach(() => {
  calls.length = 0;
  answers.length = 0;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-variant-join-')));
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

describe('done when 1: one more variant of a screen with A and B is named C and shows next to them', () => {
  it('draws one drawing named C in the set of A and B, in the order A, B, C', async () => {
    login({ signIn: ['A', 'B'], create: ['A', 'B'] });
    answers.push(askFor([CREATE], 1), answer('Create account', 'Big card'));
    const { reply } = await send(THIRD);
    expect(calls).toHaveLength(2);
    const s = screenOf(CREATE.id);
    expect(s.variants.map((v) => [v.version, v.letter, v.ask])).toEqual([
      [1, 'A', 'ask-create'],
      [2, 'B', 'ask-create'],
      [3, 'C', 'ask-create'],
    ]);
    expect(cards(CREATE.id)).toEqual(['A', 'B', 'C']);
    // The progress lines and the reply name C, not A.
    expect(reply.steps?.map((x) => x.words)).toContain('Drew variant C: Create account');
    expect(reply.text).toContain('1 variant of Create account is drawn: C · Big card.');
    expect(reply.text).not.toMatch(/: A · /);
  });

  it('tells the Designer it draws C next to A and B, with a look of its own when no other screen has a C', async () => {
    login({ signIn: ['A', 'B'], create: ['A', 'B'] });
    answers.push(askFor([CREATE], 1), answer('Create account', 'Big card'));
    await send(THIRD);
    const prompt = calls[1]!.prompt;
    expect(prompt).toContain('This screen already has variants A and B: draw variant C, to show next to them.');
    expect(prompt).toContain('No other screen has a variant C, so give it a look of its own that differs from A and B');
    expect(prompt).toMatch(/- Variant A: mobile: \.squad\/studio\/sketches\/login\/screens\/create-account\/v1\/mobile\.html/);
    // Not told to match the look in use on Sign in.
    expect(prompt).not.toContain('The drawing each other screen of the sketch uses now');
  });
});

describe('one ask that adds two letters to a set, or more than it has room for', () => {
  it('B and C join A: C is told about the B just drawn, to differ from A and B', async () => {
    login({ create: ['A'] });
    answers.push(askFor([CREATE], 2), answer('Create account', 'Step by step'), answer('Create account', 'Big card'));
    await send('Draw 2 more variants of this screen');
    expect(cards(CREATE.id)).toEqual(['A', 'B', 'C']);
    expect(using(CREATE.id)).toBe('A');
    expect(calls[1]!.prompt).toContain('This screen already has variant A: draw variant B, to show next to it.');
    expect(calls[1]!.prompt).not.toContain('you just drew');
    const c = calls[2]!.prompt;
    expect(c).toContain('This screen already has variant A, and you just drew variant B of it in this conversation: draw variant C, to show next to them.');
    expect(c).toContain('give it a look of its own that differs from A and B (another layout, colors or idea), not a copy of them. Read the pages of A first:');
  });

  it('"Draw 2 variants" on a screen with A and B draws C only, and the reply says why', async () => {
    login({ create: ['A', 'B'] });
    answers.push(askFor([CREATE], 2), answer('Create account', 'Big card'));
    const { reply } = await send('Draw 2 variants of this screen');
    expect(calls).toHaveLength(2);
    expect(cards(CREATE.id)).toEqual(['A', 'B', 'C']);
    expect(reply.text).toContain('Create account had room for only 1 more variant, so I drew 1, not 2: a screen shows up to 3 variants (A, B and C).');
  });

  it('says it in Arabic to a message in Arabic', async () => {
    login({ create: ['A', 'B'] });
    answers.push(askFor([CREATE], 2), answer('Create account', 'Big card'));
    const { reply } = await send('ارسم نسختين لهذه الشاشة');
    expect(reply.text).toContain('في "Create account" مكان لعدد 1 فقط من النسخ الجديدة، فرسمت 1 بدل 2');
  });

  it('a screen with room for all it is asked says nothing more', async () => {
    login({ create: ['A'] });
    answers.push(askFor([CREATE], 1), answer('Create account', 'Step by step'));
    const { reply } = await send('Add one more variant of this screen');
    expect(reply.text).not.toContain('had room for only');
  });
});

describe('done when 2: A stays in use; C is used only after "Use this one" on its card', () => {
  it('keeps A in use when C is drawn, and "Use this one" on C puts C in use with all three still shown', async () => {
    login({ create: ['A', 'B'] });
    answers.push(askFor([CREATE], 1), answer('Create account', 'Big card'));
    const { reply } = await send(THIRD);
    expect(using(CREATE.id)).toBe('A');
    expect(reply.text).toContain('Variant A is in use');
    const c = studio.variantOfLetter(screenOf(CREATE.id), 'C')!;
    expect(c.version).toBe(3);
    studio.pickVariant(bp, 'login', CREATE.id, c.version, actions.getSketch(bp, 'login').stamp, { by: 'Sara' });
    expect(using(CREATE.id)).toBe('C');
    expect(cards(CREATE.id)).toEqual(['A', 'B', 'C']);
  });
});

describe('done when 3: a screen with A, B and C draws nothing, and the Designer offers to replace one', () => {
  it('draws nothing, keeps A, B and C as they were, and says the screen has 3 variants', async () => {
    login({ create: ['A', 'B', 'C'] });
    const before = screenOf(CREATE.id);
    answers.push(askFor([CREATE], 1));
    const { reply } = await send('Add one more variant of this screen');
    // Only the sorting ran: no drawing was asked for.
    expect(calls).toHaveLength(1);
    expect(screenOf(CREATE.id)).toEqual(before);
    expect(reply.kind).toBe('answer');
    expect(reply.saved).toBeUndefined();
    expect(reply.text).toBe('Create account already has 3 variants (A, B and C), so I drew no new one for it. I can replace one: pick it with "Use this one", then tell me what to change.');
  });

  it('says so in Arabic to a message in Arabic', async () => {
    login({ create: ['A', 'B', 'C'] });
    answers.push(askFor([CREATE], 1));
    const { reply } = await send('أضف نسخة ثالثة لهذه الشاشة');
    expect(calls).toHaveLength(1);
    expect(reply.text).toMatch(/^في "Create account" ثلاث نسخ/);
    expect(reply.text).toContain('«Use this one»');
  });

  it('in an ask on several screens, names the full one and draws the others', async () => {
    login({ signIn: ['A', 'B'], create: ['A', 'B', 'C'] });
    answers.push(askFor([SIGN_IN, CREATE], 1), answer('Sign in', 'Big card'));
    const { reply } = await send('Add one more variant of Sign in and Create account', SIGN_IN.id);
    expect(calls).toHaveLength(2);
    expect(cards(SIGN_IN.id)).toEqual(['A', 'B', 'C']);
    expect(screenOf(CREATE.id).variants).toHaveLength(3);
    expect(reply.text).toContain('C · Big card');
    expect(reply.text).toContain('Create account already has 3 variants (A, B and C), so I drew no new one for it.');
  });
});

describe('done when 4: the new C follows C on another screen', () => {
  it('draws Create account\'s C in the look of C on Sign in, though it is the only drawing', async () => {
    login({ signIn: ['A', 'B', 'C'], create: ['A', 'B'] });
    answers.push(askFor([CREATE], 1), answer('Create account', 'Big card'));
    await send(THIRD);
    const prompt = calls[1]!.prompt;
    expect(prompt).toContain('draw this screen\'s variant C in the same theme as variant C of the other screens');
    expect(prompt).toContain('- Sign in: mobile: .squad/studio/sketches/login/screens/sign-in/v3/mobile.html');
    expect(prompt).not.toContain('No other screen has a variant C');
    expect(cards(CREATE.id)).toEqual(['A', 'B', 'C']);
  });
});

describe('done when 5: a screen with no variants yet still gets A and B side by side', () => {
  it('names 2 new variants A and B, in a set of their own, with A in use', async () => {
    login({ signIn: ['A', 'B'] });
    answers.push(askFor([CREATE], 2), answer('Create account', 'One page'), answer('Create account', 'Step by step'));
    const { reply } = await send('Draw 2 variants of this screen');
    expect(calls).toHaveLength(3);
    const s = screenOf(CREATE.id);
    expect(s.variants.map((v) => v.letter)).toEqual(['A', 'B']);
    expect(s.variants[0]!.ask).toBe(s.variants[1]!.ask);
    expect(s.variants[0]!.ask).not.toBe('ask-sign-in');
    expect(using(CREATE.id)).toBe('A');
    expect(calls[1]!.prompt).toContain('Draw it as variant 1 of 2 (variant A)');
    expect(calls[1]!.prompt).not.toContain('This screen already has');
    expect(reply.text).toContain('A · One page, B · Step by step');
  });
});

describe('the store saves joining variants into the set they join', () => {
  it('takes the set\'s ask mark and leaves the variant in use as it was', () => {
    const s = login({ create: ['A', 'B'] });
    const r = studio.saveAskVariants(bp, 'login', { id: 'ask-new' }, [{ ...CREATE, join: 'ask-create', variants: [drawn('C', 'Big card')] }], s.stamp);
    expect(r.saved).toEqual([{ screen: CREATE.id, version: 3, letter: 'C', name: 'Big card' }]);
    expect(screenOf(CREATE.id).variants.at(-1)!.ask).toBe('ask-create');
    expect(screenOf(CREATE.id).chosen).toBe(1);
  });
});

describe('the Designer reads "another", "one more" and "a third variant" as 1 new drawing', () => {
  it('says so in the sorting prompt', () => {
    expect(exampleChatPrompt('Mawid')).toContain('"Another", "one more" or "a third variant" means 1 new drawing: put 1 in "variants".');
    expect(exampleChatPrompt('Mawid')).toMatchSnapshot();
  });

  it('the joining words, word for word', () => {
    const joins = [{ letter: 'A', files: { mobile: 'a.html' } }, { letter: 'B', files: { mobile: 'b.html' } }];
    expect([joinText('C', joins, false), joinText('C', joins, true), joinText('B', joins.slice(0, 1), false)].join('\n\n────\n\n')).toMatchSnapshot();
  });

  it('the sample Designer reads "add" as asking for a variant, and these words as 1', () => {
    expect(demoVariantsAsked(THIRD)).toBe(1);
    expect(demoVariantsAsked('Add another variant')).toBe(1);
    expect(demoVariantsAsked('Make one more option')).toBe(1);
    expect(demoVariantsAsked('Add 2 more variants')).toBe(2);
    expect(demoVariantsAsked('أضف نسخة ثالثة')).toBe(1);
    expect(demoVariantsAsked('Draw 3 variants of the Form screen')).toBe(3);
    // "Add" alone is a change to the screen, not a variant.
    expect(demoVariantsAsked('Add a delete option to the menu')).toBeNull();
    const sorted = demoSort(THIRD, 'English', undefined, [SIGN_IN, CREATE], true, CREATE.id);
    expect(sorted).toMatchObject({ kind: 'change', variants: 1, screens: [{ id: CREATE.id, name: 'Create account' }] });
  });
});
