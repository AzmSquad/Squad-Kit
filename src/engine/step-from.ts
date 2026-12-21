import { StepFailure, type BrowserStep, type StepFrom } from '../modules/browser/types.js';

/**
 * A fill whose text the project's own running server gives, read when the step runs (#59): a one-time code it sent
 * at sign-in, kept in its test outbox. Each picture starts the app fresh and its code is new each time, so the code
 * can only be read in the middle of the picture's own steps. squad-kit reads it from the app's own address on this
 * computer, never anywhere else, and types it like any other fill.
 */

export const MAX_FIND = 200;
const MAX_TEXT = 500;
const MAX_ANSWER = 200 * 1024;
const FROM_FIELDS = new Set(['get', 'find', 'last']);

/** What is wrong with a fill's value or from, or null. Only fill takes from, and a fill takes value or from. */
export function fillProblem(s: BrowserStep): string | null {
  if (s.from === undefined) return s.action === 'fill' && typeof s.value !== 'string' ? 'fill needs value, or from' : null;
  if (s.action !== 'fill') return 'only fill takes from';
  if (s.value !== undefined) return 'fill takes value or from, not both';
  const f = s.from as unknown as Record<string, unknown>;
  if (!f || typeof f !== 'object' || Array.isArray(f)) return 'from must be an object, like { "get": "/api/dev/outbox", "find": "(\\\\d{6})", "last": true }';
  const extra = Object.keys(f).find((k) => !FROM_FIELDS.has(k));
  if (extra) return `from has a field squad-kit does not take: "${extra.slice(0, 40)}"`;
  // The Tester writes a phone number as it reads, "(415) 555-0173": saying how to write a space saves it a guess.
  if (typeof f.get === 'string' && /\s/.test(f.get)) return 'from.get has a space: write a space as %20 and + as %2B, like "/api/dev/outbox?to=%2B14155550173"';
  if (typeof f.get !== 'string' || !/^\/(?!\/)[^\s\\]*$/.test(f.get) || f.get.length > 500) return 'from.get must be a path on the app\'s own address, starting with "/", like "/api/dev/outbox"';
  if (f.find !== undefined) {
    if (typeof f.find !== 'string' || !f.find || f.find.length > MAX_FIND) return `from.find must be a pattern of at most ${MAX_FIND} characters`;
    try {
      new RegExp(f.find);
    } catch {
      return 'from.find is not a pattern squad-kit can read';
    }
  }
  if (f.last !== undefined && typeof f.last !== 'boolean') return 'from.last must be true or false';
  return null;
}

/** The text to type, from an answer: the first (or last) match of find, its first group if it has one; else all of it. */
export function pickText(answer: string, from: StepFrom): string | null {
  if (!from.find) return answer.trim().slice(0, MAX_TEXT) || null;
  const found = [...answer.matchAll(new RegExp(from.find, 'g'))].filter((m) => m[0] !== '');
  const m = from.last ? found.at(-1) : found[0];
  if (!m) return null;
  return (m[1] ?? m[0]).slice(0, MAX_TEXT);
}

/**
 * The step to run: a fill from the server becomes a fill with its value, read now from `base` (the app's own address).
 * Any other step is the same. A server that cannot be asked, or an answer with nothing to type, fails the step in words.
 */
export async function withValue(step: BrowserStep, base: string | undefined, ms: number, ask: typeof fetch = fetch): Promise<BrowserStep> {
  if (!step.from) return step;
  const { from, ...rest } = step;
  if (!base) throw new StepFailure('other', `squad-kit started no server for these pictures, so it could not read ${from.get}`);
  const url = new URL(from.get, base);
  if (url.origin !== new URL(base).origin) throw new StepFailure('blocked', `${from.get} is not on the app's own address`, url.href);
  let answer: string;
  try {
    const r = await ask(url, { signal: AbortSignal.timeout(Math.max(1000, Math.min(ms, 15_000))) });
    answer = (await r.text()).slice(0, MAX_ANSWER);
    if (!r.ok) throw new Error(`it answered ${r.status}`);
  } catch (err) {
    throw new StepFailure('other', `squad-kit could not read ${from.get} from the app's server: ${(err as Error).message}`);
  }
  const value = pickText(answer, from);
  if (value === null) throw new StepFailure('missing', from.find ? `nothing at ${from.get} matched ${from.find}` : `${from.get} answered with nothing`);
  return { ...rest, value };
}
