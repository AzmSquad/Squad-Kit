import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * On a 1024-wide laptop with the chat heads open, the Board's top row (search, Connect a tracker, New ticket) needed
 * 742 px of a 700 px page. Pressing New ticket focused a button past the edge, the browser scrolled the page 41 px
 * sideways to show it, and the page stayed there: the open ticket's title lost its first letters.
 */

const css = fs.readFileSync(new URL('../../console-ui/src/styles/app.css', import.meta.url), 'utf8');
const rule = (selector: string) => {
  const at = css.split('\n').find((l) => l.startsWith(`${selector} {`));
  expect(at, selector).toBeTruthy();
  return at!;
};

describe('the page never stays scrolled sideways', () => {
  it('clips the page under the banner, so focus cannot scroll it', () => {
    expect(rule('.canvas-b')).toMatch(/overflow: clip;/);
    expect(rule('.canvas-b')).not.toMatch(/overflow: hidden;/);
  });

  it('wraps a page top row that does not fit, keeping its 64 px on a wide screen', () => {
    expect(rule('.top')).toMatch(/flex-wrap: wrap;/);
    expect(rule('.top')).toMatch(/min-height: 64px;/);
    expect(rule('.top')).not.toMatch(/(^|[ {])height: 64px;/);
  });
});
