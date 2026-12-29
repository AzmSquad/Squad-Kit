import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fakeAndroid, type FakePhone } from './fakes/phone.js';
import { freePort } from './support/tiny-app.js';
import type { FoundBook } from '../src/engine/tools/detect.js';
import type { RepoInfo } from '../src/board/types.js';

/**
 * A phone app that is one part of a product, beside its server: Start and Try it yourself open it on squad-kit's phone
 * with the server running on its usual address, led to the phone, and the server stops with the app. The servers are
 * real little ones; the phone and the build are fakes.
 */

const h = vi.hoisted(() => ({ phone: null as FakePhone | null }));
vi.mock('../src/modules/registry.js', async (orig) => ({
  ...(await orig<typeof import('../src/modules/registry.js')>()),
  shotPhone: () => h.phone!.module,
}));

const { boardPaths, listTickets, readMeta, readTicket, removeTicket, updateTicket, writeMeta } = await import('../src/board/store.js');
const { seedDemoBoard } = await import('../src/board/demo.js');
const actions = await import('../src/board/actions.js');
const { AppRunner } = await import('../src/engine/run-app.js');
const { TryRunner } = await import('../src/engine/try-app.js');
const { productHold, takeProduct } = await import('../src/engine/product-lock.js');
const { useBuildRun } = await import('../src/engine/phone/build.js');
const { writeFound } = await import('../src/engine/tools/detect.js');
const { useDetectHost } = await import('../src/engine/tools/index.js');
const { usePrecacheRunner } = await import('../src/engine/flutter-downloads.js');
const desk = await import('../src/engine/phone/turn.js');

let tmp: string;
let root: string;
let bp: ReturnType<typeof boardPaths>;
let web: number;
let api: number;

const commit = (dir: string) => {
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'app']]) execFileSync('git', args, { cwd: dir });
};
const flutter = (dir: string) => {
  fs.mkdirSync(path.join(dir, 'android'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'android', 'build.gradle'), '\n');
  fs.writeFileSync(path.join(dir, 'pubspec.yaml'), 'name: app\ndependencies:\n  flutter:\n    sdk: flutter\n');
};
/** A program that answers on each port, one after the other, like a run command that starts a server and a web app. */
const server = (dir: string, ports: number[]) =>
  fs.writeFileSync(path.join(dir, 'server.cjs'), `const http = require('http');\nconst go = ([p, ...more]) => p && http.createServer((q, s) => s.end('ok')).listen(p, '127.0.0.1', () => go(more));\ngo(${JSON.stringify(ports)});\n`);
const url = (port: number) => `http://127.0.0.1:${port}`;
const up = (port: number) => fetch(url(port)).then((r) => r.ok, () => false);
const gone = (...ports: number[]) => vi.waitFor(async () => expect((await Promise.all(ports.map(up))).some(Boolean)).toBe(false), { timeout: 10_000, interval: 100 });
const reversed = () => h.phone!.calls.filter((c) => c.startsWith('reverse')).map((c) => c.split(' ')[2]!.split(',').map(Number));

function board(more: { commands?: RepoInfo['commands']; repos?: RepoInfo[]; parts: object[] }): void {
  bp = boardPaths(path.join(root, '.squad'));
  seedDemoBoard(bp, { speed: 50 });
  for (const t of listTickets(bp)) removeTicket(bp, t.id);
  writeMeta(bp, { ...readMeta(bp), project: 'Clinic', ...more } as never);
}

/** One folder, one run command for both: the web version and the server behind it. */
function oneFolder(ports = [api, web]): void {
  flutter(path.join(root, 'app'));
  server(root, ports);
  fs.writeFileSync(path.join(root, '.gitignore'), 'build/\n.squad/\n');
  commit(root);
  board({ commands: { test: 'flutter test', start: 'node server.cjs', url: url(web) }, parts: [{ id: 'api', name: 'Server', repo: '.', needs: [] }, { id: 'app', name: 'Patient app', repo: '.', folder: 'app', needs: ['api'] }] });
}

/** The phone app and its server in a folder each. The app's own command is only its web version. */
function twoFolders(apiStarts = true): void {
  flutter(path.join(root, 'mobile'));
  server(path.join(root, 'mobile'), [web]);
  fs.mkdirSync(path.join(root, 'backend'));
  server(path.join(root, 'backend'), [api]);
  if (!apiStarts) fs.writeFileSync(path.join(root, 'backend', 'server.cjs'), 'process.exit(1);\n');
  for (const d of ['mobile', 'backend']) {
    fs.writeFileSync(path.join(root, d, '.gitignore'), 'build/\n');
    commit(path.join(root, d));
  }
  const repo = (p: string, port: number, test: string) => ({ path: p, base: 'main', remote: '', commands: { test, start: 'node server.cjs', url: url(port) } });
  board({ repos: [repo('mobile', web, 'flutter test'), repo('backend', api, 'npm test')] as RepoInfo[], parts: [{ id: 'app', name: 'Mobile', repo: 'mobile', needs: ['api'] }, { id: 'api', name: 'Backend', repo: 'backend', needs: [] }] });
}

/** A story that waits for the person, with its own copy of one repo. */
function story(repo: string, parts: string[]): string {
  const copy = path.join(tmp, 'copy');
  fs.cpSync(path.join(root, repo), copy, { recursive: true, filter: (p) => !/[\\/]\.(git|squad)$/.test(p) });
  const t = actions.createTicket(bp, { title: 'Sign up' });
  updateTicket(bp, t.id, (x) => {
    Object.assign(x, { stage: 'review', live: false, squad: null, worktree: copy, parts, waiting: { kind: 'proof', summary: 'The proof is ready' }, ...(repo === '.' ? {} : { repo }) });
  });
  return t.id;
}

beforeEach(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-phone-product-')));
  root = path.join(tmp, 'clinic');
  fs.mkdirSync(root);
  [web, api] = [await freePort(), await freePort()];
  h.phone = fakeAndroid();
  usePrecacheRunner(async () => ({ ok: true, output: '' }));
  useBuildRun(async (_cmd, args, o) => {
    if (!args.includes('apk')) return { ok: true, output: '' };
    // The phone's build and a web dev server never share the copy at once.
    h.phone!.calls.push(`build ${(await up(web)) || (await up(api).then((x) => x && !fs.existsSync(path.join(root, 'backend')))) ? 'beside the server' : 'alone'}`);
    const out = path.join(o.cwd, 'build', 'app', 'outputs', 'flutter-apk');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'app-debug.apk'), 'apk');
    return { ok: true, output: '' };
  });
  const have = (version: string) => ({ state: 'found', version, where: '/x' });
  writeFound({ at: new Date().toISOString(), system: 'linux', tools: { flutter: have('3.47.9'), java: have('21.0.5'), android: have('36'), maestro: have('2.12.1') } as unknown as FoundBook['tools'] });
  useDetectHost(null);
  desk.resetDesk();
  desk.useDeskHost({ freeBytes: async () => 8 * 1024 ** 3, load: () => 1, cores: () => 10, alive: () => false, sleep: () => new Promise((r) => setTimeout(r, 5)) });
});
afterEach(() => {
  useBuildRun(null);
  useDetectHost(null);
  desk.resetDesk();
  desk.useDeskHost(null);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('Start in Your apps', () => {
  it('one command for both: the app is built, its server starts and is led to the phone before the app opens, and Stop ends both', async () => {
    oneFolder();
    const runner = new AppRunner(bp);
    expect((await runner.status())[0]).toMatchObject({ name: 'Clinic', phone: { ready: true, word: 'Android phone', web: true } });
    runner.start('Clinic', { phone: true });
    const s = await runner.settled('Clinic');
    expect(s.error).toBeUndefined();
    expect(s).toMatchObject({ state: 'running', phone: { on: true, run: { state: 'running', device: 'Pixel 9' } } });
    expect(await Promise.all([up(web), up(api)])).toEqual([true, true]);
    // The app's address and the server behind it, which no setting names.
    expect(reversed()[0]).toEqual(expect.arrayContaining([web, api]));
    const order = h.phone!.calls.map((c) => c.split(' ')[0]);
    expect(h.phone!.calls).toContain('build alone');
    expect(order.indexOf('reverse')).toBeLessThan(order.indexOf('launch'));
    expect(productHold(bp)?.holder).toBe('Your apps');
    await runner.stop('Clinic');
    await gone(web, api);
    expect(productHold(bp)).toBeNull();
  });

  it('the server stops when the person closes the window, and when the board closes', async () => {
    oneFolder();
    const runner = new AppRunner(bp);
    runner.start('Clinic');
    expect((await runner.settled('Clinic')).state).toBe('running');
    h.phone!.windows.clear();
    await runner.exited('Clinic');
    await gone(web, api);
    expect(productHold(bp)).toBeNull();
    runner.start('Clinic');
    expect((await runner.settled('Clinic')).state).toBe('running');
    runner.stopAll();
    await gone(web, api);
  });

  it('"Use the web version now" gives the addresses back to the web version', async () => {
    oneFolder();
    const runner = new AppRunner(bp);
    runner.start('Clinic');
    await runner.settled('Clinic');
    await runner.startAs('Clinic', { web: true });
    const s = await runner.settled('Clinic');
    expect(s.error).toBeUndefined();
    expect(s).toMatchObject({ state: 'running', address: url(web) });
    await runner.stop('Clinic');
  });

  it("another program on the server's address: it says so plainly, moves nothing, and opens nothing", async () => {
    oneFolder();
    const other = http.createServer((_q, s) => s.end('mine')).listen(web, '127.0.0.1');
    try {
      const runner = new AppRunner(bp);
      runner.start('Clinic');
      const s = await runner.settled('Clinic');
      expect(s).toMatchObject({ state: 'failed', error: expect.stringContaining('is using the address of the server behind Clinic') });
      expect(h.phone!.calls.some((c) => c.startsWith('launch'))).toBe(false);
      expect(productHold(bp)).toBeNull();
    } finally {
      other.close();
    }
  });

  it('a folder each: the server starts as its own app, the web version of the phone app does not', async () => {
    twoFolders();
    const runner = new AppRunner(bp);
    runner.start('Mobile', { phone: true, language: 'en' });
    const s = await runner.settled('Mobile');
    expect(s.error).toBeUndefined();
    expect(s.state).toBe('running');
    expect((await runner.statusOf('Backend')).state).toBe('running');
    expect(reversed()).toEqual([[api]]);
    expect(await up(web)).toBe(false);
    await runner.stop('Mobile');
    await runner.stop('Backend');
    await gone(api);
  });

  it('when the server will not start, it says which, and builds nothing', async () => {
    twoFolders(false);
    const runner = new AppRunner(bp);
    runner.start('Mobile');
    expect((await runner.settled('Mobile')).error).toBe('Backend did not start, so Mobile cannot work yet. See what Backend says.');
    expect(h.phone!.calls).toEqual([]);
  });

  it('waits for no story: one that runs the product means try again later', async () => {
    oneFolder();
    takeProduct(bp, 'AP-1', 'story');
    const runner = new AppRunner(bp);
    runner.start('Clinic');
    expect((await runner.settled('Clinic')).error).toContain('The squad is running the product for AP-1');
  });
});

describe('Try it yourself', () => {
  it("opens the story's app with its server, and lets go of both when the window closes", async () => {
    oneFolder();
    const id = story('.', ['app']);
    const runner = new TryRunner(bp, { watchMs: 20 });
    expect(runner.status(id)).toMatchObject({ can: true, phone: { ready: true, web: true } });
    runner.start(id);
    const s = await runner.settled(id);
    expect(s.error).toBeUndefined();
    expect(s).toMatchObject({ state: 'running', phone: { run: { state: 'running' } } });
    expect(reversed()[0]).toEqual(expect.arrayContaining([web, api]));
    expect(productHold(bp)?.holder).toBe(`try:${id}`);
    h.phone!.windows.clear();
    await vi.waitFor(() => expect(runner.status(id).state).toBe('off'), 10_000);
    await gone(web, api);
    expect(productHold(bp)).toBeNull();
    runner.stopAll();
  });

  it('a folder each: the server runs from a copy of main, without the web version', async () => {
    twoFolders();
    const id = story('mobile', ['app']);
    const runner = new TryRunner(bp, { watchMs: 20 });
    runner.start(id);
    const s = await runner.settled(id);
    expect(s.error).toBeUndefined();
    expect(reversed()).toEqual([[api]]);
    expect(await up(web)).toBe(false);
    await runner.stop(id);
    await gone(api);
    expect(productHold(bp)).toBeNull();
  });

  it('left open, it gives the product to a story that wants it, after a while', async () => {
    oneFolder();
    const id = story('.', ['app']);
    const runner = new TryRunner(bp, { watchMs: 60_000 });
    runner.start(id);
    await runner.settled(id);
    fs.writeFileSync(path.join(bp.localDir, 'product-lock.json'), JSON.stringify({ ...productHold(bp)!, wanted: 'AP-9' }));
    await runner.look();
    expect(productHold(bp)?.holder).toBe(`try:${id}`);
    (runner as unknown as { run: { since: string } }).run.since = new Date(Date.now() - 60 * 60_000).toISOString();
    await runner.look();
    expect(productHold(bp)).toBeNull();
    expect(readTicket(bp, id)!.activity.some((a) => a.text.includes('AP-9 needs the product now'))).toBe(true);
    await gone(web, api);
  });
});
