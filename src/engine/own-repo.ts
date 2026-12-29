import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { squadHome } from '../core/home.js';

/** Which repo a folder belongs to, read from the disk alone: git itself answers for whatever repo it finds above. */

/** The folder as the disk names it: links followed, and on Windows one spelling for `c:/x`, `C:\x` and short names. */
function onDisk(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

/** True when two paths are one folder. git writes `C:/x` on Windows where Node writes `C:\x`. */
export function sameFolder(a: string, b: string): boolean {
  return onDisk(a) === onDisk(b);
}

function holds(top: string, place: string): boolean {
  const rel = path.relative(top, onDisk(place));
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * The environment to stage everything in a folder with, so nothing outside its own repo is ever taken. A copy that lost
 * its `.git` sits in whatever repo is above it: with a repo at the home folder, `git add -A` would take the person's
 * keys and sign-ins. A folder with its own `.git` keeps git from looking above it, even when it goes away meanwhile. A
 * folder inside a project's repo may use that repo; one above the home folder or squad-kit's own folder is refused.
 */
export function ownRepoOnly(dir: string, env: Record<string, string> = {}): Record<string, string> {
  const real = onDisk(dir);
  if (fs.existsSync(path.join(real, '.git'))) return { ...env, GIT_CEILING_DIRECTORIES: path.dirname(real) };
  for (let top = path.dirname(real); top !== path.dirname(top); top = path.dirname(top)) {
    if (!fs.existsSync(path.join(top, '.git'))) continue;
    if (!holds(top, os.homedir()) && !holds(top, squadHome())) return env;
    throw new Error(`The folder ${dir} has lost its link to the project's git, so squad-kit saved nothing from it. Its files are still there. An engineer can look at it.`);
  }
  return env;
}
