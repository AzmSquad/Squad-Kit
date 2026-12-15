import type { AppFault, Ticket } from '../board/types.js';
import { judgeQuestion } from './question-filter.js';
import { plainParts } from './shots.js';
import { criterionText, doneWhenCount, lowerFirst, numbersWords, withStop, type OpenRow } from './proof-verdict.js';

/**
 * A fault in the app itself, named by the Tester in its proof: "the name box cannot be typed into". It only changes the
 * card of a "done when" not shown yet: what it says, and which way out comes first. It never sends anything to the
 * Builder and never passes or stops a proof by itself (BUG-6.1). The person sends it.
 */

/** Said on the card when the Tester's own words were all too technical for it. The Builder still gets them. */
const NOT_PLAIN = 'Something in the app stops this from working.';

/** A fault as the Tester's answer names it. */
interface SaidFault {
  criterion?: unknown;
  what?: unknown;
  fix?: unknown;
}

const line = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 600) : '');

/** The numbers of the "done when" an answer names a fault for: each is accounted for, with or without a picture. */
export function faultNumbers(answer: unknown): number[] {
  const list = (answer as { appFaults?: unknown } | null)?.appFaults;
  return Array.isArray(list) ? (list as SaidFault[]).filter((f) => line(f?.what)).map((f) => Number(f.criterion)) : [];
}

/**
 * The faults of one answer, one per "done when". `plain` gives the words for the person (the Tester's technical
 * sentences left out), or null for words nobody may put to them: then the fault is left out.
 */
export function readFaults(t: Pick<Ticket, 'criteria' | 'notes'>, answer: unknown, plain: (text: string) => string | null, technical: (sentence: string) => boolean): AppFault[] {
  const list = (answer as { appFaults?: unknown } | null)?.appFaults;
  const out = new Map<string, AppFault>();
  for (const f of Array.isArray(list) ? (list as SaidFault[]) : []) {
    const criterion = criterionText(t, Number(f?.criterion));
    const raw = line(f?.what);
    if (!criterion || !raw) continue;
    const what = plain(raw);
    if (what === null) continue;
    const rawFix = line(f.fix);
    // The fix is for the Builder first: the card shows what is plain of it, and never an ask put to the person.
    const verdict = judgeQuestion({ text: rawFix });
    const fix = !rawFix || (!verdict.pass && verdict.kind === 'not-allowed') ? '' : plainParts(rawFix, technical).kept;
    const said = `${withStop(raw)}${rawFix ? ` The small fix: ${withStop(rawFix)}` : ''}`;
    out.set(criterion, { criterion, what: what || NOT_PLAIN, ...(fix ? { fix } : {}), ...(what !== raw || fix !== rawFix ? { said } : {}) });
  }
  return [...out.values()];
}

/** The faults with their "done when" numbers, in the order of the list. */
function numbered(t: Pick<Ticket, 'criteria' | 'notes' | 'appFaults'>): { n: number; fault: AppFault }[] {
  return Array.from({ length: doneWhenCount(t) }, (_, i) => i + 1).flatMap((n) => {
    const fault = t.appFaults?.find((f) => f.criterion === criterionText(t, n));
    return fault ? [{ n, fault }] : [];
  });
}

/** The card's lines about the faults. One fault is in the card's own sentence, so only its small fix needs a line. */
export function faultPoints(t: Pick<Ticket, 'criteria' | 'notes' | 'appFaults'>): string[] {
  const all = numbered(t);
  if (all.length === 1) return all[0]!.fault.fix ? [`The small fix the Tester suggests: ${withStop(all[0]!.fault.fix)}`] : [];
  return all.map(({ n, fault }) => `The fault in "done when" ${n}: ${withStop(fault.what)}${fault.fix ? ` The small fix: ${withStop(fault.fix)}` : ''}`);
}

/** The card when the Tester named a fault: what is wrong in the app first, then what is not shown. Null with none named. */
export function faultStop(t: Pick<Ticket, 'criteria' | 'notes' | 'appFaults'>, rows: OpenRow[]): { question: string; points: string[] } | null {
  const all = numbered(t);
  if (!all.length) return null;
  const which = numbersWords(all.map(({ n }) => n));
  const question =
    all.length === 1
      ? `The Tester says the app is at fault, so "done when" ${which} is not shown yet: ${lowerFirst(withStop(all[0]!.fault.what))}`
      : `The Tester says the app is at fault, so "done when" ${which} are not shown yet.`;
  return { question, points: [...faultPoints(t), ...rows.map((r) => `"Done when" ${r.criterion}, ${r.text}: ${r.why}`)] };
}

/** One line per fault for the Builder, in the Tester's own words. */
export function faultLines(t: Pick<Ticket, 'criteria' | 'notes' | 'appFaults'>): string[] {
  return numbered(t).map(({ n, fault }) => `"Done when" ${n} (${fault.criterion}): ${fault.said ?? `${withStop(fault.what)}${fault.fix ? ` The small fix: ${withStop(fault.fix)}` : ''}`}`);
}
