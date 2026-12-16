import fs from 'node:fs';
import path from 'node:path';
import { ticketDir, writeTicket, type BoardPaths } from './store.js';
import type { Activity, Ticket } from './types.js';

/**
 * Two sample stories whose design waits for the person (BUG-5): one drawn on a picture of the real page, so "How it
 * will look" has its After and Before switch, and one whose design went on without a picture, with the activity line
 * that says why, so the mockup shows alone.
 */

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const log = (entries: [number, Activity['who'], string][]): Activity[] => entries.map(([m, who, text]) => ({ at: ago(m), who, text }));

/** The case list as the picture shows it, with the new status filter in place and marked. */
const STATUS_FILTER_MOCKUP = `<!doctype html><html><head><meta charset="utf-8"><title>Cases: status filter</title><style>
body{margin:0;font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#f3f4f6;color:#1f2937}
header{display:flex;align-items:center;gap:22px;padding:14px 24px;background:#fff;border-bottom:1px solid #e5e7eb}
.logo{width:26px;height:26px;border-radius:7px;background:#1f6f5c}.brand{font-weight:700;font-size:17px}
nav a{margin-right:20px;color:#4b5563;font-size:14px}nav a.on{color:#111;font-weight:700;border-bottom:2px solid #1f6f5c;padding-bottom:12px}
.who{margin-left:auto;font-size:14px;font-weight:600}main{padding:20px 24px}h1{font-size:21px;margin:8px 0 16px}
.btn{display:inline-block;background:#1f6f5c;color:#fff;font-weight:700;font-size:14px;padding:10px 16px;border-radius:9px}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:16px 0}
.tile{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:14px 16px;font-size:13px;color:#4b5563}.tile b{display:block;font-size:22px;color:#111;margin-top:6px}
.new{position:relative;outline:2px dashed #2f6feb;outline-offset:4px;border-radius:10px;margin:18px 0 14px;padding:6px 0;display:flex;gap:8px;align-items:center;font-size:13px}
.new .tag{position:absolute;top:-16px;right:0;background:#2f6feb;color:#fff;font-size:11px;font-weight:700;padding:2px 8px;border-radius:5px}
.chip{border:1px solid #d1d5db;background:#fff;border-radius:16px;padding:5px 12px}.chip.on{background:#1f6f5c;color:#fff;border-color:#1f6f5c}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;font-size:14px}
th{text-align:left;font-size:12px;color:#6b7280;background:#f9fafb;padding:10px 16px}td{padding:11px 16px;border-top:1px solid #eef0f2}
.st{background:#e7f3ee;color:#1f6f5c;font-weight:700;font-size:12px;padding:2px 7px;border-radius:5px}
</style></head><body>
<header><span class="logo"></span><span class="brand">Case portal</span><nav><a class="on">Cases</a><a>Hearings</a><a>Documents</a><a>Reports</a></nav><span class="who">Sara Al-Harbi</span></header>
<main><h1>Cases</h1><span class="btn">New case</span>
<div class="tiles"><div class="tile">Open cases<b>1,284</b></div><div class="tile">Hearings today<b>36</b></div><div class="tile">Waiting for documents<b>112</b></div><div class="tile">Closed this week<b>214</b></div></div>
<div class="new"><span class="tag">New</span>Show <span class="chip">All</span><span class="chip on">Open</span><span class="chip">Waiting</span><span class="chip">Closed</span></div>
<table><tr><th>Case number</th><th>Title</th><th>Court</th><th>Next hearing</th><th>Status</th></tr>
<tr><td>1446/2375</td><td>Contract dispute, Al-Noor Trading</td><td>Riyadh Commercial</td><td>03/11/2026</td><td><span class="st">Open</span></td></tr>
<tr><td>1446/2376</td><td>Lease termination, Building 14</td><td>Jeddah General</td><td>04/11/2026</td><td><span class="st">Open</span></td></tr>
<tr><td>1446/2378</td><td>Inheritance division</td><td>Dammam Personal</td><td>05/11/2026</td><td><span class="st">Open</span></td></tr>
<tr><td>1446/2379</td><td>Vehicle damage claim</td><td>Riyadh General</td><td>06/11/2026</td><td><span class="st">Open</span></td></tr>
</table></main></body></html>`;

/** A small settings card, drawn with no picture to start from. */
const REMINDER_MOCKUP = `<!doctype html><html><head><meta charset="utf-8"><title>Hearing reminders</title><style>
body{margin:0;padding:24px;font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#f3f4f6;color:#1f2937}
.card{max-width:520px;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:18px 20px}
h1{font-size:18px;margin:0 0 12px}label{display:flex;justify-content:space-between;padding:10px 0;border-top:1px solid #eef0f2;font-size:14px}
select{font-size:14px}
</style></head><body><div class="card"><h1>Hearing reminders</h1>
<label>Send a reminder <select><option>1 day before</option><option>2 days before</option><option>1 week before</option></select></label>
<label>Also by email <input type="checkbox" checked></label></div></body></html>`;

function designStory(id: string, title: string, over: Partial<Ticket>): Ticket {
  return {
    id,
    title,
    ask: title,
    kind: 'feature',
    source: { type: 'manual' },
    priority: 'normal',
    stage: 'specs',
    status: 'Design ready for you',
    waiting: { kind: 'plan', summary: 'The design is ready: is this how to build it?' },
    createdAt: ago(80),
    createdBy: 'Momen',
    builder: 'Codex',
    reviewer: 'Claude',
    specApproved: { by: 'Momen', at: ago(30) },
    activity: [],
    ...over,
  };
}

function writeMockup(bp: BoardPaths, id: string, html: string): string {
  const dir = ticketDir(bp, id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'mockup.html');
  fs.writeFileSync(file, html);
  return file;
}

/** Writes both stories, with their mockups. The "before" picture is the sample's own picture of the case list. */
export function seedDesignStories(bp: BoardPaths, owner: string): void {
  const filter = designStory('SK-156', 'Filter the case list by status', {
    ask: 'Clerks only want to see open cases most of the day. Let them filter the case list by status.',
    story: 'As a clerk, I want to filter the case list by status, so I see only the cases I work on now.',
    criteria: [
      { given: 'I am on the case list', when: 'I pick "Open"', then: 'I see only the open cases' },
      { given: 'I picked a status', when: 'I come back to the case list', then: 'it still shows that status' },
    ],
    decision: {
      title: 'Where the status filter lives',
      options: [
        { name: 'A row of choices above the case list', note: 'One click, right where the cases are.', chosen: true },
        { name: 'A menu in the table header', note: 'Saves space, but clerks would have to find it.', chosen: false },
      ],
      why: 'Clerks switch status many times a day, so it must be one click away, next to the list.',
    },
    work: { steps: 3, tests: 3, screens: 1 },
    steps: [
      { title: 'Add the status choices above the case list', status: 'todo' },
      { title: 'Keep the chosen status when the clerk comes back', status: 'todo' },
      { title: 'Tests for every "done when"', status: 'todo' },
    ],
    proof: [{ criterion: 'Given I am on the case list, when I pick "Open", then I see only the open cases', before: 'sk139-before.png', after: '', beforeLabel: 'Before', afterLabel: 'After' }],
    mockupBefore: 'sk139-before.png',
    activity: log([
      [3, 'architect', 'Wrote the design'],
      [3, 'architect', 'Made a mockup of how the screen will look'],
      [9, 'tester', 'Took 1 picture of the screens as they are now, for the design'],
      [12, 'tester', 'squad-kit started the app'],
      [29, 'you', 'Approved the spec'],
    ]),
  });
  const reminders = designStory('SK-157', 'Choose when hearing reminders go out', {
    ask: 'Some lawyers want the hearing reminder a week before, not a day before.',
    story: 'As a lawyer, I want to choose when my hearing reminder goes out, so I have time to prepare.',
    criteria: [{ given: 'I am on my reminder settings', when: 'I pick "1 week before"', then: 'my next reminder goes out a week before the hearing' }],
    work: { steps: 2, tests: 2, screens: 1 },
    steps: [
      { title: 'Add the reminder choice to the settings', status: 'todo' },
      { title: 'Tests for every "done when"', status: 'todo' },
    ],
    activity: log([
      [4, 'architect', 'Wrote the design'],
      [4, 'architect', 'Made a mockup of how the screen will look'],
      [6, 'tester', 'Could not take the before screenshots, as the app could not start, so the design goes on without a picture of the screen'],
      [14, 'you', 'Approved the spec'],
    ]),
  });
  writeTicket(bp, { ...filter, mockup: writeMockup(bp, filter.id, STATUS_FILTER_MOCKUP), owner });
  writeTicket(bp, { ...reminders, mockup: writeMockup(bp, reminders.id, REMINDER_MOCKUP), owner });
}
