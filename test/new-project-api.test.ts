import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import type { BoardPaths } from '../src/board/store.js';

/**
 * New project through the app: the button's one call, and what Home shows after it. Each project's squad is replaced by
 * a quiet one here, so no agent starts.
 */

const squads = vi.hoisted(() => ({ started: [] as string[], meta: [] as unknown[] }));
vi.mock('../src/engine/live.js', async (orig) => {
  const actual = await orig<typeof import('../src/engine/live.js')>();
  const { readMeta } = await import('../src/board/store.js');
  class QuietSquad {
    constructor(private bp: BoardPaths) {}
    start() {
      squads.started.push(this.bp.root);
      // What the squad finds when it starts: what the person gave must be in by then, or it reads without it.
      squads.meta.push(readMeta(this.bp).engine === 'live' ? readMeta(this.bp).scan : null);
      return () => undefined;
    }
    ticketsRunning() {
      return 0;
    }
  }
  return { ...actual, LiveSquad: QuietSquad };
});
vi.mock('../src/planner/runtimes/auth-probe.js', async (orig) => ({
  ...(await orig<typeof import('../src/planner/runtimes/auth-probe.js')>()),
  probeClaudeAuth: async () => ({ ok: true }),
}));

const { buildPaths } = await import('../src/core/paths.js');
const { boardPaths, readMeta } = await import('../src/board/store.js');
const { seedDemoBoard } = await import('../src/board/demo.js');
const { startConsoleServer } = await import('../src/console/server.js');
const { readProjects } = await import('../src/core/projects.js');

const TOKEN = 'f'.repeat(64);
const auth = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
let tmp: string;
let server: Awaited<ReturnType<typeof startConsoleServer>>;
let base: string;
let alpha: BoardPaths;

const post = (body: unknown, headers: Record<string, string> = auth) => fetch(`${base}/api/v1/app/projects/new`, { method: 'POST', headers, body: JSON.stringify(body) });

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-new-api-')));
  const paths = buildPaths(path.join(tmp, 'alpha'));
  fs.mkdirSync(paths.squadDir, { recursive: true });
  fs.writeFileSync(paths.configFile, yaml.dump({ version: 1, project: { name: 'Alpha', primaryLanguage: 'typescript' }, tracker: { type: 'none' }, agents: [] }));
  alpha = boardPaths(paths.squadDir);
  seedDemoBoard(alpha, { speed: 0.001, project: 'Alpha' });
  server = await startConsoleServer({ paths, app: true, requestedPort: 0, token: TOKEN });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  await server?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('New project in the app', () => {
  it('needs the token, as every other write does', async () => {
    expect((await post({ name: 'Nope', where: tmp, idea: 'x' }, { 'content-type': 'application/json' })).status).toBe(401);
    expect(fs.existsSync(path.join(tmp, 'Nope'))).toBe(false);
  });

  it('from an idea: the idea is in before the squad starts, and the person lands on the setup', async () => {
    const res = await post({ name: 'Idea one', where: tmp, idea: 'A visitor log' });
    expect(res.status).toBe(200);
    const row = (await res.json()) as { id: string; url: string; opens: string; root: string; name: string };
    expect(row).toMatchObject({ name: 'Idea one', opens: '/setup', root: path.join(tmp, 'Idea one') });
    expect(squads.started.at(-1)).toBe(row.root);
    const talk = JSON.parse(fs.readFileSync(path.join(boardPaths(path.join(row.root, '.squad')).localDir, 'overview-talk.json'), 'utf8')) as { idea: string; reread: boolean };
    expect(talk).toMatchObject({ idea: 'A visitor log', reread: true });
    expect(readProjects().map((p) => p.root)).toContain(row.root);
    // Its own address answers.
    const board = await fetch(`${base}/p/${encodeURIComponent(row.id)}/api/v1/setup`, { headers: auth });
    expect(board.status).toBe(200);
  });

  it('from a BRD: the squad starts with nothing to read, and Home points at the BRD', async () => {
    const data = Buffer.from('# Visitor log\n\nPeople sign in.\n').toString('base64');
    const res = await post({ name: 'سجل الزوار', where: tmp, file: { name: 'visitors.md', data } });
    expect(res.status).toBe(200);
    const row = (await res.json()) as { id: string; opens: string; root: string; setup: { approved: boolean; brd: { id: string; title: string } } };
    expect(row.opens).toBe(`/requirements/${row.setup.brd.id}`);
    expect(row.setup).toMatchObject({ approved: true, brd: { title: 'visitors' } });
    expect(squads.meta.at(-1)).toMatchObject({ status: 'done', empty: true });
    expect(execSync('git log --oneline', { cwd: row.root, encoding: 'utf8' }).trim().split('\n')).toHaveLength(1);
    const view = await fetch(`${base}/p/${encodeURIComponent(row.id)}${row.opens.replace('/requirements', '/api/v1/requirements')}`, { headers: auth });
    expect(view.status).toBe(200);
  });

  it('says what is wrong in plain words, starts no squad and leaves no folder', async () => {
    const started = squads.started.length;
    const bad = await post({ name: 'Bad one', where: tmp, file: { name: 'visitors.exe', data: 'AAAA' } });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toContain('squad-kit reads PDF, Word');
    expect(fs.existsSync(path.join(tmp, 'Bad one'))).toBe(false);
    const taken = await post({ name: 'Idea one', where: tmp, idea: 'Again' });
    expect(((await taken.json()) as { error: string }).error).toContain('is there already');
    const inside = await post({ name: 'Inner', where: alpha.root, idea: 'Inside' });
    expect(((await inside.json()) as { error: string }).error).toContain('inside the project');
    const odd = await post({ name: 42, where: tmp, idea: ['x'] });
    expect(((await odd.json()) as { error: string }).error).toBe('Give the project a name.');
    expect(squads.started.length).toBe(started);
  });

  it('the folder browser says where a new project goes, and where it cannot', async () => {
    const free = (await (await fetch(`${base}/api/v1/app/folders?path=${encodeURIComponent(tmp)}`, { headers: auth })).json()) as { place: string; notHere?: string };
    expect(free.place).toBeTruthy();
    expect(free.notHere).toBeUndefined();
    const inside = (await (await fetch(`${base}/api/v1/app/folders?path=${encodeURIComponent(alpha.root)}`, { headers: auth })).json()) as { notHere?: string };
    expect(inside.notHere).toContain('inside the project');
  });
});

/**
 * GitHub issue #43: a git repo at the home folder (a git init run there by mistake) or above it blocked New project
 * everywhere under it. Each case has a made-up home folder of its own, so a repo can sit at it or above it.
 */
describe('New project with a git repository at the home folder or above it', () => {
  const realHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  const commits = (dir: string) => execSync('git rev-list --count HEAD', { cwd: dir, encoding: 'utf8' }).trim();
  const repoTop = (dir: string) => fs.realpathSync(execSync('git rev-parse --show-toplevel', { cwd: dir, encoding: 'utf8' }).trim());
  /** A repo with one commit, as someone's git init and first save would leave it. */
  const repoAt = (dir: string) => {
    fs.mkdirSync(dir, { recursive: true });
    execSync('git init -q && git commit -q --allow-empty -m first', { cwd: dir });
  };
  /** What the dialog shows for a place: the folder browser's answer, whose notHere turns Create my project off. */
  const browse = async (dir: string) => (await (await fetch(`${base}/api/v1/app/folders?path=${encodeURIComponent(dir)}`, { headers: auth })).json()) as { notHere?: string };
  let n = 0;
  /** A fresh made-up home folder, under `above` when given. */
  const homeAt = (above?: string) => {
    n += 1;
    const home = path.join(above ?? path.join(tmp, `case-${n}`), 'home');
    fs.mkdirSync(home, { recursive: true });
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    return home;
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(realHome)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  /** The person picks Documents/test and presses Create my project. */
  async function createInDocumentsTest(home: string, outerRepo: string) {
    const place = path.join(home, 'Documents', 'test');
    fs.mkdirSync(place, { recursive: true });
    expect((await browse(place)).notHere).toBeUndefined();

    const res = await post({ name: 'Visitor log', where: place, idea: 'A visitor log' });
    expect(res.status).toBe(200);
    const row = (await res.json()) as { root: string; opens: string };
    expect(row).toMatchObject({ root: path.join(place, 'Visitor log'), opens: '/setup' });
    expect(squads.started.at(-1)).toBe(row.root);
    // Its own repo, on main, with its one first commit, as for any new project.
    expect(repoTop(row.root)).toBe(row.root);
    expect(execSync('git branch --show-current', { cwd: row.root, encoding: 'utf8' }).trim()).toBe('main');
    expect(commits(row.root)).toBe('1');
    // The repo around it gets nothing.
    expect(commits(outerRepo)).toBe('1');
    expect(execSync('git diff --cached --name-only', { cwd: outerRepo, encoding: 'utf8' }).trim()).toBe('');
  }

  it('done when 1: with a git repository at the home folder, Documents/test is allowed and the project gets its own repository', async () => {
    const home = homeAt();
    repoAt(home);
    await createInDocumentsTest(home, home);
  });

  it('done when 2: with a git repository above the home folder, Documents/test is allowed and the project gets its own repository', async () => {
    const above = path.join(tmp, 'above');
    const home = homeAt(above);
    repoAt(above);
    await createInDocumentsTest(home, above);
  });

  it('done when 3: a place inside a real project repository below the home folder stays refused, naming that repository', async () => {
    const home = homeAt();
    repoAt(home);
    const shop = path.join(home, 'Documents', 'shop');
    repoAt(shop);
    const src = path.join(shop, 'src');
    fs.mkdirSync(src);
    const said = `This folder is inside the git repository at ${shop}. Pick a place outside it.`;
    expect((await browse(src)).notHere).toBe(said);
    const started = squads.started.length;
    const res = await post({ name: 'Inner', where: src, idea: 'Inside' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(said);
    expect(fs.readdirSync(src)).toEqual([]);
    expect(squads.started.length).toBe(started);
  });

  /** Add project on a folder that is there already, with a file of its own. */
  async function addExisting(home: string, outerRepo: string) {
    const shop = path.join(home, 'Documents', 'shop');
    fs.mkdirSync(shop, { recursive: true });
    fs.writeFileSync(path.join(shop, 'index.js'), 'console.log(1);\n');
    const look = (await (await fetch(`${base}/api/v1/app/folders/look?path=${encodeURIComponent(shop)}`, { headers: auth })).json()) as { kind: string; ask?: unknown; branch?: string };
    // Not "part of a bigger project", and not on the outer repo's branch.
    expect(look.ask).toBeUndefined();
    expect(look).toMatchObject({ kind: 'files' });
    expect(look.branch).toBeUndefined();

    const res = await fetch(`${base}/api/v1/app/projects`, { method: 'POST', headers: auth, body: JSON.stringify({ folder: shop }) });
    expect(res.status).toBe(200);
    const row = (await res.json()) as { root: string; added: boolean; did: string[] };
    expect(row).toMatchObject({ root: shop, added: true });
    expect(row.did).toContain('Git: made a repo, with the files already here in its first commit');
    // Its own repo, on main, whose first commit holds its file.
    expect(repoTop(shop)).toBe(shop);
    expect(execSync('git branch --show-current', { cwd: shop, encoding: 'utf8' }).trim()).toBe('main');
    expect(commits(shop)).toBe('1');
    expect(execSync('git show --name-only --format= HEAD', { cwd: shop, encoding: 'utf8' }).trim().split('\n')).toContain('index.js');
    // The repo around it gets nothing.
    expect(commits(outerRepo)).toBe('1');
    expect(execSync('git diff --cached --name-only', { cwd: outerRepo, encoding: 'utf8' }).trim()).toBe('');
  }

  it('Add project on a folder under a git repository at the home folder gives it its own repository', async () => {
    const home = homeAt();
    repoAt(home);
    await addExisting(home, home);
  });

  it('Add project on a folder under a git repository above the home folder gives it its own repository', async () => {
    const above = path.join(tmp, 'above-add');
    const home = homeAt(above);
    repoAt(above);
    await addExisting(home, above);
  });

  it('Add project on a workspace of separate repos under a git repository at the home folder keeps it a workspace', async () => {
    const home = homeAt();
    repoAt(home);
    const acme = path.join(home, 'work', 'acme');
    fs.mkdirSync(acme, { recursive: true });
    fs.writeFileSync(path.join(acme, 'dev.js'), 'console.log(1);\n');
    for (const r of ['api', 'web']) repoAt(path.join(acme, r));
    const res = await fetch(`${base}/api/v1/app/projects`, { method: 'POST', headers: auth, body: JSON.stringify({ folder: acme }) });
    expect(res.status).toBe(200);
    const row = (await res.json()) as { root: string; did: string[] };
    expect(row.did).toContain('Git: found 2 code repos inside');
    // No repo of its own, as for the same workspace with no repo at the home folder, and nothing in the one there.
    expect(fs.existsSync(path.join(acme, '.git'))).toBe(false);
    expect(commits(home)).toBe('1');
    expect(execSync('git diff --cached --name-only', { cwd: home, encoding: 'utf8' }).trim()).toBe('');
    const meta = readMeta(boardPaths(path.join(acme, '.squad')));
    expect(meta.repos?.map((r) => r.path).sort()).toEqual(['api', 'web']);
    expect(meta.git).toEqual({ base: 'main', remote: '' });
  });

  it('done when 4: a place inside a squad-kit project stays refused with the same message as before, home repo or not', async () => {
    const home = homeAt();
    repoAt(home);
    const documents = path.join(home, 'Documents');
    fs.mkdirSync(documents);
    const made = (await (await post({ name: 'Outer', where: documents, idea: 'Outer' })).json()) as { root: string };
    const inner = path.join(made.root, 'src');
    fs.mkdirSync(inner);
    const said = 'This folder is inside the project Outer. Pick a place outside it.';
    expect((await browse(inner)).notHere).toBe(said);
    const res = await post({ name: 'Inner', where: inner, idea: 'Inside' });
    expect(((await res.json()) as { error: string }).error).toBe(said);
    expect(fs.readdirSync(inner)).toEqual([]);
  });
});
