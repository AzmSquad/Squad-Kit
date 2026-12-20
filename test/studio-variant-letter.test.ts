import { describe, expect, it } from 'vitest';
import { boardPaths } from '../src/board/store.js';
import type { Sketch } from '../src/board/studio.js';
import { chatScreenPrompt, letterText } from '../src/engine/studio-chat-prompts.js';
import { letterFlow, pickedLetter } from '../src/engine/studio-chat-work.js';

/**
 * Each letter is one look across a sketch: variant A of every screen keeps one theme, B another. Drawing variants for
 * Create account after picking B on Sign in drew A and B both in B's look (every variant matched the drawing in use),
 * and put A in use. Now each letter follows that letter on the other screens, and the letter used most is put in use.
 */

const variant = (version: number, letter?: string) => ({ version, frames: { mobile: '<p>x</p>' }, ...(letter ? { ask: 'a1', letter } : {}) });
const screen = (id: string, order: number, chosen: number, variants: ReturnType<typeof variant>[]) => ({ id, name: id, order, status: 'draft', chosen, variants });
const sketch = (...screens: ReturnType<typeof screen>[]) => ({ id: 'login', name: 'Login', designSystem: null, frames: ['mobile'], screens, lastEdit: null, stamp: '' }) as unknown as Sketch;
const bp = boardPaths('/p/.squad');

describe('each letter is one look across the sketch', () => {
  const s = sketch(screen('sign-in', 1, 2, [variant(1, 'A'), variant(2, 'B')]), screen('create', 2, 4, [variant(3, 'A'), variant(4, 'A'), variant(5, 'B')]), screen('plain', 3, 1, [variant(1)]));

  it('gives each letter the newest drawing of that letter on every other screen', () => {
    const b = letterFlow(bp, s, 'B', 'new');
    expect(b.map((x) => x.name)).toEqual(['sign-in', 'create']);
    expect(b[1]!.files.mobile).toMatch(/create\/v5\//);
    expect(letterFlow(bp, s, 'A', 'create').map((x) => x.name)).toEqual(['sign-in']);
    expect(letterFlow(bp, s, 'C', 'new')).toEqual([]);
  });

  it('tells the Designer to draw the letter in that letter\'s theme, not the look in use', () => {
    const follows = letterFlow(bp, s, 'A', 'new');
    expect(letterText('A', follows)).toMatch(/same theme as variant A of the other screens/);
    const prompt = chatScreenPrompt({ n: 1, of: 1, work: { name: 'New', change: 'Draw it' }, frames: ['mobile'], files: {}, language: 'English', variant: { n: 1, of: 2, letter: 'A', follows }, flow: { screens: [{ name: 'sign-in', files: { mobile: 'in-use.html' } }] } } as never);
    expect(prompt).toContain('variant A of the other screens');
    // The drawing in use (B's look) is not given as the look to match.
    expect(prompt).not.toContain('in-use.html');
  });

  it('puts in use the letter used most on the other screens, the first screen\'s on a tie', () => {
    expect(pickedLetter(s, 'new')).toBe('B');
    expect(pickedLetter(sketch(screen('sign-in', 1, 2, [variant(1, 'A'), variant(2, 'B')]), screen('create', 2, 1, [variant(1, 'A')])), 'new')).toBe('B');
    expect(pickedLetter(sketch(screen('a', 1, 1, [variant(1, 'B')]), screen('b', 2, 1, [variant(1, 'A')]), screen('c', 3, 1, [variant(1, 'A')])), 'new')).toBe('A');
    expect(pickedLetter(sketch(screen('plain', 1, 1, [variant(1)])), 'new')).toBeUndefined();
  });
});
