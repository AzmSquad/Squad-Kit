import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { addWorktree, copyGitDir, stageAll, stageAllLater } from '../src/engine/git.js';
import { ownRepoOnly, sameFolder } from '../src/engine/own-repo.js';

/** squad-kit saves a folder's work in that folder's own repo, never in one above it, and knows its own copies. */

let tmp: string;
let above: string;
let project: string;
const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
const staged = (dir: string) => sh(dir, 'diff', '--cached', '--name-only').split('\n').filter(Boolean).sort();

function repo(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  sh(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  sh(dir, 'add', 'a.txt');
  sh(dir, 'commit', '-qm', 'first');
}

beforeEach(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-own-repo-')));
  // As on a computer whose home folder is a git repo: squad-kit's folder, with the stories' copies, is inside it.
  above = path.join(tmp, 'person');
  repo(above);
  fs.writeFileSync(path.join(above, 'private-key'), 'secret\n');
  vi.stubEnv('SQUAD_KIT_HOME', path.join(above, '.squad-kit'));
  project = path.join(tmp, 'project');
  repo(project);
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("saving a story's work", () => {
  it('a copy that lost its .git saves nothing, and takes nothing from the repo above it', async () => {
    const { dir } = await addWorktree(project, 'AP-1', 'main');
    fs.writeFileSync(path.join(dir, 'work.txt'), 'work\n');
    fs.rmSync(path.join(dir, '.git'));
    expect(() => stageAll(dir)).toThrow(/lost its link to the project's git/);
    await expect(stageAllLater(dir)).rejects.toThrow(/lost its link to the project's git/);
    expect(staged(above)).toEqual([]);
    expect(fs.readFileSync(path.join(dir, 'work.txt'), 'utf8')).toBe('work\n');
  });

  it('a .git that goes away while git is on its way is not looked for above either', async () => {
    const { dir } = await addWorktree(project, 'AP-1', 'main');
    const env = ownRepoOnly(dir);
    fs.rmSync(path.join(dir, '.git'));
    expect(() => execFileSync('git', ['add', '-A', '--', ':/'], { cwd: dir, env: { ...process.env, ...env }, stdio: 'pipe' })).toThrow(/not a git repository/);
    expect(staged(above)).toEqual([]);
  });

  it('a copy with its .git is saved as before, from its top or from a folder in it', async () => {
    const { dir } = await addWorktree(project, 'AP-1', 'main');
    fs.mkdirSync(path.join(dir, 'app'));
    fs.writeFileSync(path.join(dir, 'app', 'b.txt'), 'b\n');
    fs.writeFileSync(path.join(dir, 'c.txt'), 'c\n');
    stageAll(path.join(dir, 'app'));
    expect(staged(dir)).toEqual(['app/b.txt', 'c.txt']);
    sh(dir, 'reset', '-q');
    await stageAllLater(dir);
    expect(staged(dir)).toEqual(['app/b.txt', 'c.txt']);
  });
});

describe("a story's own copy", () => {
  it('is known as one of this repo, however its path is written', async () => {
    const { dir } = await addWorktree(project, 'AP-1', 'main');
    expect(copyGitDir(project, dir)).toBeTruthy();
    const other = path.join(tmp, 'other');
    repo(other);
    expect(copyGitDir(other, dir)).toBeNull();
    // git answers with forward slashes on Windows too.
    expect(sameFolder(dir, dir.split(path.sep).join('/'))).toBe(true);
    expect(sameFolder(dir, project)).toBe(false);
  });
});
