import kleur from 'kleur';
import { input, select } from '@inquirer/prompts';
import * as ui from '../ui/index.js';
import { NEEDS_WHAT_TO_FIX, decideStuckBeside } from '../board/actions.js';
import { requireTicket } from '../board/store.js';
import { board, endingSaves } from './board.js';

const out = (s = '') => process.stdout.write(`${s}\n`);

/** `squad decide RO-31 2 --note "..."`: the same choice as a button on the board's stopped card, counted from 1. */
export async function runDecide(ticketId: string, choice?: string, opts: { note?: string; reason?: string } = {}): Promise<void> {
  const bp = board();
  const t = requireTicket(bp, ticketId);
  if (!t.stuck || t.waiting?.kind !== 'stuck') throw new Error(`${t.id} is not stuck.`);
  let index = choice ? Number(choice) - 1 : NaN;
  const ask = Number.isNaN(index);
  if (ask) {
    out();
    out(`  ${t.stuck.question}`);
    for (const line of t.stuck.points ?? []) out(`  - ${line}`);
    index = await select({
      message: 'What should happen?',
      choices: t.stuck.options.map((o, i) => ({ name: `${o.name}  ${kleur.gray(o.note)}`, value: i })),
    });
  }
  const option = t.stuck.options[index];
  const way = option?.do;
  let { note, reason } = opts;
  if ((way === 'continue' || way === 'skip-hooks') && !reason?.trim()) {
    if (!ask) throw new Error('Add --reason "why". It shows on the ticket, the pull request and the release notes.');
    reason = await input({ message: `${way === 'continue' ? 'Why continue anyway?' : "Why save without the project's own check?"} (shows on the ticket, the pull request and the release notes)`, validate: (v) => (v.trim() ? true : 'Write a short reason.') });
  }
  if (option?.needsNote && !note?.trim()) {
    // The board refuses it too (board/actions/decide.ts); here it is asked for, or the command says how to add it.
    if (!ask) throw new Error(`${NEEDS_WHAT_TO_FIX} Add --note "what to fix".`);
    note = await input({ message: 'What should the Builder fix?', validate: (v) => (v.trim() ? true : 'Write what to fix.') });
  }
  if ((way === 'retry' || way === 'send-fix') && ask && note === undefined) note = await input({ message: 'A note for the squad (optional, Enter to skip)' });
  if (way === 'yourself' && t.worktree) out(`  The ticket's copy: ${t.worktree}`);
  await endingSaves(bp, () => decideStuckBeside(bp, t.id, index, { note, reason }));
  ui.success(way === 'yourself' ? 'OK. The checks, review and proof run again on your fix.' : `Decided: "${option?.name}".`);
}
