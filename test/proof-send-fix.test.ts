import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import type { RunOptions, RunResult } from '../src/modules/claude/direct.js';
import type { BrowserModule } from '../src/modules/browser/types.js';
import { tinyApp } from './support/tiny-app.js';
import { fakeBrowser } from './fakes/browser.js';
import { callTool, savedFiles } from './support/window.js';
import { checkAnswer, isProofCheck, type FakeCheck } from './support/proof-check.js';

/**
 * A small fix sent from the proof (BUG-6): the Tester names a fault in the app itself, the card of a "done when" not
 * shown yet says it and puts the Builder first, and the person sends it. With no fault named the person writes what to
 * fix first, on the board and with `squad decide`, or nothing is sent. The plan stays; the checks, a fresh review and
 * the screenshots run again after the Builder's fix, and after the person's own. Fake agents, real steps.
 */

interface Fault {
  criterion: number;
  what: string;
  fix?: string;
}
/** What the fake Tester hands in: a picture per "done when" it lists as [verdict, note], and the faults it names. */
let tester: { pics: Record<number, ['met' | 'broken' | 'not-shown', string]>; faults?: Fault[]; off?: { criterion: number; why: string }[] };
let checks: Record<number, FakeCheck>;
let builderFails: boolean;
const calls: RunOptions[] = [];
const h = vi.hoisted(() => ({ browser: null as BrowserModule | null }));

vi.mock('../src/modules/claude/direct.js', async (orig) => ({
  ...(await orig<typeof import('../src/modules/claude/direct.js')>()),
  runClaude: async (opts: RunOptions): Promise<RunResult> => {
    calls.push(opts);
    const done = (structured: unknown) => ({ ok: true, structured, text: '', sessionId: opts.resume ?? opts.sessionId ?? 's-1' }) as RunResult;
    if (isProofCheck(opts)) return done(checkAnswer(opts, checks));
    if (opts.schema === P.REVIEW_SCHEMA) return done({ approved: true, summary: 'It does what the plan says.', comments: [], notes: [] });
    if (opts.schema !== P.PROOF_SCHEMA) return builderFails ? ({ ok: false, text: '', error: 'The Builder fell over', sessionId: 's-1' } as RunResult) : done({ summary: 'Fixed it' });
    const shots = [];
    for (const [n, [shows, note]] of Object.entries(tester.pics)) {
      const [file] = savedFiles(await callTool(opts.window!, 'take_screenshots', { shots: [{ page: `/p${n}` }] }));
      shots.push({ criterion: Number(n), file: file!, shows, note });
    }
    return done({ shots, offScreen: tester.off ?? [], ...(tester.faults ? { appFaults: tester.faults } : {}) });
  },
}));
vi.mock('../src/modules/registry.js', async (orig) => ({
  ...(await orig<typeof import('../src/modules/registry.js')>()),
  shotBrowser: () => h.browser!,
}));

const { boardPaths, readTicket, updateTicket, writeMeta } = await import('../src/board/store.js');
const actions = await import('../src/board/actions.js');
const { withProblem } = await import('../src/board/problem.js');
const { LiveSquad } = await import('../src/engine/live.js');
const { addWorktree } = await import('./support/copy.js');
const P = await import('../src/engine/prompts.js');

type Squad = { proof(id: string): Promise<void>; step(id: string, phase: string): Promise<void> };
let squad: Squad;
let tmp: string;
let project: string;
let bp: ReturnType<typeof boardPaths>;
const sh = (cmd: string, cwd: string) => execSync(cmd, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const CRITERIA = [
  { given: 'a room', when: 'I open it', then: 'the name box shows' },
  { given: 'a room', when: 'I type a new name and save', then: 'the new name shows' },
];
const STEPS = [{ title: 'Rename a room', status: 'done' as const }];
const FAULT: Fault = { criterion: 2, what: 'The name box cannot be typed into.', fix: 'Let people type in the name box.' };
const EMPTY = 'The name box is empty, so no new name shows.';

/** A story whose work is built, checked and reviewed, with its pictures from before the change: the proof is next. */
function story(): string {
  const t0 = actions.createTicket(bp, { title: 'Rename a room' });
  const wt = addWorktree(project, t0.id, 'main');
  fs.writeFileSync(path.join(wt.dir, 'rooms.txt'), 'Dune\n');
  updateTicket(bp, t0.id, (x) => {
    x.worktree = wt.dir;
    x.branch = wt.branch;
    x.baseCommit = wt.baseCommit;
    x.stage = 'review';
    x.live = true;
    x.squad = null;
    x.sessions = { intake: 'i-1', build: 'b-1', review: 'r-1', tester: 't-1' };
    x.story = 'As a clerk, I want to rename a room.';
    x.specApproved = { by: 'Momen', at: '2026-12-01T10:00:00.000Z' };
    x.criteria = CRITERIA;
    x.steps = STEPS;
    x.work = { steps: 1, tests: 1, screens: 2 };
    x.gates = { checks: 'pass', review: 'pass', proof: 'pending' };
    x.proof = [{ criterion: 'The new name shows', before: 'before-2.png', after: '', beforeLabel: 'Before', afterLabel: 'After' }];
  });
  return t0.id;
}

const ticket = (id: string) => readTicket(bp, id)!;
const lines = (id: string) => ticket(id).activity.map((a) => a.text);
const ways = (id: string) => ticket(id).stuck!.options.map((o) => o.name);
const choice = (id: string, name: string) => ways(id).indexOf(name);
const sentRuns = () => calls.filter((c) => c.prompt.includes('so the person sent it back to you for a small'));
const reviewRuns = () => calls.filter((c) => c.schema === P.REVIEW_SCHEMA);
const testerRuns = () => calls.filter((c) => c.schema === P.PROOF_SCHEMA);

/** Runs the steps the board schedules, as the live squad does, and gives back the ones that ran. */
async function carryOn(id: string): Promise<string[]> {
  const ran: string[] = [];
  for (let i = 0; i < 10 && ticket(id).squad?.phase; i += 1) {
    const phase = ticket(id).squad!.phase;
    ran.push(phase);
    updateTicket(bp, id, (x) => (x.squad = null));
    await squad.step(id, phase);
  }
  return ran;
}

beforeEach(async () => {
  calls.length = 0;
  builderFails = false;
  tester = { pics: { 1: ['met', 'The name box shows.'], 2: ['not-shown', 'The name box stays empty.'] } };
  checks = { 2: ['not-shown', EMPTY] };
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-send-fix-')));
  project = path.join(tmp, 'app');
  fs.mkdirSync(project);
  sh('git init -q -b main', project);
  fs.writeFileSync(path.join(project, 'rooms.txt'), 'none\n');
  sh('git add -A && git -c user.name=t -c user.email=t@t commit -qm start', project);
  bp = boardPaths(path.join(project, '.squad'));
  const app = await tinyApp();
  writeMeta(bp, {
    project: 'App',
    key: 'AP',
    nextNumber: 1,
    engine: 'live',
    runner: 'direct',
    user: { name: 'Momen', role: 'Project manager' },
    roles: { analyst: 'Claude', architect: 'Claude', builder: 'Claude', tester: 'Claude', reviewer: 'Claude' },
    tools: [],
    speed: 1,
    map: [],
    lessons: [],
    noTests: { by: 'Momen', at: '2026-12-01T10:00:00.000Z', ticket: 'AP-0' },
    commands: { lint: 'true', start: app.start, url: app.url },
    git: { base: 'main', remote: 'origin' },
    scan: { status: 'done', empty: false },
  });
  h.browser = fakeBrowser({ '/p1': { has: [] }, '/p2': { has: [] } }).module;
  squad = new LiveSquad(bp) as unknown as Squad;
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('the card of a "done when" not shown yet', () => {
  it('with a fault named: the fault leads the card, and the Builder is the first way out', async () => {
    const id = story();
    tester.faults = [FAULT];
    await squad.proof(id);
    const t = ticket(id);
    expect(withProblem(t).stuck).toMatchObject({
      gate: 'proof',
      kind: 'not-shown',
      title: 'A "done when" is not shown yet',
      question: 'The Tester says the app is at fault, so "done when" 2 is not shown yet: the name box cannot be typed into.',
      points: ['The small fix the Tester suggests: Let people type in the name box.', `"Done when" 2, The new name shows: ${EMPTY}`],
    });
    expect(ways(id)).toEqual(['Let the Builder try again', 'Take the screenshots again', 'Fix it yourself', 'Continue anyway', 'Send it back to the plan']);
    expect(lines(id)).toContain('Says the app is at fault: The name box cannot be typed into.');
    // It only changes the card: nothing went to the Builder by itself.
    expect(t.waiting?.kind).toBe('stuck');
    expect(t.squad).toBeNull();
    expect(sentRuns()).toHaveLength(0);
  });

  it('with no fault named: the pictures come first, and the Builder is offered too', async () => {
    const id = story();
    await squad.proof(id);
    expect(ticket(id).stuck!.question).toBe('The squad could not show "done when" 2 on a screen. Try it yourself, or ask a question.');
    expect(ways(id)).toEqual(['Take the screenshots again', 'Let the Builder try again', 'Fix it yourself', 'Continue anyway', 'Send it back to the plan']);
  });

  it('with faults and no picture at all: the same card, not "No screenshots yet"', async () => {
    const id = story();
    tester = { pics: {}, faults: [{ criterion: 1, what: 'The page of a room does not open.' }, FAULT] };
    await squad.proof(id);
    const t = withProblem(ticket(id));
    expect(t.stuck!.title).toBe('A "done when" is not shown yet');
    expect(t.stuck!.question).toBe('The Tester says the app is at fault, so "done when" 1 and 2 are not shown yet.');
    expect(t.stuck!.points).toEqual([
      'The fault in "done when" 1: The page of a room does not open.',
      'The fault in "done when" 2: The name box cannot be typed into. The small fix: Let people type in the name box.',
      '"Done when" 1, The name box shows: No screenshot shows it.',
      '"Done when" 2, The new name shows: No screenshot shows it.',
    ]);
    expect(ways(id)[0]).toBe('Let the Builder try again');
    // A fault accounts for its "done when": the answer is complete, so the Tester is not asked for it again.
    expect(testerRuns()).toHaveLength(1);
  });

  it('with no picture and no fault, it is still "No screenshots yet", with no Builder and no own fix', async () => {
    const id = story();
    tester = { pics: {}, off: CRITERIA.map((_, i) => ({ criterion: i + 1, why: 'It happens after a restart.' })) };
    await squad.proof(id);
    expect(withProblem(ticket(id)).stuck!.title).toBe('No screenshots yet');
    expect(ways(id)).toEqual(['Take the screenshots again', 'Continue anyway', 'Send it back to the plan']);
  });

  it('a fault on a "done when" the pictures show working after all is dropped', async () => {
    const id = story();
    tester.faults = [{ criterion: 1, what: 'The name box does not show.' }];
    await squad.proof(id);
    expect(ticket(id).appFaults).toBeUndefined();
    expect(ways(id)[0]).toBe('Take the screenshots again');
  });

  it("the Tester's technical words stay off the card, and reach the Builder in full", async () => {
    const id = story();
    tester.faults = [{ criterion: 2, what: 'The name box cannot be typed into. TypeError: onChange is not a function at NameBox.tsx:12:4.', fix: 'Set editable={true} on TextInput in src/NameBox.tsx.' }];
    await squad.proof(id);
    const t = ticket(id);
    expect([t.stuck!.question, ...t.stuck!.points!].join('\n')).not.toMatch(/TypeError|NameBox\.tsx|editable/);
    expect(t.stuck!.question).toContain('the name box cannot be typed into.');
    actions.decideStuck(bp, id, 0);
    await squad.step(id, 'proof-fix');
    expect(sentRuns()[0]!.prompt).toContain('TypeError: onChange is not a function at NameBox.tsx:12:4. The small fix: Set editable={true} on TextInput in src/NameBox.tsx.');
  });
});

describe('sending it to the Builder', () => {
  it('needs the note when no fault is named: nothing is sent and the story stays put', async () => {
    const id = story();
    await squad.proof(id);
    const before = ticket(id);
    const at = choice(id, 'Let the Builder try again');
    expect(() => actions.decideStuck(bp, id, at)).toThrow('Write what to fix.');
    expect(() => actions.decideStuck(bp, id, at, { note: '   ' })).toThrow('Write what to fix.');
    expect(ticket(id)).toEqual(before);
    expect(actions.decideStuck(bp, id, at, { note: 'The name box is read only.' }).squad?.phase).toBe('proof-fix');
  });

  it("the Builder gets the findings, the fault and the note; the plan stays; the checks, a fresh review and the screenshots run again", async () => {
    const id = story();
    tester.faults = [FAULT];
    await squad.proof(id);
    const plan = ticket(id);
    actions.decideStuck(bp, id, 0, { note: 'It worked last week.' });
    expect(ticket(id)).toMatchObject({ stage: 'implement', status: 'Builder is fixing what the proof found', gates: { checks: 'pending', review: 'pending', proof: 'pending' } });
    const [reviews, proofs] = [reviewRuns().length, testerRuns().length];
    // Fixed: the Tester names no fault any more, and the pictures show both.
    tester = { pics: { 1: ['met', 'The name box shows.'], 2: ['met', 'The new name shows.'] } };
    checks = {};
    expect(await carryOn(id)).toEqual(['proof-fix', 'test', 'review', 'proof']);
    const [run] = sentRuns();
    expect(sentRuns()).toHaveLength(1);
    expect(run!.resume).toBe('b-1');
    expect(run!.prompt).toContain('"Done when" 2 (The new name shows): The name box cannot be typed into. The small fix: Let people type in the name box.');
    expect(run!.prompt).toContain(`- "Done when" 2, The new name shows: ${EMPTY}`);
    expect(run!.prompt).toContain('What the person asks you to fix:\nIt worked last week.');
    expect(reviewRuns()).toHaveLength(reviews + 1);
    expect(reviewRuns().at(-1)!.resume).toBeUndefined();
    expect(testerRuns()).toHaveLength(proofs + 1);
    const t = ticket(id);
    expect(t.waiting?.kind).toBe('proof');
    expect([t.story, t.criteria, t.steps, t.specApproved, t.changeRequest]).toEqual([plan.story, plan.criteria, plan.steps, plan.specApproved, undefined]);
    // The new proof cleared what the last one named and what was sent, and kept the picture from before the change.
    expect([t.appFaults, t.proofSent, t.stuck]).toEqual([undefined, undefined, undefined]);
    expect(t.proof?.find((p) => p.criterion === 'The new name shows')).toMatchObject({ before: 'before-2.png', shows: 'met' });
  });

  it('a Builder run that falls over keeps what was sent: Try again sends the same', async () => {
    const id = story();
    await squad.proof(id);
    actions.decideStuck(bp, id, choice(id, 'Let the Builder try again'), { note: 'The name box is read only.' });
    builderFails = true;
    await squad.step(id, 'proof-fix').catch(() => undefined);
    expect(ticket(id).proofSent).toEqual({ findings: [`"Done when" 2, The new name shows: ${EMPTY}`], note: 'The name box is read only.' });
    builderFails = false;
    await squad.step(id, 'proof-fix');
    expect(sentRuns()).toHaveLength(2);
    expect(sentRuns()[1]!.prompt).toContain('What the person asks you to fix:\nThe name box is read only.');
    expect(ticket(id).proofSent).toBeUndefined();
  });

  it("the Builder's own fix for what the screenshots show leaves out a fault nobody sent", async () => {
    const id = story();
    updateTicket(bp, id, (x) => {
      x.proof = [{ criterion: 'The new name shows', before: 'before-2.png', after: 'after-2.png', beforeLabel: 'Before', afterLabel: 'After', shows: 'broken', note: 'An error shows in place of the name.' }];
      x.appFaults = [{ criterion: 'The name box shows', what: 'The name box cannot be typed into.', fix: 'Let people type in the name box.' }];
    });
    const before = calls.length;
    await squad.step(id, 'proof-fix');
    const [run] = calls.slice(before);
    expect(run!.prompt).toContain('"Done when" 2 (The new name shows): An error shows in place of the name.');
    expect(run!.prompt).not.toContain('The name box cannot be typed into');
    expect(run!.prompt).not.toContain('Let people type in the name box');
  });

  it('Take the screenshots again still runs only the proof', async () => {
    const id = story();
    tester.faults = [FAULT];
    await squad.proof(id);
    expect(actions.decideStuck(bp, id, choice(id, 'Take the screenshots again')).squad?.phase).toBe('proof');
  });
});

describe('Fix it yourself at the proof', () => {
  // Two tests with fixed names, not one in a loop: the proof runs a test by the name written in the file.
  async function fixedByHand(kind: 'not-shown' | 'broken'): Promise<void> {
    const id = story();
    if (kind === 'broken') {
      tester.pics[2] = ['broken', 'An error shows in place of the name.'];
      checks = { 2: ['broken', 'An error shows in place of the name.'] };
      updateTicket(bp, id, (x) => (x.proofRound = 1));
    }
    await squad.proof(id);
    expect(ticket(id).stuck!.kind).toBe(kind);
    const plan = ticket(id);
    const file = path.join(plan.worktree!, 'rooms.txt');
    fs.writeFileSync(file, 'Dune, fixed by hand\n');
    actions.decideStuck(bp, id, choice(id, 'Fix it yourself'));
    tester = { pics: { 1: ['met', 'The name box shows.'], 2: ['met', 'The new name shows.'] } };
    checks = {};
    calls.length = 0;
    expect(await carryOn(id)).toEqual(['test', 'review', 'proof']);
    expect(fs.readFileSync(file, 'utf8')).toBe('Dune, fixed by hand\n');
    expect([reviewRuns().length, testerRuns().length]).toEqual([1, 1]);
    const t = ticket(id);
    expect(t.waiting?.kind).toBe('proof');
    expect([t.story, t.criteria, t.steps]).toEqual([plan.story, plan.criteria, plan.steps]);
    expect(t.proofRound).toBeUndefined();
    expect(t.proof?.find((p) => p.criterion === 'The new name shows')).toMatchObject({ before: 'before-2.png', shows: 'met' });
  }

  it('a "done when" not shown yet: your fix is kept, the plan stays, and the checks, the review and the screenshots run again', () => fixedByHand('not-shown'));

  it('a "done when" not working yet: your fix is kept, the plan stays, and the checks, the review and the screenshots run again', () => fixedByHand('broken'));

  it("is not offered when the story's copy is gone", async () => {
    const opts = { gate: 'proof', kind: 'not-shown' } as const;
    expect(actions.wayOptions({ ...opts, copy: true }).map((o) => o.do)).toContain('yourself');
    expect(actions.wayOptions(opts).map((o) => o.do)).not.toContain('yourself');
    expect(actions.wayOptions({ gate: 'proof', kind: 'broken' }).map((o) => o.do)).not.toContain('yourself');
    // Pictures that failed squad-kit's check say nothing about the code.
    expect(actions.wayOptions({ gate: 'proof', kind: 'bad-proof', copy: true }).map((o) => o.do)).toEqual(['retry', 'continue', 'plan']);
  });
});

describe('squad decide', () => {
  async function decide(id: string, name: string, opts: { note?: string } = {}): Promise<void> {
    const { runDecide } = await import('../src/commands/decide.js');
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const cwd = process.cwd();
    process.chdir(project);
    try {
      await runDecide(id, String(choice(id, name) + 1), opts);
    } finally {
      process.chdir(cwd);
    }
  }

  it('with no note: refused with what to write when no fault is named, and the story stays where it was', async () => {
    const id = story();
    await squad.proof(id);
    const before = ticket(id);
    await expect(decide(id, 'Let the Builder try again')).rejects.toThrow(/^Write what to fix\..*--note "what to fix"/);
    expect(ticket(id)).toEqual(before);
    await decide(id, 'Let the Builder try again', { note: 'The name box is read only.' });
    expect(ticket(id)).toMatchObject({ squad: { phase: 'proof-fix' }, proofSent: { note: 'The name box is read only.' } });
  });

  it('with no note: sent when the Tester named a fault in the app', async () => {
    const id = story();
    tester.faults = [FAULT];
    await squad.proof(id);
    await decide(id, 'Let the Builder try again');
    expect(ticket(id).squad?.phase).toBe('proof-fix');
    await squad.step(id, 'proof-fix');
    expect(sentRuns()[0]!.prompt).not.toContain('What the person asks you to fix');
  });
});
