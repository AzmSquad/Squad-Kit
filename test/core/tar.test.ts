import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tarProgram } from '../../src/core/tar.js';

describe('the tar squad-kit unpacks with', () => {
  let windows: string;

  beforeEach(() => {
    windows = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-tar-'));
  });

  afterEach(() => {
    fs.rmSync(windows, { recursive: true, force: true });
  });

  it("on Windows is Windows' own, by its full path, whatever comes first on the PATH", () => {
    const own = path.join(windows, 'System32', 'tar.exe');
    fs.mkdirSync(path.dirname(own));
    fs.writeFileSync(own, '');
    expect(tarProgram('win32', { SystemRoot: windows, PATH: 'C:/Program Files/Git/usr/bin' })).toBe(own);
  });

  it('is the one on the PATH on a Windows without its own, and on every other system', () => {
    expect(tarProgram('win32', { SystemRoot: windows })).toBe('tar');
    expect(tarProgram('darwin', { SystemRoot: windows })).toBe('tar');
    expect(tarProgram('linux', {})).toBe('tar');
  });
});
