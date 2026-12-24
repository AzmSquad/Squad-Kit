import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import { fakeTool, pathLessTools, whereIs } from './fake-tool.js';
import { forgetGhState } from '../../src/modules/github/sign-in.js';
import { forgetWhere } from '../../src/modules/github/where.js';
import { useMergePace } from '../../src/modules/github/merge.js';
import { useForkPace } from '../../src/modules/github/forks.js';

/**
 * GitHub for a test: a made-up gh first on the PATH (signed in, missing or signed out), and GitHub's REST answered by
 * the test's own routes. Nothing reaches the real GitHub, and no real token is ever read.
 */

export interface Call {
  method: string;
  path: string;
  body?: Record<string, unknown>;
}

/** A REST answer (`text`: a plain text body, such as a job's output), or 'offline': the connection drops, as on a laptop waking from sleep. */
export type Answer = { status?: number; body?: unknown; text?: string } | 'offline' | undefined;

export interface FakeGitHub {
  calls: Call[];
  /** The calls of one method whose path starts with this. */
  sent(method: string, start: string): Call[];
  done(): void;
}

const ghScript = (state: 'ready' | 'signed-out') => `#!/bin/sh
case "$1 $2" in
  "--version "*) echo "gh version 2.63.0 (2024-11-27)"; exit 0;;
  "auth token") ${state === 'ready' ? 'echo "test-token"; exit 0' : 'echo "no oauth token" >&2; exit 1'};;
esac
exit 0
`;

/** gh as this test wants it: signed in, signed out, or not on this computer at all. Its own settings folder says the same. */
/**
 * A PATH of `dir` alone, holding git and the system's own programs but none of `tools` anywhere, not even the test's
 * stand-ins. The system folders are linked in one by one, since a CI runner keeps gh and az in /usr/bin: a test that
 * left one of them there would run the runner's real tool.
 */
export function pathWithoutTools(dir: string, tools: string[] = ['gh', 'az']): string {
  // Windows needs no links: each program there has a folder of its own, so the folders without these tools are enough.
  if (process.platform === 'win32') return `${dir}${path.delimiter}${pathLessTools(tools)}`;
  const have = new Set(fs.readdirSync(dir));
  const link = (from: string, name: string) => {
    if (tools.includes(name) || have.has(name)) return;
    fs.symlinkSync(from, path.join(dir, name));
    have.add(name);
  };
  link(whereIs('git'), 'git');
  for (const sys of ['/usr/bin', '/bin']) for (const name of fs.readdirSync(sys)) link(path.join(sys, name), name);
  return dir;
}

export function fakeGh(state: 'ready' | 'signed-out' | 'missing'): () => void {
  const before = process.env.PATH;
  const config = process.env.GH_CONFIG_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-fake-gh-'));
  process.env.GH_CONFIG_DIR = path.join(dir, 'config');
  fs.mkdirSync(process.env.GH_CONFIG_DIR);
  if (state === 'ready') fs.writeFileSync(path.join(process.env.GH_CONFIG_DIR, 'hosts.yml'), 'github.com:\n    user: me\n');
  if (state === 'missing') {
    process.env.PATH = pathWithoutTools(dir);
  } else {
    fakeTool(dir, 'gh', ghScript(state));
    process.env.PATH = `${dir}${path.delimiter}${before ?? ''}`;
  }
  forgetGhState();
  return () => {
    process.env.PATH = before;
    process.env.GH_CONFIG_DIR = config;
    forgetGhState();
    fs.rmSync(dir, { recursive: true, force: true });
  };
}

/**
 * GitHub's REST, answered by `answer`; anything it does not answer is a 404. As GitHub does, a pull request from another
 * repo's branch ("owner:branch") is refused with a 422 unless both repos are in one `network` (a repo and its forks).
 */
export function fakeGitHub(answer: (c: Call) => Answer, o: { network?: string[][] } = {}): FakeGitHub {
  forgetWhere();
  useMergePace({ stepMs: 0, graceMs: 0, sleep: async () => undefined, now: () => Date.parse('2026-11-13T12:00:00Z') });
  useForkPace({ stepMs: 0, looks: 5, sleep: async () => undefined });
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const headers = init.headers as Record<string, string>;
    if (u.host !== 'api.github.com' || headers.Authorization !== 'Bearer test-token') throw new Error(`Not a call to the fake GitHub: ${url}`);
    const c: Call = { method: init.method ?? 'GET', path: `${u.pathname}${u.search}`, ...(init.body ? { body: JSON.parse(String(init.body)) as Record<string, unknown> } : {}) };
    calls.push(c);
    const a = unrelated(c, o.network ?? []) ?? answer(c) ?? { status: 404, body: { message: 'Not Found' } };
    if (a === 'offline') throw new TypeError('fetch failed');
    const status = a.status ?? 200;
    return new Response(status === 204 ? null : (a.text ?? JSON.stringify(a.body ?? {})), { status });
  });
  return {
    calls,
    sent: (method, start) => calls.filter((c) => c.method === method && c.path.startsWith(start)),
    done: () => {
      vi.unstubAllGlobals();
      useMergePace(null);
      useForkPace(null);
      forgetWhere();
    },
  };
}

/** A pull request between two repos that are not copies of each other: GitHub's own 422. */
function unrelated(c: Call, network: string[][]): Answer {
  const m = /^\/repos\/([^/]+\/[^/]+)\/pulls$/.exec(c.path.split('?')[0]!);
  const head = String(c.body?.head ?? '');
  if (c.method !== 'POST' || !m || !head.includes(':')) return undefined;
  const from = `${head.split(':')[0]}/${m[1]!.split('/')[1]}`.toLowerCase();
  const into = m[1]!.toLowerCase();
  if (network.some((g) => g.map((r) => r.toLowerCase()).includes(from) && g.map((r) => r.toLowerCase()).includes(into))) return undefined;
  return { status: 422, body: { message: `Validation Failed: head ${head} is not in the same network as ${m[1]}` } };
}

/** A repo as GitHub's REST gives it. */
export function repoJson(full: string, o: { fork?: string; push?: boolean; base?: string } = {}) {
  return {
    full_name: full,
    html_url: `https://github.com/${full}`,
    clone_url: `https://github.com/${full}.git`,
    ssh_url: `git@github.com:${full}.git`,
    default_branch: o.base ?? 'main',
    fork: Boolean(o.fork),
    ...(o.fork ? { parent: { full_name: o.fork, default_branch: 'main' } } : {}),
    permissions: { push: o.push ?? true },
  };
}

/** A pull request as GitHub's REST gives it. */
export function pullJson(repo: string, n: number, o: { state?: 'open' | 'closed'; merged?: boolean; mergeable?: boolean | null; mergeableState?: string; head?: string; headRepo?: string; sha?: string; createdAt?: string } = {}) {
  return {
    number: n,
    html_url: `https://github.com/${repo}/pull/${n}`,
    created_at: o.createdAt ?? '2026-11-13T09:00:00Z',
    state: o.state ?? 'open',
    merged: o.merged ?? false,
    merged_at: o.merged ? '2026-11-13T10:00:00Z' : null,
    merge_commit_sha: o.merged ? 'mergedsha' : null,
    mergeable: o.mergeable === undefined ? true : o.mergeable,
    mergeable_state: o.mergeableState ?? 'clean',
    head: { sha: o.sha ?? 'headsha', ref: o.head ?? 'squad/ap-1', repo: { full_name: o.headRepo ?? repo } },
    base: { ref: 'main' },
  };
}
