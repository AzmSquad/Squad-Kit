import { detectStack } from '../board/stack.js';
import path from 'node:path';
import { listDecisions, listTickets, readMeta, readTicket, type BoardPaths } from '../board/store.js';
import type { Ticket } from '../board/types.js';
import { STEPS, agentInstructions, readAgent, type AgentRole } from './agents.js';
import * as P from './prompts.js';
import { repoFor, rulesFiles } from './repos.js';
import { openTicketsFor } from './depends.js';
import { designerPrompt, designerRules, exampleBrief } from './studio-prompts.js';
import { exampleChatPrompt } from './studio-chat-prompts.js';
import { exampleLinkBrief, linkPrompt } from './studio-link-prompts.js';

/**
 * The core prompts of a role, read only, filled in from a real ticket so the team sees exactly what the agent reads.
 * The team's own instructions for each step are shown next to them: they are added, never swapped in.
 */

export interface CorePrompt {
  step: string;
  name: string;
  prompt: string;
  /** What the team adds for this step (general and step instructions), as the agent gets it. */
  team: string;
}

/** A plain example ticket for boards with nothing written yet. */
function example(): Ticket {
  return {
    id: 'EXAMPLE',
    title: 'Limit bookings per day',
    ask: 'Clerks book too many slots for one person.',
    kind: 'feature',
    source: { type: 'manual' },
    priority: 'normal',
    stage: 'specs',
    status: '',
    waiting: null,
    createdAt: new Date().toISOString(),
    createdBy: 'you',
    activity: [],
    questions: [{ id: 'q1', from: 'analyst', text: 'How many bookings a day?', options: ['3', '5'], answer: { choice: '3' } }],
    story: 'As a clerk, I want at most 3 bookings a day per person, so one person cannot take every slot.',
    criteria: [{ given: 'a person with 3 bookings today', when: 'they book again', then: 'they see an error' }],
    steps: [
      { title: 'Add the count query', status: 'todo' },
      { title: 'Write the tests', status: 'todo' },
    ],
  };
}

/** The ticket asked for, else the newest one with a story, else an example. */
export function previewTicket(bp: BoardPaths, id?: string): Ticket {
  const asked = id ? readTicket(bp, id) : null;
  if (asked) return asked;
  const real = listTickets(bp)
    .filter((t) => t.story)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return real ?? example();
}

export async function corePrompts(bp: BoardPaths, role: AgentRole, ticketId?: string): Promise<{ ticket: { id: string; title: string }; prompts: CorePrompt[] }> {
  const meta = readMeta(bp);
  const decisions = listDecisions(bp);
  const t = previewTicket(bp, ticketId);
  const root = bp.root;
  const ctx: P.PromptContext = { rules: rulesFiles(root), repo: repoFor(meta, t) };
  const others = await openTicketsFor(bp, t);
  const text: Record<string, () => string> = {
    questions: () => P.intakePrompt(meta, decisions, t, ctx),
    spec: () => P.specPrompt(t, undefined, false, others, meta),
    scan: () => P.scanPrompt(meta, [], ctx),
    design: () => P.designPrompt(t, undefined, meta, false, others),
    blueprint: () => P.blueprintPrompt(meta, decisions, detectStack(root, meta).map((x) => x.name)),
    build: () => P.buildPrompt(meta, decisions, t, ctx),
    fix: () =>
      [
        P.fixChecksPrompt([{ name: 'Tests', command: repoFor(meta, t).commands.test ?? 'npm test', output: '(the failing output goes here)' }]),
        P.reviewFixPrompt(['(the Reviewer\'s comments go here)']),
        P.proofFixPrompt(['(what the screenshots show does not work yet goes here)']),
        P.proofSentPrompt({ faults: ['(the fault the Tester named in the app goes here)'], findings: ['(what the Tester found goes here)'], note: '(your note goes here)' }),
        P.changeFixPrompt('(what you found goes here)'),
      ].join('\n\n────────\n\n'),
    // The review, then squad-kit's own check of the screenshots, which the Reviewer also does.
    review: () =>
      [
        P.reviewPrompt(meta, decisions, t, 1, ctx),
        P.proofCheckPrompt(t, [{ criterion: 1, file: '(the picture for "done when" 1 goes here)', note: '(what the Tester says it shows goes here)' }]),
      ].join('\n\n────────\n\n'),
    proof: () => P.proofPrompt(meta, t, 'after', ctx),
    // The Designer works outside tickets: its steps are filled in from an example Studio brief, after its own rules.
    draw: () => [designerRules(), designerPrompt(exampleBrief('draw', meta.project))].join('\n\n────────\n\n'),
    change: () => [designerRules(), designerPrompt(exampleBrief('change', meta.project))].join('\n\n────────\n\n'),
    system: () => [designerRules(), designerPrompt(exampleBrief('system', meta.project))].join('\n\n────────\n\n'),
    chat: () => [designerRules(), exampleChatPrompt(meta.project)].join('\n\n────────\n\n'),
    link: () => [designerRules(), linkPrompt(exampleLinkBrief(meta.project))].join('\n\n────────\n\n'),
  };
  const agent = readAgent(bp, role);
  return {
    ticket: { id: t.id, title: t.title },
    prompts: STEPS[role].map((s) => ({ step: s.id, name: s.name, prompt: text[s.id]?.() ?? '', team: agentInstructions(agent, s.id) })),
  };
}
