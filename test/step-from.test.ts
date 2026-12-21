import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { StepFailure, type BrowserStep } from '../src/modules/browser/types.js';
import { fillProblem, pickText, withValue } from '../src/engine/step-from.js';
import { stepProblem, stepWords } from '../src/engine/shots.js';

/**
 * #59: a fill can type text that only the project's own running server knows when the step runs, such as a one-time
 * sign-in code in its test outbox. squad-kit reads it from the app's own address, never anywhere else.
 */

const OUTBOX = JSON.stringify({
  messages: [
    { channel: 'sms', to: '+15550100102', text: 'Your CareConnect code is 111111. It works for 10 minutes.' },
    { channel: 'email', to: 'staff@example.test', text: 'Your code is 482913. It works for 10 minutes.' },
  ],
});
const CODE: BrowserStep = { action: 'fill', target: { label: '6-digit code' }, from: { get: '/api/dev/outbox', find: '\\b(\\d{6})\\b', last: true } };

describe('fillProblem and stepProblem (#59)', () => {
  it('takes a fill with from in place of value', () => {
    expect(fillProblem(CODE)).toBeNull();
    expect(stepProblem(CODE)).toBeNull();
    expect(stepProblem({ action: 'fill', target: { label: 'Name' }, value: 'Sara' })).toBeNull();
  });

  it('says plainly what is wrong with a from', () => {
    expect(stepProblem({ action: 'fill', target: { label: 'Code' } })).toBe('fill needs value, or from');
    expect(stepProblem({ ...CODE, value: '123456' })).toBe('fill takes value or from, not both');
    expect(stepProblem({ action: 'click', target: { text: 'Go' }, from: { get: '/x' } })).toBe('only fill takes from');
    expect(stepProblem({ action: 'fill', from: { get: '/x' } })).toBe('fill needs target');
    expect(stepProblem({ ...CODE, target: {} })).toMatch(/^target names nothing/);
    for (const get of ['https://evil.test/codes', '//evil.test/codes', 'api/dev/outbox']) {
      expect(stepProblem({ ...CODE, from: { get } })).toMatch(/^from\.get must be a path on the app's own address/);
    }
    // Seen on a real run: a phone number written as it reads.
    expect(stepProblem({ ...CODE, from: { get: '/api/dev/outbox?to=(415) 555-0173' } })).toMatch(/^from\.get has a space: write a space as %20/);
    expect(stepProblem({ ...CODE, from: { get: '/x', find: '(' } })).toBe('from.find is not a pattern squad-kit can read');
    expect(stepProblem({ ...CODE, from: { get: '/x', find: 'a'.repeat(201) } })).toMatch(/at most 200 characters/);
    expect(stepProblem({ ...CODE, from: { get: '/x', last: 'yes' } as never })).toBe('from.last must be true or false');
    expect(stepProblem({ ...CODE, from: { get: '/x', url: 'y' } as never })).toBe('from has a field squad-kit does not take: "url"');
  });

  it('says the step in words, as the agent wrote it', () => {
    expect(stepWords(CODE)).toBe('fill the field labelled "6-digit code" with the text at /api/dev/outbox matching \\b(\\d{6})\\b');
  });
});

describe('pickText (#59)', () => {
  it('types the first group of the last match: the newest code in a list that grows at its end', () => {
    expect(pickText(OUTBOX, CODE.from!)).toBe('482913');
    expect(pickText(OUTBOX, { ...CODE.from!, last: false })).toBe('111111');
  });

  it('types the whole match when the pattern has no group, and the whole answer with no pattern', () => {
    expect(pickText('code: 77-42', { get: '/x', find: '\\d+-\\d+' })).toBe('77-42');
    expect(pickText('  482913\n', { get: '/x' })).toBe('482913');
  });

  it('gives nothing when nothing matches', () => {
    expect(pickText('{"messages":[]}', CODE.from!)).toBeNull();
    expect(pickText('   ', { get: '/x' })).toBeNull();
  });
});

describe('withValue (#59)', () => {
  let server: http.Server;
  let base: string;
  let asked: string[];

  beforeEach(async () => {
    asked = [];
    server = http.createServer((req, res) => {
      asked.push(req.url ?? '');
      if (req.url === '/api/dev/outbox') res.writeHead(200, { 'content-type': 'application/json' }).end(OUTBOX);
      else res.writeHead(404).end('not here');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("reads the code from the app's own server when the step runs, and gives the module a plain fill", async () => {
    expect(await withValue(CODE, base, 5000)).toEqual({ action: 'fill', target: { label: '6-digit code' }, value: '482913' });
    expect(asked).toEqual(['/api/dev/outbox']);
  });

  it('leaves any other step as it is, and asks nothing', async () => {
    const step: BrowserStep = { action: 'fill', target: { label: 'Name' }, value: 'Sara' };
    expect(await withValue(step, base, 5000)).toBe(step);
    expect(await withValue({ action: 'click', target: { text: 'Go' } }, undefined, 5000)).toEqual({ action: 'click', target: { text: 'Go' } });
    expect(asked).toEqual([]);
  });

  it('fails the step in words: no server, an error answer, nothing that matches', async () => {
    await expect(withValue(CODE, undefined, 5000)).rejects.toThrow('squad-kit started no server for these pictures, so it could not read /api/dev/outbox');
    await expect(withValue({ ...CODE, from: { get: '/missing' } }, base, 5000)).rejects.toThrow("squad-kit could not read /missing from the app's server: it answered 404");
    const none = withValue({ ...CODE, from: { get: '/api/dev/outbox', find: 'NO-(\\d+)' } }, base, 5000);
    await expect(none).rejects.toBeInstanceOf(StepFailure);
    await expect(none).rejects.toThrow('nothing at /api/dev/outbox matched NO-(\\d+)');
  });

  it("never asks another address, even when the path is written to escape the app's own", async () => {
    await expect(withValue({ ...CODE, from: { get: '//evil.test/codes' } }, base, 5000)).rejects.toThrow("is not on the app's own address");
    expect(asked).toEqual([]);
  });
});
