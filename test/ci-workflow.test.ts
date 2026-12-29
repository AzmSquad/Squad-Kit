import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import yaml from 'js-yaml';

/**
 * GitHub's checks cannot run from a laptop, so their shape is checked here: Linux is the check that counts, under its
 * old name. The Mac and Windows run the same steps but report only, so they can block nothing until their results are known.
 */

interface Job {
  'runs-on': string;
  'continue-on-error'?: boolean;
  needs?: unknown;
  strategy?: { 'fail-fast'?: boolean; matrix: { part: number[] } };
  steps: { uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, string> }[];
}

const ci = yaml.load(fs.readFileSync('.github/workflows/ci.yml', 'utf8')) as { on: unknown; jobs: Record<string, Job> };

describe('the GitHub checks', () => {
  it('has the Linux job under its old name, with nothing that lets it fail quietly', () => {
    const test = ci.jobs.test!;
    expect(test['runs-on']).toBe('ubuntu-latest');
    expect(test['continue-on-error']).toBeUndefined();
    // A matrix would rename the check to "test (ubuntu-latest)".
    expect(test.strategy).toBeUndefined();
    expect(test.steps.map((s) => s.run).filter(Boolean)).toEqual(['pnpm install --frozen-lockfile', 'pnpm lint', 'pnpm build', 'pnpm test']);
  });

  it('runs the same steps on a Mac, report only, and nothing waits for it', () => {
    const mac = ci.jobs['test-mac']!;
    expect(mac['runs-on']).toBe('macos-latest');
    expect(mac['continue-on-error']).toBe(true);
    expect(mac.steps).toEqual(ci.jobs.test!.steps);
    expect(Object.keys(ci.jobs).sort()).toEqual(['test', 'test-mac', 'test-windows']);
    expect(ci.jobs.test!.needs).toBeUndefined();
    expect(mac.needs).toBeUndefined();
  });

  it('runs the same steps on Windows, report only, with every test in one of its parts', () => {
    const windows = ci.jobs['test-windows']!;
    expect(windows['runs-on']).toBe('windows-latest');
    expect(windows['continue-on-error']).toBe(true);
    expect(windows.needs).toBeUndefined();
    expect(windows.steps.slice(0, -1)).toEqual(ci.jobs.test!.steps.slice(0, -1));
    const { 'fail-fast': failFast, matrix } = windows.strategy!;
    // One part that fails must not stop the others.
    expect(failFast).toBe(false);
    expect(matrix.part).toEqual(matrix.part.map((_, i) => i + 1));
    expect(windows.steps.at(-1)!.run).toBe(`pnpm run test --shard=\${{ matrix.part }}/${matrix.part.length}`);
  });

  it('every step outside the repo stays pinned to one commit', () => {
    for (const job of Object.values(ci.jobs)) {
      for (const s of job.steps) if (s.uses) expect(s.uses).toMatch(/@[0-9a-f]{40}$/);
    }
  });
});
