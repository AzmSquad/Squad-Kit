import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cached } from '../src/board/read-cache.js';
import { moveFolder } from '../src/engine/folders.js';
import { addSnapshot, dropSnapshot } from '../src/engine/git.js';

let tmp: string;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-folders-')));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
});

describe('a folder Windows still holds', () => {
  const refuse = (times: number, code: string) => {
    let n = 0;
    return { count: () => n, rename: () => { if (n++ < times) throw Object.assign(new Error(code), { code }); } };
  };

  it('is tried again until the program lets go of it', async () => {
    const r = refuse(2, 'EBUSY');
    await moveFolder('a', 'b', { platform: 'win32', rename: r.rename });
    expect(r.count()).toBe(3);
  });

  it('is given up after a while, and at once for any other reason or on another system', async () => {
    await expect(moveFolder('a', 'b', { platform: 'win32', rename: refuse(99, 'EPERM').rename, heldMs: 300 })).rejects.toThrow('EPERM');
    for (const [platform, code] of [['win32', 'ENOENT'], ['darwin', 'EACCES']] as const) {
      const r = refuse(99, code);
      await expect(moveFolder('a', 'b', { platform, rename: r.rename })).rejects.toThrow(code);
      expect(r.count()).toBe(1);
    }
  });

  it('a throwaway copy goes even while a program that is just ending still works in it', async () => {
    const project = path.join(tmp, 'app');
    fs.mkdirSync(project);
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: project, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(project, 'a.txt'), 'a');
    git('add', 'a.txt');
    git('commit', '-qm', 'one');
    const dir = await addSnapshot(project, 'ap-1-before', git('rev-parse', 'HEAD'));
    const held = spawn(process.execPath, ['-e', 'console.log("in");setTimeout(() => {}, 1500)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise((r) => held.stdout.once('data', r));
    await dropSnapshot(project, dir);
    expect(fs.existsSync(dir)).toBe(false);
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
  }, 30_000);
});

describe('two quick saves of a file', () => {
  it('are told apart when they have the same time and size', () => {
    const file = path.join(tmp, 'a.yaml');
    const at = new Date('2026-01-01T00:00:00Z');
    const save = (text: string) => {
      fs.writeFileSync(`${file}.tmp`, text);
      fs.utimesSync(`${file}.tmp`, at, at);
      fs.renameSync(`${file}.tmp`, file);
    };
    const read = () => cached(`t:${file}`, [file], () => fs.readFileSync(file, 'utf8'));
    save('one');
    expect(read()).toBe('one');
    save('two');
    expect(read()).toBe('two');
  });
});
