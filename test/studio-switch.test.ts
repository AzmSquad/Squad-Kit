import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import type { Ticket } from '../src/board/types.js';

/**
 * The Studio's off switch: off unless the project turns it on, in Settings or with `squad config set studio on`. Off,
 * the Studio's routes refuse, `squad studio` says it is off, and a new story asks for no design. The sample board has
 * it on. The setting lives in the project's settings file, so the whole team shares it.
 */

const { boardPaths, readMeta, writeMeta } = await import('../src/board/store.js');
const { STUDIO_OFF, studioOn } = await import('../src/board/studio-switch.js');
const { designAskDue } = await import('../src/board/design-ask.js');
const { seedDemoStudio } = await import('../src/board/demo-studio.js');
const { mountBoardApi } = await import('../src/console/api/board.js');
const { mountStudioApi } = await import('../src/console/api/studio.js');
const { chooseProject } = await import('../src/core/paths.js');
const { runStudioSwitch, studioCommand } = await import('../src/commands/studio.js');
const { SquadExit } = await import('../src/core/cli-exit.js');

let tmp: string;
let project: string;
let bp: ReturnType<typeof boardPaths>;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'squad-studio-switch-')));
  project = path.join(tmp, 'app');
  fs.mkdirSync(project);
  bp = boardPaths(path.join(project, '.squad'));
  writeMeta(bp, {
    project: 'App',
    key: 'SW',
    nextNumber: 1,
    engine: 'live',
    user: { name: 'Momen', role: 'Project manager' },
    roles: { analyst: 'Claude', architect: 'Claude', builder: 'Claude', tester: 'Claude', reviewer: 'Claude' },
    tools: [],
    speed: 1,
    map: [],
    lessons: [],
  });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const api = () => {
  const app = new Hono();
  const opts = { paths: { squadDir: bp.squadDir } as never };
  mountBoardApi(app, opts);
  mountStudioApi(app, opts);
  const call = (method: string, url: string, body?: unknown) => app.request(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) });
  return { get: (url: string) => call('GET', url), put: (url: string, body: unknown) => call('PUT', url, body) };
};

describe('the Studio off switch', () => {
  it('is off by default, and the Studio routes say so until Settings turns it on', async () => {
    const { get, put } = api();
    expect(studioOn(bp)).toBe(false);
    for (const url of ['/api/v1/studio', '/api/v1/studio/sketches', '/api/v1/studio/design-systems']) {
      const res = await get(url);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: STUDIO_OFF, studioOff: true });
    }

    // Kept in the project's own settings file, so the whole team gets it through git.
    expect((await put('/api/v1/settings', { studio: true })).status).toBe(200);
    expect(fs.readFileSync(bp.configFile, 'utf8')).toMatch(/studio: true/);
    expect(studioOn(bp)).toBe(true);
    expect((await get('/api/v1/studio/sketches')).status).toBe(200);

    // Off again: left out of the settings file, the way a project that never chose looks.
    expect((await put('/api/v1/settings', { studio: false })).status).toBe(200);
    expect(readMeta(bp).studio).toBeUndefined();
    expect(fs.readFileSync(bp.configFile, 'utf8')).not.toMatch(/studio: /);
    expect((await get('/api/v1/studio/sketches')).status).toBe(404);
  });

  it('asks a new story for a design only while the Studio is on', () => {
    seedDemoStudio(bp);
    const story = { track: 'full' } as Ticket;
    expect(designAskDue(bp, story)).toBe(false);
    writeMeta(bp, { ...readMeta(bp), studio: true });
    expect(designAskDue(bp, story)).toBe(true);
  });

  it('squad config set studio on or off, and squad studio says it is off', async () => {
    chooseProject(project);
    const quiet = [vi.spyOn(process.stdout, 'write').mockImplementation(() => true), vi.spyOn(process.stderr, 'write').mockImplementation(() => true), vi.spyOn(console, 'log').mockImplementation(() => undefined)];
    try {
      const off = studioCommand().parseAsync(['sketch', 'list'], { from: 'user' });
      await expect(off).rejects.toBeInstanceOf(SquadExit);
      await expect(studioCommand().parseAsync(['sketch', 'list'], { from: 'user' })).rejects.toThrow(STUDIO_OFF);

      await runStudioSwitch('on');
      expect(readMeta(bp).studio).toBe(true);
      await expect(runStudioSwitch('maybe')).rejects.toThrow('Use on or off');
      await runStudioSwitch('off');
      expect(readMeta(bp).studio).toBeUndefined();
      await runStudioSwitch(undefined);
    } finally {
      for (const q of quiet) q.mockRestore();
    }
  });
});
