import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeTool, pathLessTools } from './support/fake-tool.js';

/** A made-up program is the one that runs, on every system: a test that got the real gh would use the person's sign-in. */

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-fake tool-'));
  vi.stubEnv('PATH', `${dir}${path.delimiter}${process.env.PATH}`);
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('a made-up program', () => {
  it('runs by its name, with its words, its input and its exit code', () => {
    fakeTool(dir, 'made-up', '#!/bin/sh\nfor a in "$@"; do printf "[%s]" "$a"; done\ncat\necho oops >&2\nexit 3\n');
    const r = spawnSync('made-up', ['--version', 'two words', '', 'a"b', "it's", 'C:\\x\\', '*', 'HEAD^{commit}', ':/'], { input: 'typed', encoding: 'utf8' });
    expect(r).toMatchObject({ status: 3, stdout: `[--version][two words][][a"b][it's][C:\\x\\][*][HEAD^{commit}][:/]typed`, stderr: 'oops\n' });
  });

  it('comes before the real one, and gh and az are made up in every test file', () => {
    expect(spawnSync('gh', ['auth', 'token'], { encoding: 'utf8' })).toMatchObject({ status: 1, stderr: 'not signed in (test)\n' });
    expect(spawnSync('az', ['account', 'show'], { encoding: 'utf8' }).stderr).toContain('(test)');
    fakeTool(dir, 'gh', '#!/bin/sh\necho mine\n');
    expect(execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' })).toBe('mine\n');
  });

  it('ends with what it started when it is stopped', async () => {
    fakeTool(dir, 'slow', `#!/bin/sh\necho up\nsleep 2\necho late > "${dir.split(path.sep).join('/')}/late"\n`);
    const child = spawn('slow', [], { stdio: ['ignore', 'pipe', 'ignore'], detached: process.platform !== 'win32' });
    await new Promise((r) => child.stdout.once('data', r));
    if (process.platform === 'win32') child.kill();
    else process.kill(-child.pid!, 'SIGTERM');
    await new Promise((r) => setTimeout(r, 2500));
    expect(fs.existsSync(path.join(dir, 'late'))).toBe(false);
  });

  it('can be taken off the PATH, and the rest stays', () => {
    // Each in a folder of its own: on Linux the real gh and git share one, and it would go with both.
    const other = path.join(dir, 'other');
    fs.mkdirSync(other);
    fakeTool(dir, 'taken-off', '#!/bin/sh\necho here\n');
    fakeTool(other, 'kept', '#!/bin/sh\necho here\n');
    vi.stubEnv('PATH', `${other}${path.delimiter}${process.env.PATH}`);
    expect(spawnSync('taken-off', [], { encoding: 'utf8' }).stdout).toBe('here\n');
    vi.stubEnv('PATH', pathLessTools(['taken-off']));
    expect(spawnSync('taken-off').error).toMatchObject({ code: 'ENOENT' });
    expect(spawnSync('kept', [], { encoding: 'utf8' }).stdout).toBe('here\n');
  });
});
