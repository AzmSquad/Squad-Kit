import os from 'node:os';
import path from 'node:path';
import { git, realOf } from './git.js';

/**
 * A git repo whose top is the home folder or a folder above it: a git init run there by mistake, or a repo of settings
 * files, not a project. It holds every folder under it, so it never counts as a project's repo (#43): New project and
 * Add project give the project a repo of its own. Links are resolved first, so /var and /private/var on a Mac are one.
 */
export function holdsHome(top: string): boolean {
  const rel = path.relative(realOf(top), realOf(os.homedir()));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** The top of the repo a folder is in, or null when it is in none, or only in a repo at the home folder or above it. */
export function projectRepoTop(dir: string): string | null {
  const top = git(dir, ['rev-parse', '--show-toplevel'], { allowFail: true });
  return top && !holdsHome(top) ? top : null;
}

/** True when the folder is in a git repo that can be a project's: not only in one at the home folder or above it. */
export function inProjectRepo(dir: string): boolean {
  return projectRepoTop(dir) !== null;
}
