import { describe, expect, it } from 'vitest';
import { itemWords } from '../../console-ui/src/lib/contribute-words.js';
import type { Checklist, ChecklistItem } from '../../console-ui/src/api/contribution-types.js';

/** The "Up to date" item of the Contribute page, in both of the board's languages (BUG-1). */

const list = (up: ChecklistItem): Checklist => ({
  self: true,
  line: 'Ready: your stories go as pull requests.',
  host: 'GitHub',
  main: 'AzmSquad/squad-kit',
  copy: 'sara/squad-kit',
  items: [{ id: 'sign-in', title: 'Signed in to GitHub', state: 'done', line: 'Signed in as sara.' }, up],
  ready: true,
  left: 0,
});

describe('the Up to date item in words', () => {
  it('a base only on the copy: said plainly in English and Arabic, with no button', () => {
    const up: ChecklistItem = { id: 'up-to-date', title: 'Up to date with AzmSquad/squad-kit', state: 'info', note: 'only-on-copy', branch: 'studio', line: '' };
    expect(itemWords(up, list(up), 'en')).toEqual({ title: 'Up to date with squad-kit', line: 'studio is only on your copy, so there is nothing on AzmSquad/squad-kit to compare it with.' });
    const ar = itemWords(up, list(up), 'ar');
    expect(ar.line).toBe('الفرع studio موجود بس في نسختك، فما في شيء على AzmSquad/squad-kit نقارنه معه.');
    expect(ar.button).toBeUndefined();
  });

  it('GitHub failed while checking: the reason, in both languages, with no button', () => {
    const up: ChecklistItem = { id: 'up-to-date', title: 'Up to date with AzmSquad/squad-kit', state: 'info', note: 'not-checked', reason: 'GitHub said 503: Service Unavailable', line: '' };
    expect(itemWords(up, list(up), 'en')).toEqual({ title: 'Up to date with squad-kit', line: 'This could not be checked just now: GitHub said 503: Service Unavailable. Look again in a moment.' });
    expect(itemWords(up, list(up), 'ar').line).toBe('ما قدرنا نفحص هذا الآن: GitHub said 503: Service Unavailable. جرّب بعد شوي.');
  });

  it('behind, as before: the same words and its button', () => {
    const up: ChecklistItem = { id: 'up-to-date', title: 'Up to date with AzmSquad/squad-kit', state: 'todo', count: 2, line: '', action: { id: 'sync', name: 'Bring it up to date', route: 'POST /api/v1/contribute/sync', command: 'squad contribute --sync' } };
    expect(itemWords(up, list(up), 'en')).toEqual({ title: 'Up to date with squad-kit', line: '2 new changes on squad-kit since your copy. Bring them in before you start.', button: 'Bring it up to date' });
  });
});
