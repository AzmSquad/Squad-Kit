import fs from 'node:fs';
import path from 'node:path';
import { addActivity, readTicket } from '../../board/store.js';
import type { ProofShot, Ticket } from '../../board/types.js';
import { runCommand, tail } from '../checks.js';
import { samePicture, shotSizeOf } from '../proof-check.js';
import type { ShotSize } from '../shots.js';
import { addSnapshot, dropSnapshot, git, latestBase } from '../git.js';
import { repoFor } from '../repos.js';
import { appCopyOf } from '../copies.js';
import { explainError } from '../../board/problem.js';
import { runsAsProduct } from '../../board/parts.js';
import { runsEnded } from '../leftovers.js';
import { makeMain } from '../proof-verdict.js';
import { fetchBase } from '../handover.js';
import { picturesNeeded } from '../proof-kinds/lines.js';
import { BEFORE_SHOTS_MS } from './limits.js';
import { projectRoot, STOPPED } from './shared.js';
import type { LiveSquad } from './squad.js';

/** The step "before" pictures are for: the design's come first and serve the proof too; the build's run beside it. */
export type BeforeFor = 'design' | 'build';

/** Why the design goes on without a picture of the screen as it is now, in the person's words. */
export const NO_PICTURE = {
  noApp: 'Could not take the before screenshots, as the app could not start, so the design goes on without a picture of the screen',
  time: 'Stopped the before screenshots after 8 minutes, so the design goes on without a picture of the screen',
  cannotRun: 'No before screenshots for the design: this project cannot run on its own here, so the design goes on without a picture of the screen',
  noScreen: 'No before screenshots for the design: no "done when" is proved on a screen, so the design goes on without a picture',
  none: 'The Tester found no screen to take as it is now, so the design goes on without a picture of the screen',
};

/** Two commits hold the very same code: the same commit, or the same files in both. */
export function sameCode(dir: string, a: string, b: string): boolean {
  if (a === b) return true;
  const tree = (c: string) => git(dir, ['rev-parse', '--verify', '-q', `${c}^{tree}`], { allowFail: true });
  const x = tree(a);
  return Boolean(x) && x === tree(b);
}

/** The "before" screenshots, taken at the design or beside the build, and pairing them with the "after" ones. */
export const beforePart = {
  /** The main after is the very same picture as the before, where both were taken of the screen. */
  sameAsBefore(this: LiveSquad, p: ProofShot): boolean {
    if (p.beforeLabel !== 'Before' || !p.before || !p.after || p.before === p.after) return false;
    try {
      return samePicture(fs.readFileSync(path.join(this.bp.proofDir, p.before)), fs.readFileSync(path.join(this.bp.proofDir, p.after)));
    } catch {
      // A picture removed meanwhile is missing from the proof, which says so on its own.
      return false;
    }
  },

  /**
   * The before pairs with the main picture, and an after the same as the before shows nothing: when the main one is the
   * same and another of the row's is not, that other one becomes the main one. No picture is lost, and a retake that
   * adds a real change is not held back by the old main picture.
   */
  pairWithBefore(this: LiveSquad, row: ProofShot): void {
    if (!row.more?.length || !this.sameAsBefore(row)) return;
    const at = row.more.findIndex((m) => !this.sameAsBefore({ ...row, after: m.after }));
    if (at >= 0) makeMain(row, at);
  },

  /** The size of each "done when"'s before picture, by its words, so the after picture it pairs with can match. */
  beforeSizes(this: LiveSquad, t: Ticket): Record<string, ShotSize | 'tablet'> {
    const rows = (t.proof ?? []).filter((p) => p.before && p.beforeLabel !== 'New screen');
    return Object.fromEntries(rows.flatMap((p) => {
      const size = shotSizeOf(path.join(this.bp.proofDir, p.before));
      return size ? [[p.criterion, size]] : [];
    }));
  },

  /** True when two saved pictures are the same file, or have the very same bytes. */
  sameFile(this: LiveSquad, a: string, b: string): boolean {
    if (a === b) return true;
    try {
      return fs.readFileSync(path.join(this.bp.proofDir, a)).equals(fs.readFileSync(path.join(this.bp.proofDir, b)));
    } catch {
      return false;
    }
  },

  /**
   * The "before" screenshots, beside the build or at the start of the design: from a copy of the code at `from` (the
   * ticket's base by default), so they show the app as it was while the Builder changes the ticket's own copy. They
   * stop after 8 minutes, or on the ticket's Stop, and say so when they could not be taken, in the words of the step
   * they are for. The copy is removed after.
   */
  shootBefore(this: LiveSquad, id: string, from?: string, forStep: BeforeFor = 'build'): void {
    const key = `__before:${id}`;
    if (this.running.has(key)) return;
    let ended = () => {};
    this.beforeShotsOf.set(id, new Promise<void>((resolve) => (ended = resolve)));
    const done = () => {
      this.beforeShotsOf.delete(id);
      ended();
    };
    this.launch(key, () => this.beforeShots(id, key, from ?? readTicket(this.bp, id)!.baseCommit!, forStep).finally(done));
    // Held (the usage limit, the board pausing): nothing runs, and nothing may wait for it.
    if (!this.running.has(key)) done();
  },

  /**
   * The design's "before" pictures, before the Architect starts: the newest base code, up to 8 minutes. With none, the
   * activity says why in plain words, and the design goes on as before (BUG-5).
   */
  async beforeForDesign(this: LiveSquad, id: string): Promise<void> {
    const t = readTicket(this.bp, id)!;
    const meta = this.meta();
    const repo = repoFor(meta, t);
    const say = (text: string): void => void this.update(id, (x) => addActivity(x, 'tester', text));
    // A fresh design starts from no picture: the ones of an earlier spec showed other "done when".
    this.update(id, (x) => {
      delete x.proof;
      delete x.mockupBefore;
      delete x.beforeFrom;
    });
    if (!picturesNeeded(t, true)) return say(NO_PICTURE.noScreen);
    if (!repo.commands.start?.trim() || !repo.commands.url?.trim() || meta.scan?.empty || runsAsProduct(meta)) return say(NO_PICTURE.cannotRun);
    let from: string;
    try {
      from = latestBase(path.join(projectRoot(this.bp), repo.path), repo.base, await fetchBase(this.bp, t)).sha;
    } catch (err) {
      this.log('warn', `Could not find the newest code for the design's before screenshots: ${(err as Error).message}`, id);
      return say(NO_PICTURE.noApp);
    }
    this.update(id, (x) => (x.status = 'Taking pictures of the screens as they are now, for the design'));
    this.shootBefore(id, from, 'design');
    // Waiting is the design step working, not hanging.
    const beat = setInterval(() => this.dog.beat(id), 20_000);
    try {
      await this.beforeShotsOf.get(id);
    } finally {
      clearInterval(beat);
    }
    this.goOn(id);
  },

  /**
   * At the build: the design's "before" pictures stand for the proof while the code they show is the code the build
   * starts from, so none are taken twice. When it changed (another story was merged meanwhile), their rows go and the
   * build takes new ones; the files stay, so "How it will look" still shows the design's picture (BUG-5.1).
   */
  keepDesignBefore(this: LiveSquad, id: string): void {
    const t = readTicket(this.bp, id)!;
    if (!t.beforeFrom) return;
    const rows = (t.proof ?? []).filter((p) => p.before && p.beforeLabel === 'Before');
    const here = fs.existsSync(t.worktree ?? '') ? t.worktree! : path.join(projectRoot(this.bp), repoFor(this.meta(), t).path);
    const same = Boolean(t.baseCommit) && rows.length > 0 && rows.every((p) => fs.existsSync(path.join(this.bp.proofDir, p.before))) && sameCode(here, t.beforeFrom, t.baseCommit!);
    this.update(id, (x) => {
      delete x.beforeFrom;
      if (same) return addActivity(x, 'tester', "The app has not changed since the design's before screenshots, so the proof uses them and takes none again");
      x.proof = x.proof?.filter((p) => p.after);
      if (!x.proof?.length) delete x.proof;
      addActivity(x, 'tester', "The app changed since the design's before screenshots, for example another story was merged, so squad-kit takes them again for the proof");
    });
  },

  async beforeShots(this: LiveSquad, id: string, key: string, from: string, forStep: BeforeFor = 'build'): Promise<void> {
    // Their own Stop: the ticket's Stop (whichever step runs then), the board closing, or the time running out.
    const own = this.stops.get(key)!;
    let cutOff = false;
    const timer = setTimeout(() => {
      cutOff = true;
      own.abort();
    }, BEFORE_SHOTS_MS);
    const t = readTicket(this.bp, id)!;
    const repo = appCopyOf(this.meta(), t)?.repo ?? repoFor(this.meta(), t);
    const root = path.join(projectRoot(this.bp), repo.path);
    let dir: string | null = null;
    try {
      dir = await addSnapshot(root, `${id.toLowerCase()}-before`, from, { signal: own.signal });
      const setup = repo.commands.setup?.trim();
      if (setup) {
        const r = await runCommand(dir, setup, BEFORE_SHOTS_MS, { signal: own.signal, onHealed: (detail) => this.healed(id, detail), ...(this.guardFor(dir, id) ? { guard: this.guardFor(dir, id)! } : {}) });
        if (own.signal.aborted) throw new Error(STOPPED);
        if (!r.ok) throw new Error(`setting up a copy of the code as it was failed (${setup}): ${tail(r.output, 3)}`);
      }
      const left = (await this.screens(id, 'before', { cwd: dir, job: key, signal: own.signal })).problems;
      if (left.length) this.update(id, (x) => addActivity(x, 'tester', `Left out before screenshots that did not pass squad-kit's check: ${left.map((b) => b.text).join(' ')}`));
      if (forStep === 'design') {
        this.update(id, (x) => {
          const n = (x.proof ?? []).filter((p) => p.before && p.beforeLabel === 'Before').length;
          if (n) x.beforeFrom = from;
          addActivity(x, 'tester', n ? `Took ${n} ${n === 1 ? 'picture' : 'pictures'} of the screens as they are now, for the design` : NO_PICTURE.none);
        });
      }
    } catch (err) {
      // A Stop, or the board closing, says so elsewhere.
      if (cutOff || !own.signal.aborted) {
        // The exact words go to the app log; the activity says it plainly.
        const e = explainError(err);
        if (!cutOff) this.log('warn', `Could not take the before screenshots: ${[e.what, e.detail].filter(Boolean).join(': ')}`, id);
        const design = forStep === 'design';
        this.update(id, (x) =>
          addActivity(x, 'tester', design ? (cutOff ? NO_PICTURE.time : NO_PICTURE.noApp) : cutOff ? 'Stopped the before screenshots after 8 minutes, so the proof shows the screens after the change only' : 'Could not take the before screenshots, so the proof shows the screens after the change only'),
        );
      }
    } finally {
      clearTimeout(timer);
      if (dir) {
        // Nothing the before screenshots started outlives their copy.
        await runsEnded([dir], 6000);
        await this.clearCopies([dir], {}, id).catch(() => undefined);
        await dropSnapshot(root, dir);
      }
    }
  },
};
