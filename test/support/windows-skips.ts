import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Why a test skips on Windows, for `it.skipIf(...)`. Each name is the reason. On a Mac and Linux they are all false, and the
 * tests run there. A test that fails on Windows for any other reason is not skipped: it may have found a bug.
 */
const WINDOWS = process.platform === 'win32';

/** It tests squad-kit's guard (Seatbelt on a Mac, bubblewrap on Linux), or what only a command in the guard gets. Windows has no guard yet. */
export const noGuardHere = WINDOWS;

/** It acts out a Mac, with a Mac's folders and tools. Windows joins paths its own way, so the made-up Mac is not found. */
export const actsOutAMac = WINDOWS;

/** It needs what only a Mac and Linux have: file permissions, a signal a program can ignore, or a run bit on a script. */
export const needsPosix = WINDOWS;

/** It makes a link to a file. Windows lets only some people do that (an administrator, or with Developer Mode on): it runs for them. */
export const cannotLink = WINDOWS && !linkWorks();

function linkWorks(): boolean {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-link-'));
  try {
    fs.symlinkSync(path.join(dir, 'a'), path.join(dir, 'b'));
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
