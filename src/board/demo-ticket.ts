import type { Activity, Ticket } from './types.js';

/** What every sample ticket of the demo board starts from (board/demo.ts and board/demo-proof.ts). */

/** Minutes before now, as an ISO time, so the seeded board always looks fresh. */
export function ago(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function base(id: string, title: string, over: Partial<Ticket>): Ticket {
  return {
    id,
    title,
    ask: title,
    kind: 'feature',
    source: { type: 'manual' },
    priority: 'normal',
    stage: 'tickets',
    status: '',
    waiting: null,
    createdAt: ago(600),
    createdBy: 'Momen',
    builder: 'Codex',
    reviewer: 'Claude',
    activity: [],
    ...over,
  };
}

export const log = (entries: [number, Activity['who'], string][]): Activity[] =>
  entries.map(([m, who, text]) => ({ at: ago(m), who, text }));
