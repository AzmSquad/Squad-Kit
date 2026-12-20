import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * While the AI Designer redraws several screens, a screen it has finished shows on its own until the save. On Mobile
 * that frame is 390 px wide in a column that fills the page, so it sat against the left edge, then jumped to the
 * middle once saved.
 */

const css = fs.readFileSync(new URL('../../console-ui/src/styles/studio-work.css', import.meta.url), 'utf8');

describe('a redrawn screen keeps its place', () => {
  it('centres a frame shown among the drawn screens', () => {
    const at = css.split('\n').find((l) => l.startsWith('.dfs > .ws-frame {'));
    expect(at).toBeTruthy();
    expect(at).toMatch(/margin-inline: auto;/);
  });
});
