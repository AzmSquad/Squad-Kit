import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cmdLine, npmCommand } from '../src/modules/playwright/npm-command.js';

/**
 * How squad-kit starts npm for its screenshot browser (#49): npm's own script with the same Node, with no shell, so a
 * space in C:\Program Files or in a home folder never splits a path. Only a lone npm.cmd goes through cmd.exe, as one
 * line squad-kit quoted itself.
 */

const ARGS = ['install', 'playwright-core@1.64.1', '--save-exact', '--loglevel=error'];

function only(...files: string[]) {
  return (f: string) => files.includes(f);
}

describe('npm for the screenshot browser', () => {
  it('on Windows runs npm-cli.js beside node.exe with that node.exe, and no shell', () => {
    const node = 'C:\\Program Files\\nodejs\\node.exe';
    const script = 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js';
    const c = npmCommand(ARGS, { node, platform: 'win32', exists: only(script, 'C:\\Program Files\\nodejs\\npm.cmd') });
    expect(c).toEqual({ file: node, args: [script, ...ARGS] });
  });

  it('on Windows with only npm.cmd beside node.exe, quotes its path in one cmd.exe line', () => {
    const c = npmCommand(ARGS, { node: 'C:\\Program Files\\nodejs\\node.exe', platform: 'win32', exists: only('C:\\Program Files\\nodejs\\npm.cmd') });
    expect(c).toEqual({ file: '"C:\\Program Files\\nodejs\\npm.cmd" install playwright-core@1.64.1 --save-exact --loglevel=error', args: [], shell: true });
  });

  it('on Windows with npm nowhere beside node.exe, uses npm.cmd from PATH', () => {
    const c = npmCommand(['install'], { node: 'C:\\Tools\\node.exe', platform: 'win32', exists: () => false });
    expect(c).toEqual({ file: 'npm.cmd install', args: [], shell: true });
  });

  it('on a Mac or Linux runs npm-cli.js from lib beside bin, then npm beside node, then npm on PATH', () => {
    const node = '/home/a b/.nvm/versions/node/v24.15.0/bin/node';
    const script = '/home/a b/.nvm/versions/node/v24.15.0/lib/node_modules/npm/bin/npm-cli.js';
    expect(npmCommand(ARGS, { node, platform: 'linux', exists: only(script) })).toEqual({ file: node, args: [script, ...ARGS] });
    const beside = '/home/a b/.nvm/versions/node/v24.15.0/bin/npm';
    expect(npmCommand(ARGS, { node, platform: 'darwin', exists: only(beside) })).toEqual({ file: beside, args: ARGS });
    expect(npmCommand(ARGS, { node, platform: 'linux', exists: () => false })).toEqual({ file: 'npm', args: ARGS });
  });

  it('quotes a part with a space, a quote or a character cmd.exe acts on, and leaves plain ones', () => {
    expect(cmdLine('npm.cmd', ['a b', 'x&y', 'say "hi"', '', '--x=1'])).toBe('npm.cmd "a b" "x&y" "say ""hi""" "" --x=1');
  });

  // Where npm's own script sits beside this Node (not Homebrew or Debian), and links need no rights (not Windows).
  const real = npmCommand([]);
  it.skipIf(real.file !== process.execPath || process.platform === 'win32')('runs a real npm whose Node and npm-cli.js sit in a folder with a space, with no shell', async () => {
    const top = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-npm-'));
    try {
      // This computer's own Node and npm, linked into a "Program Files" folder.
      const node = path.join(top, 'Program Files', 'bin', 'node');
      const npmDir = path.join(top, 'Program Files', 'lib', 'node_modules', 'npm');
      fs.mkdirSync(path.dirname(node), { recursive: true });
      fs.mkdirSync(path.dirname(npmDir), { recursive: true });
      fs.symlinkSync(process.execPath, node);
      fs.symlinkSync(path.resolve(real.args[0]!, '..', '..'), npmDir);
      const c = npmCommand(['--version'], { node });
      expect(c).toEqual({ file: node, args: [path.join(npmDir, 'bin', 'npm-cli.js'), '--version'] });
      const out = await new Promise<string>((resolve, reject) => execFile(c.file, c.args, { cwd: top }, (err, stdout) => (err ? reject(err) : resolve(stdout))));
      expect(out.trim()).toMatch(/^\d+\.\d+\.\d+/);
    } finally {
      fs.rmSync(top, { recursive: true, force: true });
    }
  });
});
