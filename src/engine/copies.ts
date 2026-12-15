import fs from 'node:fs';
import path from 'node:path';
import { partsOf, partsToRun, repoLabel } from '../board/parts.js';
import type { BoardMeta, RepoInfo, Ticket } from '../board/types.js';
import { worktreeRoot } from './git.js';
import { repoFor, reposOf } from './repos.js';

/**
 * A story's copies of the code. On a project with one repo, `Ticket.worktree` is the only copy and the folder agents work
 * in. On a workspace of several repos, a story gets a folder of its own, with one copy for each repo it changes, side by
 * side under the repo's own name: `Ticket.worktree` is the first of them, and `Ticket.copies` holds the others.
 */

export interface CopyOf {
  repo: RepoInfo;
  dir: string;
  baseCommit?: string;
  /** What a person calls it: the part's name, or the repo's folder before the Architect named the parts. */
  label: string;
}

/** Every copy the story has now, the first one first. None before the story has any. */
export function copiesOf(meta: BoardMeta, t: Ticket): CopyOf[] {
  if (!t.worktree) return [];
  const first = repoFor(meta, t);
  const named = (repo: RepoInfo, dir: string, baseCommit?: string): CopyOf => ({ repo, dir, ...(baseCommit ? { baseCommit } : {}), label: repoLabel(meta, repo.path) ?? repo.path });
  return [
    named(first, t.worktree, t.baseCommit),
    ...(t.copies ?? []).map((c) => named(reposOf(meta).find((r) => r.path === c.repo) ?? { path: c.repo, base: first.base, remote: '', commands: {} }, c.dir, c.baseCommit)),
  ];
}

/** The story's own copy of the code is still there, so a person can open it and fix it. */
export function hasCopy(t: Pick<Ticket, 'worktree'>): boolean {
  return Boolean(t.worktree && fs.existsSync(t.worktree));
}

/** The folder agents work in: the story's folder on a workspace, else its one copy. */
export function workFolder(t: Pick<Ticket, 'storyDir' | 'worktree'>): string | undefined {
  return t.storyDir ?? t.worktree;
}

/** Where a story's copy of a repo goes on a workspace. It keeps the repo's name, so what a repo's own files name still works. */
export function storyCopyDir(root: string, id: string, repo: string): string {
  return path.join(worktreeRoot(root), id.toLowerCase(), repo);
}

/** The repos a story's parts are in, in the order the Architect gave them. */
export function reposOfParts(meta: BoardMeta, parts: string[] | undefined): string[] {
  const known = partsOf(meta);
  const repos = (parts ?? []).map((id) => known.find((p) => p.id === id && !p.shared && !p.off)?.repo).filter((r): r is string => Boolean(r));
  return [...new Set(repos)].filter((r) => reposOf(meta).some((x) => x.path === r));
}

/** The repos in the order they go: what the others rely on first, with those where nothing starts before them. */
export function repoOrder(meta: BoardMeta): string[] {
  const parts = partsOf(meta);
  const quiet = parts.filter((p) => p.noRun && p.repo).map((p) => p.repo!);
  const running = partsToRun(meta, parts.map((p) => p.id)).map((p) => p.repo).filter((r): r is string => Boolean(r));
  return [...new Set([...quiet, ...running])];
}

/** Whether anything in repo `later` relies, through what it needs, on a part in repo `first`. */
export function repoReliesOn(meta: BoardMeta, later: string, first: string): boolean {
  const parts = partsOf(meta);
  const seen = new Set<string>();
  const reach = (id: string): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    const p = parts.find((x) => x.id === id);
    return Boolean(p) && (p!.repo === first || p!.needs.some(reach));
  };
  return parts.filter((p) => p.repo === later).some((p) => p.needs.some(reach));
}

/**
 * A story as the code for one repo sees it, once per copy, in the order they go. Accepting and releasing a repo's copy is
 * well tried, so a story across parts goes through that same code, a copy at a time. With one copy, it is the story itself.
 */
export function copyViews(meta: BoardMeta, t: Ticket): Ticket[] {
  if (!t.copies?.length) return [t];
  const { copies, ...one } = t;
  const views: Ticket[] = [one, ...copies.map((c) => ({ ...one, repo: c.repo, worktree: c.dir, ...(c.baseCommit ? { baseCommit: c.baseCommit } : {}) }))];
  const order = repoOrder(meta);
  const place = (v: Ticket) => {
    const at = order.indexOf(v.repo ?? '');
    return at < 0 ? order.length : at;
  };
  return views.map((v, i) => ({ v, i })).sort((a, b) => place(a.v) - place(b.v) || a.i - b.i).map((x) => x.v);
}

/** The first copy that can start an app, for the steps that open one. Running every part together comes with the product run. */
export function appCopyOf(meta: BoardMeta, t: Ticket): CopyOf | undefined {
  const copies = copiesOf(meta, t);
  return copies.find((c) => c.repo.commands.start?.trim() && c.repo.commands.url?.trim()) ?? copies[0];
}
