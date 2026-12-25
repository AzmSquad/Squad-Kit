import fs from 'node:fs';
import path from 'node:path';

/** The folder itself or the nearest one above it that is there: what the disk is asked about. */
export function nearestFolder(dir: string): string {
  let at = path.resolve(dir);
  while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at);
  return at;
}

/** Windows refuses to move a folder while a program still works in it or has a file of it open. */
const HELD = new Set(['EBUSY', 'EPERM', 'EACCES']);
/** A program that was just stopped lets go within a moment; a virus scan of new files can take a little longer. */
const HELD_MS = 10_000;

/**
 * Moves a folder in one step. On Windows, one that is still held is tried again for a while, as a program squad-kit
 * just stopped can take a moment to let go of it. Anywhere else a refusal is final at once.
 */
export async function moveFolder(from: string, to: string, o: { platform?: NodeJS.Platform; rename?: typeof fs.renameSync; heldMs?: number } = {}): Promise<void> {
  const until = Date.now() + (o.heldMs ?? HELD_MS);
  for (;;) {
    try {
      return (o.rename ?? fs.renameSync)(from, to);
    } catch (err) {
      const held = (o.platform ?? process.platform) === 'win32' && HELD.has((err as NodeJS.ErrnoException).code ?? '');
      if (!held || Date.now() >= until) throw err;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
}
