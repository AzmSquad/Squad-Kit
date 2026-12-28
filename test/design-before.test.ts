import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RunOptions, RunResult } from '../src/modules/claude/direct.js';
import type { BrowserModule } from '../src/modules/browser/types.js';
import { fakeBrowser } from './fakes/browser.js';
import { tinyApp } from './support/tiny-app.js';
import { callTool, savedFiles } from './support/window.js';

/**
 * The design's "before" pictures (BUG-5): the design step takes them first, from the newest base code, and hands them
 * to the Architect with the mockup rule that draws the whole page; without a picture (the app does not start, the 8
 * minutes run out, nothing proved on a screen) the design goes on and the activity says why. At the build they stand
 * while the code is the same, and are taken again when it changed (BUG-5.1). Every agent run is a fake the test answers.
 */

const h = vi.hoisted(() => ({ browser: null as BrowserModule | null, beforeMs: 8 * 60_000 }));
vi.mock('../src/modules/registry.js', async (orig) => ({
  ...(await orig<typeof import('../src/modules/registry.js')>()),
  shotBrowser: () => h.browser!,
}));
// The 8 minutes, shortened by the test that lets them run out.
vi.mock('../src/engine/live/limits.js', async (orig) => {
  const real = await orig<Record<string, unknown>>();
  return {
    ...real,
    get BEFORE_SHOTS_MS() {
      return h.beforeMs;
    },
  };
});

type Run = { opts: RunOptions; end(r?: Partial<RunResult>): void };
const runs: Run[] = [];
let answer: ((opts: RunOptions) => Partial<RunResult> | null) | null = null;

vi.mock('../src/modules/claude/direct.js', async (orig) => ({
  ...(await orig<typeof import('../src/modules/claude/direct.js')>()),
  runClaude: (opts: RunOptions): Promise<RunResult> =>
    new Promise((resolve) => {
      let over = false;
      const run: Run = {
        opts,
        end: (r = {}) => {
          if (over) return;
          over = true;
          resolve({ ok: false, sessionId: opts.sessionId ?? opts.resume ?? '', text: '', error: 'Ended by the test.', ...r });
        },
      };
      runs.push(run);
      opts.signal?.addEventListener('abort', () => run.end({ error: 'You stopped the squad.' }));
      const now = answer?.(opts);
      if (now) run.end(now);
    }),
}));

const { boardPaths, readMeta, readTicket, updateTicket, writeMeta } = await import('../src/board/store.js');
const { createTicket } = await import('../src/board/actions.js');
const { LiveSquad, NO_PICTURE, sameCode } = await import('../src/engine/live.js');
const { ensureLiveBoard, setupProject } = await import('../src/engine/setup.js');
const { worktreeRoot } = await import('../src/engine/git.js');
const { addWorktree } = await import('./support/copy.js');

type Squad = {
  plan(id: string, change?: string): Promise<void>;
  build(id: string): Promise<void>;
  beforeShotsOf: Map<string, Promise<void>>;
};

let tmp: string;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, check: () => boolean, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await sleep(20);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const git = (cwd: string, args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/** A live project with one commit (page.txt says "old"), its Architect done. */
function liveProject(name: string, commands: Record<string, string> = {}) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'page.txt'), 'old');
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'start']);
  setupProject(dir);
  const { bp } = ensureLiveBoard(boardPaths(path.join(dir, '.squad')), name);
  writeMeta(bp, { ...readMeta(bp), scan: { status: 'done' }, runner: 'direct', commands });
  return bp;
}

const CRITERIA = [{ given: 'the page', when: 'it opens', then: 'it says new' }];

/** A ticket whose spec is approved: the design step is next. */
function readyToDesign(bp: ReturnType<typeof liveProject>, criteria: object[] = CRITERIA) {
  const t = createTicket(bp, { title: 'Say new' });
  updateTicket(bp, t.id, (x) => {
    x.stage = 'specs';
    x.squad = null;
    x.story = 'As a reader, I want the page to say new.';
    x.criteria = criteria as typeof x.criteria;
    x.specApproved = { by: 'Momen', at: new Date().toISOString() };
  });
  return readTicket(bp, t.id)!;
}

const snapshotOf = (bp: { root: string }, id: string) => path.join(worktreeRoot(bp.root), `${id.toLowerCase()}-before`);
const isArchitect = (bp: { root: string }, opts: RunOptions) => opts.cwd === bp.root;
const architectRuns = (bp: { root: string }) => runs.filter((r) => isArchitect(bp, r.opts));
const lines = (bp: ReturnType<typeof liveProject>, id: string) => readTicket(bp, id)!.activity.map((a) => a.text);
const MOCKUP = '<!doctype html><html><body><header>Site</header><main>new</main></body></html>';
const design = (more: object = {}) => ({ ok: true, structured: { steps: ['Change the page'], tests: 1, screens: 1, mockup: MOCKUP, ...more } });

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-design-before-')));
  runs.length = 0;
  answer = null;
  h.beforeMs = 8 * 60_000;
});

afterEach(async () => {
  for (const r of runs) r.end();
  await sleep(100);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('the design step takes the "before" pictures first', () => {
  /** A project whose tiny app starts, with squad-kit's browser faked. */
  async function project(name: string) {
    const app = await tinyApp();
    h.browser = fakeBrowser({ '/': { has: ['text:ok'] } }).module;
    return liveProject(name, { start: app.start, url: app.url });
  }

  it('waits for them, from the newest base code, then hands them to the Architect with the whole-page rule', async () => {
    const bp = await project('pictures');
    const t = readyToDesign(bp);
    const newest = git(bp.root, ['rev-parse', 'main']);
    let file = '';
    // The Architect names the picture its mockup draws.
    answer = (opts) => (isArchitect(bp, opts) ? design({ mockupScreen: file }) : null);
    const squad = new LiveSquad(bp) as unknown as Squad;
    const designed = squad.plan(t.id);

    await until('the Tester', () => runs.some((r) => r.opts.cwd === snapshotOf(bp, t.id)));
    // The design waits for the pictures: no Architect yet.
    await sleep(200);
    expect(architectRuns(bp)).toHaveLength(0);
    expect(readTicket(bp, t.id)!.status).toBe('Taking pictures of the screens as they are now, for the design');
    const tester = runs.find((r) => r.opts.cwd === snapshotOf(bp, t.id))!;
    file = savedFiles(await callTool(tester.opts.window!, 'take_screenshots', { shots: [{ page: '/' }] }))[0]!;
    expect(file).toBe(`${t.id.toLowerCase()}-before-1.png`);
    tester.end({ ok: true, structured: { shots: [{ criterion: 1, file, shows: 'not-shown', note: 'The page as it is.' }], offScreen: [] } });
    await designed;

    const [architect] = architectRuns(bp);
    expect(architect).toBeDefined();
    // Each picture, with its "done when", and the rule for the whole page with the change in place and marked.
    expect(architect!.opts.prompt).toContain(`${path.join(bp.proofDir, file)} (shows "It says new")`);
    expect(architect!.opts.prompt).toContain('the WHOLE page as it looks in that picture');
    expect(architect!.opts.prompt).toContain('never the new\n  part alone on an empty page. Mark the change clearly');
    // Nothing the picture shows may go missing without a mark.
    expect(architect!.opts.prompt).toContain('Keep everything else the picture shows, with the same\n  words and numbers: every menu entry, button, switch, badge and row of a list.');
    expect(architect!.opts.prompt).toContain('Where this ticket takes something away\n  or changes it, mark that too.');
    expect(architect!.opts.prompt).toContain(`- mockupScreen: the file name of the picture the mockup draws, one of: ${file}.`);
    expect(architect!.opts.addDirs).toContain(bp.proofDir);

    const after = readTicket(bp, t.id)!;
    expect(after.mockup).toBeTruthy();
    expect(after.mockupBefore).toBe(file);
    expect(after.beforeFrom).toBe(newest);
    expect(after.proof).toEqual([expect.objectContaining({ criterion: 'It says new', before: file, beforeLabel: 'Before' })]);
    expect(after.waiting?.kind).toBe('plan');
    expect(lines(bp, t.id)).toContain('Took 1 picture of the screens as they are now, for the design');
    // Their copy of the code goes once they are taken.
    expect(fs.existsSync(snapshotOf(bp, t.id))).toBe(false);
  }, 30_000);

  it('a Send back keeps the pictures, and a mockupScreen naming a picture squad-kit did not take is left out', async () => {
    const bp = await project('send-back');
    const t = readyToDesign(bp);
    let file = '';
    let screen = '';
    answer = (opts) => (isArchitect(bp, opts) ? design({ mockupScreen: screen || file }) : null);
    const squad = new LiveSquad(bp) as unknown as Squad;
    const designed = squad.plan(t.id);
    await until('the Tester', () => runs.some((r) => r.opts.cwd === snapshotOf(bp, t.id)));
    const tester = runs.find((r) => r.opts.cwd === snapshotOf(bp, t.id))!;
    file = savedFiles(await callTool(tester.opts.window!, 'take_screenshots', { shots: [{ page: '/' }] }))[0]!;
    tester.end({ ok: true, structured: { shots: [{ criterion: 1, file, shows: 'not-shown', note: 'The page as it is.' }], offScreen: [] } });
    await designed;
    expect(readTicket(bp, t.id)!.mockupBefore).toBe(file);

    // Sent back: no new pictures; the Architect has the same ones, and names one that does not exist.
    screen = 'somewhere-else.png';
    const testers = runs.length - architectRuns(bp).length;
    await squad.plan(t.id, 'Make the header blue');
    expect(runs.length - architectRuns(bp).length).toBe(testers);
    expect(architectRuns(bp)).toHaveLength(2);
    expect(architectRuns(bp)[1]!.opts.prompt).toContain(path.join(bp.proofDir, file));
    const after = readTicket(bp, t.id)!;
    expect(after.mockup).toBeTruthy();
    expect(after.mockupBefore).toBeUndefined();
    expect(after.proof?.[0]?.before).toBe(file);
  }, 30_000);

  it('the app does not start: the design goes on without a picture, and the activity says why', async () => {
    const app = await tinyApp();
    h.browser = fakeBrowser({ '/': { has: ['text:ok'] } }).module;
    const bp = liveProject('no-app', { start: 'exit 3', url: app.url });
    const t = readyToDesign(bp);
    answer = (opts) => (isArchitect(bp, opts) ? design() : null);
    await (new LiveSquad(bp) as unknown as Squad).plan(t.id);
    expectNoPicture(bp, t.id, NO_PICTURE.noApp);
    expect(fs.existsSync(snapshotOf(bp, t.id))).toBe(false);
  }, 30_000);

  it('the pictures take longer than their time: the design goes on without them, and the activity says so', async () => {
    const bp = await project('too-long');
    h.beforeMs = 1500;
    const t = readyToDesign(bp);
    // The Tester never answers.
    answer = (opts) => (isArchitect(bp, opts) ? design() : null);
    const started = Date.now();
    await (new LiveSquad(bp) as unknown as Squad).plan(t.id);
    expect(Date.now() - started).toBeLessThan(15_000);
    expectNoPicture(bp, t.id, NO_PICTURE.time);
    expect(NO_PICTURE.time).toMatch(/^Stopped the before screenshots after 8 minutes/);
  }, 30_000);

  it('no "done when" is proved on a screen: no picture is tried, and the activity says why', async () => {
    const bp = await project('no-screen');
    const t = readyToDesign(bp, [{ ...CRITERIA[0], proof: { kind: 'api' } }]);
    answer = (opts) => (isArchitect(bp, opts) ? design() : null);
    await (new LiveSquad(bp) as unknown as Squad).plan(t.id);
    expect(runs.filter((r) => !isArchitect(bp, r.opts))).toHaveLength(0);
    expectNoPicture(bp, t.id, NO_PICTURE.noScreen);
  }, 30_000);

  it('a project that cannot run on its own: no picture is tried, and the activity says why', async () => {
    const bp = liveProject('no-start');
    const t = readyToDesign(bp);
    answer = (opts) => (isArchitect(bp, opts) ? design() : null);
    await (new LiveSquad(bp) as unknown as Squad).plan(t.id);
    expect(runs.filter((r) => !isArchitect(bp, r.opts))).toHaveLength(0);
    expectNoPicture(bp, t.id, NO_PICTURE.cannotRun);
  }, 30_000);

  /** The design ran as before: the old mockup rule, no picture handed over, the reason on the activity. */
  function expectNoPicture(bp: ReturnType<typeof liveProject>, id: string, why: string) {
    const [architect] = architectRuns(bp);
    expect(architect).toBeDefined();
    expect(architect!.opts.prompt).toContain('- mockup: when screens is 1 or more');
    expect(architect!.opts.prompt).not.toContain('squad-kit took pictures of the screens');
    expect(architect!.opts.prompt).not.toContain('mockupScreen');
    expect(architect!.opts.addDirs ?? []).not.toContain(bp.proofDir);
    const after = readTicket(bp, id)!;
    expect(after.mockup).toBeTruthy();
    expect(after.mockupBefore).toBeUndefined();
    expect(after.beforeFrom).toBeUndefined();
    expect(after.waiting?.kind).toBe('plan');
    expect(lines(bp, id)).toContain(why);
  }
});

describe('at the build, the design pictures', () => {
  /** A ticket ready to build whose design took a picture of the code at `from`. */
  async function builtOn(name: string, change: boolean) {
    const app = await tinyApp();
    h.browser = fakeBrowser({ '/': { has: ['text:ok'] } }).module;
    const bp = liveProject(name, { start: app.start, url: app.url });
    const from = git(bp.root, ['rev-parse', 'main']);
    // Another story merged meanwhile changes the app.
    if (change) {
      fs.writeFileSync(path.join(bp.root, 'page.txt'), 'changed by another story');
      git(bp.root, ['commit', '-q', '-am', 'another story']);
    }
    const t = createTicket(bp, { title: 'Say new' });
    const wt = addWorktree(bp.root, t.id, 'main');
    const picture = `${t.id.toLowerCase()}-before-1.png`;
    fs.mkdirSync(bp.proofDir, { recursive: true });
    fs.writeFileSync(path.join(bp.proofDir, picture), 'the design picture');
    updateTicket(bp, t.id, (x) => {
      x.worktree = wt.dir;
      x.branch = wt.branch;
      x.baseCommit = wt.baseCommit;
      x.squad = null;
      x.criteria = CRITERIA as typeof x.criteria;
      x.steps = [{ title: 'Change the page', status: 'todo' }] as typeof x.steps;
      x.work = { steps: 1, tests: 0, screens: 1 };
      x.proof = [{ criterion: 'It says new', before: picture, after: '', beforeLabel: 'Before', afterLabel: 'After' }];
      x.mockupBefore = picture;
      x.beforeFrom = from;
    });
    answer = (opts) => (opts.cwd === wt.dir ? { ok: true, structured: { summary: 'Done' } } : null);
    return { bp, t: readTicket(bp, t.id)!, wt, picture };
  }

  // "Done when" 4, both halves in one test: the same app keeps the design pictures, a changed app gets new ones.
  it('the proof uses the design pictures while the app has not changed, and takes new before pictures when another story changed it', async () => {
    // The app is as it was at the design: the proof uses the design picture, and none is taken twice.
    const same = await builtOn('kept', false);
    const keeps = new LiveSquad(same.bp) as unknown as Squad;
    await keeps.build(same.t.id);
    expect(keeps.beforeShotsOf.has(same.t.id)).toBe(false);
    await sleep(300);
    expect(runs.some((r) => r.opts.cwd === snapshotOf(same.bp, same.t.id))).toBe(false);
    expect(readTicket(same.bp, same.t.id)!.proof).toEqual([expect.objectContaining({ before: same.picture, beforeLabel: 'Before' })]);
    expect(lines(same.bp, same.t.id)).toContain("The app has not changed since the design's before screenshots, so the proof uses them and takes none again");

    // Another story was merged since the design: new before pictures, of the app as it is now.
    const merged = await builtOn('retaken', true);
    const retakes = new LiveSquad(merged.bp) as unknown as Squad;
    await retakes.build(merged.t.id);
    expect(lines(merged.bp, merged.t.id)).toContain("The app changed since the design's before screenshots, for example another story was merged, so squad-kit takes them again for the proof");
    await until('the Tester', () => runs.some((r) => r.opts.cwd === snapshotOf(merged.bp, merged.t.id)));
    const tester = runs.find((r) => r.opts.cwd === snapshotOf(merged.bp, merged.t.id))!;
    expect(fs.readFileSync(path.join(snapshotOf(merged.bp, merged.t.id), 'page.txt'), 'utf8')).toBe('changed by another story');
    const file = savedFiles(await callTool(tester.opts.window!, 'take_screenshots', { shots: [{ page: '/' }] }))[0]!;
    tester.end({ ok: true, structured: { shots: [{ criterion: 1, file, shows: 'not-shown', note: 'The page as it is now.' }], offScreen: [] } });
    await retakes.beforeShotsOf.get(merged.t.id);
    expect(file).not.toBe(merged.picture);
    expect(readTicket(merged.bp, merged.t.id)!.proof).toEqual([expect.objectContaining({ before: file, beforeLabel: 'Before' })]);
  }, 40_000);

  it('stand for the proof when the code is the same: none are taken twice', async () => {
    const { bp, t, wt, picture } = await builtOn('same', false);
    const squad = new LiveSquad(bp) as unknown as Squad;
    await squad.build(t.id);
    expect(squad.beforeShotsOf.has(t.id)).toBe(false);
    await sleep(300);
    expect(runs.filter((r) => r.opts.cwd !== wt.dir)).toHaveLength(0);
    const after = readTicket(bp, t.id)!;
    expect(after.stage).toBe('test');
    expect(after.proof).toEqual([expect.objectContaining({ before: picture, beforeLabel: 'Before' })]);
    expect(after.beforeFrom).toBeUndefined();
    expect(lines(bp, t.id)).toContain("The app has not changed since the design's before screenshots, so the proof uses them and takes none again");
  }, 30_000);

  it('are taken again when the app changed meanwhile, and the design keeps its picture', async () => {
    const { bp, t, picture } = await builtOn('changed', true);
    const squad = new LiveSquad(bp) as unknown as Squad;
    await squad.build(t.id);
    expect(lines(bp, t.id)).toContain("The app changed since the design's before screenshots, for example another story was merged, so squad-kit takes them again for the proof");
    // New ones are taken beside the build, from the code the build starts from.
    expect(squad.beforeShotsOf.has(t.id)).toBe(true);
    await until('the Tester', () => runs.some((r) => r.opts.cwd === snapshotOf(bp, t.id)));
    const tester = runs.find((r) => r.opts.cwd === snapshotOf(bp, t.id))!;
    expect(fs.readFileSync(path.join(snapshotOf(bp, t.id), 'page.txt'), 'utf8')).toBe('changed by another story');
    const after = readTicket(bp, t.id)!;
    expect(after.proof ?? []).toEqual([]);
    expect(after.beforeFrom).toBeUndefined();
    // The picture "How it will look" shows is never deleted.
    expect(after.mockupBefore).toBe(picture);
    expect(fs.existsSync(path.join(bp.proofDir, picture))).toBe(true);

    const [file] = savedFiles(await callTool(tester.opts.window!, 'take_screenshots', { shots: [{ page: '/' }] }));
    expect(file).not.toBe(picture);
    tester.end({ ok: true, structured: { shots: [{ criterion: 1, file, shows: 'not-shown', note: 'The page as it is now.' }], offScreen: [] } });
    await squad.beforeShotsOf.get(t.id);
    expect(readTicket(bp, t.id)!.proof).toEqual([expect.objectContaining({ before: file })]);
    expect(fs.existsSync(path.join(bp.proofDir, picture))).toBe(true);
  }, 30_000);
});

describe('the same code', () => {
  it('is the same commit, or two commits with the very same files', () => {
    const dir = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-same-code-'))));
    try {
      fs.writeFileSync(path.join(dir, 'page.txt'), 'old');
      git(dir, ['init', '-q', '-b', 'main']);
      git(dir, ['add', '-A']);
      git(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'one']);
      const one = git(dir, ['rev-parse', 'HEAD']);
      git(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'merge with nothing new']);
      const same = git(dir, ['rev-parse', 'HEAD']);
      fs.writeFileSync(path.join(dir, 'page.txt'), 'new');
      git(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-am', 'changed']);
      const changed = git(dir, ['rev-parse', 'HEAD']);
      expect(sameCode(dir, one, one)).toBe(true);
      expect(sameCode(dir, one, same)).toBe(true);
      expect(sameCode(dir, one, changed)).toBe(false);
      expect(sameCode(dir, 'f'.repeat(40), changed)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
