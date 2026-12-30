import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { endGroup, holdTree, treesReady } from '../src/engine/process-group.js';

/**
 * On Windows taskkill loses a program whose own starter has ended, so what a check or a commit hook left went on running.
 * Real programs and the real cmd.exe here: only Windows has the trouble, so only Windows runs these.
 */

const CMD = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'cmd.exe');
let dir: string;
let started: number[];

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-jobs-'));
  started = [];
  await treesReady();
});

afterEach(async () => {
  for (const pid of started) if (runs(pid)) process.kill(pid);
  await vi.waitFor(() => fs.rmSync(dir, { recursive: true, force: true }), { timeout: 5000 });
});

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** A command that ends at once and leaves a program running, with that program's number. */
async function leaves(detached: boolean): Promise<{ child: ChildProcess; left: number }> {
  const pidFile = path.join(dir, 'left.pid');
  fs.writeFileSync(path.join(dir, 'left.cjs'), `require('fs').writeFileSync('left.pid', String(process.pid)); setTimeout(() => {}, 60_000);`);
  fs.writeFileSync(path.join(dir, 'start.cjs'), `require('child_process').spawn(process.execPath, ['left.cjs'], { stdio: 'ignore', detached: true }).unref();`);
  const child = holdTree(spawn(CMD, ['/d', '/c', detached ? 'node start.cjs' : 'start /b node left.cjs'], { cwd: dir, stdio: 'ignore' }));
  await new Promise((r) => child.once('exit', r));
  const left = await vi.waitFor(() => Number(fs.readFileSync(pidFile, 'utf8')) || Promise.reject(new Error('not started yet')), { timeout: 10_000 });
  started.push(left);
  return { child, left };
}

describe.runIf(process.platform === 'win32')('what a command leaves running on Windows', () => {
  it('ends with it, though the program that started it is gone', async () => {
    const { child, left } = await leaves(false);
    expect(runs(left)).toBe(true);
    endGroup(child);
    await vi.waitFor(() => expect(runs(left)).toBe(false), { timeout: 8000, interval: 100 });
  });

  it('goes on when it left on purpose, with no console, as a daemon does', async () => {
    const { child, left } = await leaves(true);
    endGroup(child);
    await new Promise((r) => setTimeout(r, 2000));
    expect(runs(left)).toBe(true);
  });

  it('is not touched while nobody ends the command', async () => {
    const { left } = await leaves(false);
    await new Promise((r) => setTimeout(r, 1000));
    expect(runs(left)).toBe(true);
  });
});
