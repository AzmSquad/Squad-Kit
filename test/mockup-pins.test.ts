import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RunOptions, RunResult } from '../src/modules/claude/direct.js';
import type { PlanComment } from '../src/board/types.js';

/**
 * Pins on the design's mockup (BUG-4.1): a pin is a plan comment on the part "mockup". It goes back with the other
 * comments in one Send back, the Architect reads each pin's number, place and element, and the pins stay until the
 * design is approved. Everything about a pin came from a page an agent wrote, so bad data is refused.
 */

const calls: RunOptions[] = [];
const answers: unknown[] = [];
vi.mock('../src/modules/claude/direct.js', async (orig) => ({
  ...(await orig<typeof import('../src/modules/claude/direct.js')>()),
  runClaude: async (opts: RunOptions): Promise<RunResult> => {
    calls.push(opts);
    return { ok: true, structured: answers.shift(), sessionId: opts.resume ?? opts.sessionId } as RunResult;
  },
}));

const { boardPaths, readMeta, readTicket, updateTicket, writeMeta } = await import('../src/board/store.js');
const { seedDemoBoard } = await import('../src/board/demo.js');
const actions = await import('../src/board/actions.js');
const { MAX_PINS } = await import('../src/board/mockup-pins.js');
const { LiveSquad } = await import('../src/engine/live.js');
const { cleanPin, pinText, pinElementText } = await import('../src/board/mockup-pins.js');

let tmp: string;
let bp: ReturnType<typeof boardPaths>;
type Steps = { step(id: string, phase: string): Promise<void> };

const DESIGN = {
  steps: ['Add the chat header', 'Show whose turn it is', 'Write the tests'],
  tests: 3,
  screens: 0,
  decision: { title: 'One header for the chat', options: [{ name: 'Header', note: '', chosen: true }, { name: 'Banner', note: '', chosen: false }], why: 'Simple', area: 'Data' as const },
};

const YOUR_TURN = { tag: 'span', text: 'Your turn', area: 'chat header', id: 'turn', path: 'body>div:nth-of-type(1)>header:nth-of-type(1)>span:nth-of-type(1)' };
const pin1: PlanComment = { part: 'mockup', text: 'Make it bigger', pin: { n: 1, x: 62, y: 8, dx: 40, dy: 50, el: YOUR_TURN } };
const pin2: PlanComment = { part: 'mockup', text: 'Too much space here', pin: { n: 2, x: 20.25, y: 55, dx: 10, dy: 90, el: { tag: 'main', area: '' } } };

beforeEach(() => {
  calls.length = 0;
  answers.length = 0;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-pins-'));
  bp = boardPaths(path.join(tmp, '.squad'));
  seedDemoBoard(bp, { speed: 50 });
  writeMeta(bp, { ...readMeta(bp), engine: 'live', runner: 'direct' });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A design waiting for review, with a mockup under "How it will look". */
function designWaiting(mockup = true) {
  const t = actions.createTicket(bp, { title: 'Chat panel' });
  const file = path.join(tmp, 'mockup.html');
  fs.writeFileSync(file, '<header class="chat-header"><span id="turn">Your turn</span></header>');
  updateTicket(bp, t.id, (x) => {
    x.squad = null;
    x.live = false;
    x.stage = 'specs';
    x.story = 'As a player, I want to see whose turn it is.';
    x.criteria = [{ given: 'a game', when: 'it is my turn', then: 'the header says Your turn' }];
    x.specApproved = { by: 'Momen', at: new Date().toISOString() };
    x.decision = { ...DESIGN.decision };
    x.steps = DESIGN.steps.map((title) => ({ title, status: 'todo' as const }));
    x.work = { steps: 3, tests: 3, screens: 1 };
    x.waiting = { kind: 'plan', summary: 'The design is ready' };
    x.sessions = { ...x.sessions, intake: 'i1' };
    if (mockup) x.mockup = file;
  });
  return readTicket(bp, t.id)!;
}

describe('pins on the mockup', () => {
  it('one comment on a step and two pins go back as one change request: "Sent back with 3 comments"', () => {
    const t0 = designWaiting();
    const t = actions.sendBack(bp, t0.id, [{ part: 'step', index: 1, text: 'Show it in the header, not a toast' }, pin1, pin2]);
    expect(t.squad?.phase).toBe('plan-rewrite');
    expect(t.status).toBe('Architect is updating the design');
    expect(t.activity[0]!.text).toBe('Sent back with 3 comments');
    expect(t.planReview?.sent).toHaveLength(3);
    expect(t.planReview?.sent?.filter((c) => c.part === 'mockup').map((c) => c.pin?.n)).toEqual([1, 2]);
    expect(actions.changeSummary(t.changeRequest)).toBe('with your 3 comments');
  });

  it('the Architect gets each pin with its number, its place on the mockup and the element under it', async () => {
    const t0 = designWaiting();
    const t = actions.sendBack(bp, t0.id, [pin1, pin2]);
    expect(t.changeRequest).toContain("- Pin 1 on the mockup, 62% across and 8% down, on the 'Your turn' label in the chat header: Make it bigger");
    expect(t.changeRequest).toContain('- Pin 2 on the mockup, 20% across and 55% down, on the main area: Too much space here');
    expect(t.changeRequest).toContain('Keep the ids and words of elements you do not change');

    answers.push(DESIGN);
    await (new LiveSquad(bp) as unknown as Steps).step(t.id, 'plan-rewrite');
    expect(calls.at(-1)!.prompt).toContain("Pin 1 on the mockup, 62% across and 8% down, on the 'Your turn' label in the chat header: Make it bigger");
    const back = readTicket(bp, t.id)!;
    expect(back.waiting?.kind).toBe('plan');
    expect(back.activity.find((a) => a.who === 'architect')!.text).toBe('Updated the design: with your 2 comments');
    // The new design keeps the pins sent last time, to show them again on its mockup.
    expect(back.planReview?.sent?.map((c) => c.pin?.n)).toEqual([1, 2]);
  });

  it('approving the design clears the pins, and nothing else about approving changes', () => {
    const plain = designWaiting();
    const pinned = designWaiting();
    actions.sendBack(bp, pinned.id, [pin1]);
    updateTicket(bp, pinned.id, (x) => {
      x.squad = null;
      x.live = false;
      x.waiting = { kind: 'plan', summary: 'The design is ready' };
    });
    expect(readTicket(bp, pinned.id)!.planReview?.sent).toHaveLength(1);
    const a = actions.approve(bp, plain.id);
    const b = actions.approve(bp, pinned.id);
    expect(b.planReview).toBeUndefined();
    const shape = (x: typeof a) => ({ stage: x.stage, waiting: x.waiting, status: x.status, live: x.live, phase: x.squad?.phase, last: x.activity[0]!.text.replace(x.id, 'the story') });
    expect(shape(b)).toEqual(shape(a));
  });

  it('refuses bad pin data from the page, and a pin without a note', () => {
    const t = designWaiting();
    const bad = (pin: unknown, text = 'note') => () => actions.sendBack(bp, t.id, [{ part: 'mockup', text, pin } as PlanComment]);
    const could = /could not be read/;
    expect(bad(undefined)).toThrow(could);
    expect(bad({ ...pin1.pin, x: 140 })).toThrow(could);
    expect(bad({ ...pin1.pin, y: -1 })).toThrow(could);
    expect(bad({ ...pin1.pin, dx: 'NaN' })).toThrow(could);
    expect(bad({ ...pin1.pin, n: 0 })).toThrow(could);
    expect(bad({ ...pin1.pin, n: 1.5 })).toThrow(could);
    expect(bad({ ...pin1.pin, el: { tag: '<script>' } })).toThrow(could);
    expect(bad({ ...pin1.pin, el: { ...YOUR_TURN, path: 'body;fetch("x")' } })).toThrow(could);
    expect(bad({ ...pin1.pin, el: { ...YOUR_TURN, text: 'x'.repeat(5000) } })).toThrow(could);
    expect(bad({ ...pin1.pin, el: null })).toThrow(could);
    expect(() => actions.sendBack(bp, t.id, [pin1, { ...pin2, pin: { ...pin2.pin!, n: 1 } }])).toThrow(could);
    expect(() => actions.sendBack(bp, t.id, [pin1, { ...pin2, text: '  ' }])).toThrow('Write a note for pin 2 or remove it.');
    expect(() => actions.sendBack(bp, designWaiting(false).id, [pin1])).toThrow('This design has no mockup to pin notes on.');
    // Nothing was sent: the design still waits for review.
    expect(readTicket(bp, t.id)!.waiting?.kind).toBe('plan');
  });

  it('takes a pin numbered past MAX_PINS: a later round counts on from the pins sent last time; only the count is capped', () => {
    const t = designWaiting();
    const later = actions.sendBack(bp, t.id, [{ ...pin1, pin: { ...pin1.pin!, n: MAX_PINS + 3 } }]);
    expect(later.planReview?.sent?.[0]?.pin?.n).toBe(MAX_PINS + 3);
    expect(later.changeRequest).toContain(`Pin ${MAX_PINS + 3} on the mockup`);
  });

  it('keeps only checked, short fields: words are cut, control characters go', () => {
    const p = cleanPin({ ...pin1.pin, x: 33.333, el: { tag: 'button', text: `Save\u0000 ${'now '.repeat(40)}`, role: 'tab', area: 'tool bar', extra: 'dropped' } });
    expect(p.x).toBe(33.3);
    expect(p.el.text!.length).toBeLessThanOrEqual(80);
    expect(p.el.text!.startsWith('Save now now')).toBe(true);
    expect(p.el.text!.endsWith('…')).toBe(true);
    expect(Object.keys(p.el).sort()).toEqual(['area', 'role', 'tag', 'text']);
    expect(pinElementText({ tag: 'div', role: 'tab', text: 'Plan' })).toBe("the 'Plan' tab");
    expect(pinElementText({ tag: 'body' })).toBe('the page itself');
    expect(pinText({ n: 3, x: 0, y: 100, dx: 0, dy: 0, el: { tag: 'button', text: 'Send', area: 'composer form' } })).toBe("Pin 3 on the mockup, 0% across and 100% down, on the 'Send' button in the composer form");
  });
});
