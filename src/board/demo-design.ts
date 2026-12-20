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

/** The cases in the sample's picture of the case list (templates/demo/proof/sk139-before.png), row by row. */
const CASES: [number: string, title: string, court: string, hearing: string, status: 'Open' | 'Waiting'][] = [
  ['1446/2375', 'Contract dispute, Al-Noor Trading', 'Riyadh Commercial', '03/11/2026', 'Open'],
  ['1446/2376', 'Lease termination, Building 14', 'Jeddah General', '04/11/2026', 'Open'],
  ['1446/2377', 'Labor claim, unpaid wages', 'Riyadh Labor', '04/11/2026', 'Waiting'],
  ['1446/2378', 'Inheritance division', 'Dammam Personal', '05/11/2026', 'Open'],
  ['1446/2379', 'Vehicle damage claim', 'Riyadh General', '06/11/2026', 'Open'],
  ['1446/2380', 'Partnership exit', 'Jeddah Commercial', '06/11/2026', 'Waiting'],
  ['1446/2381', 'Unpaid invoice, Gulf Supplies', 'Riyadh Commercial', '07/11/2026', 'Open'],
  ['1446/2382', 'Custody arrangement', 'Makkah Personal', '09/11/2026', 'Open'],
];

const caseRow = ([number, title, court, hearing, status]: (typeof CASES)[number]) =>
  `<tr data-status="${status}"><td class="no">${number}</td><td>${title}</td><td>${court}</td><td>${hearing}</td><td><span class="st">${status}</span></td></tr>`;

/**
 * The case list as the picture shows it, everything on it kept, with the new status filter in place and marked. It opens
 * on "All", so nothing from the picture is missing until the person picks a status.
 */
const STATUS_FILTER_MOCKUP = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Cases: status filter</title><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.4 -apple-system,"Helvetica Neue",Arial,sans-serif;background:#f4f6f8;color:#1b2733}
header{display:flex;flex-wrap:wrap;align-items:center;column-gap:28px;min-height:58px;padding:0 24px;background:#fff;border-bottom:1px solid #e3e7eb}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:16px}.logo{width:26px;height:26px;border-radius:7px;background:#1f6f5c}
nav{display:flex;gap:22px}nav a{line-height:55px;border-bottom:2px solid transparent;color:#66727f}nav a.on{color:#1b2733;font-weight:700;border-color:#1f6f5c}
.right{display:flex;align-items:center;gap:28px;margin-left:auto;padding:8px 0}.dark{display:flex;align-items:center;gap:8px;font-size:13px;color:#66727f}
.switch{width:38px;height:22px;padding:3px;border-radius:11px;background:#e3e7eb}.switch i{display:block;width:16px;height:16px;border-radius:50%;background:#fff}
.who{display:flex;align-items:center;gap:8px;font-weight:700}.badge{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#e8f2ef;color:#1f6f5c;font-size:12px}
main{padding:24px}h1{font-size:22px;line-height:30px;margin:0 0 17px}.btn{display:inline-block;padding:10px 16px;border-radius:9px;background:#1f6f5c;color:#fff;font-weight:700}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:16px 0}.tile{padding:16px;background:#fff;border:1px solid #e3e7eb;border-radius:12px;font-size:12.5px;color:#66727f}.tile b{display:block;margin-top:4px;font-size:24px;color:#1b2733}
.new{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:30px 0 20px;padding:8px 10px;border-radius:10px;outline:2px dashed #2f6feb}
.tag{position:absolute;top:-20px;right:10px;padding:2px 8px;border-radius:5px;background:#2f6feb;color:#fff;font-size:11px;font-weight:700}
.chip{padding:5px 13px;border:1px solid #e3e7eb;border-radius:16px;background:#fff;color:#1b2733;font:inherit;cursor:pointer}.chip[aria-pressed=true]{border-color:#1f6f5c;background:#1f6f5c;color:#fff}
table{width:100%;border-spacing:0;background:#fff;border:1px solid #e3e7eb;border-radius:12px;overflow:hidden}th{padding:11px 16px;text-align:left;font-size:12px;color:#66727f;background:#fafbfc}
td{padding:11px 16px;border-top:1px solid #e3e7eb}.no{font-family:ui-monospace,Menlo,monospace;font-size:13px}.st{padding:3px 8px;border-radius:6px;background:#e8f2ef;color:#1f6f5c;font-size:12px;font-weight:700}
[hidden]{display:none}
</style></head><body>
<header><span class="brand"><span class="logo"></span>Case portal</span><nav><a class="on">Cases</a><a>Hearings</a><a>Documents</a><a>Reports</a></nav>
<span class="right"><span class="dark">Dark mode <span class="switch"><i></i></span></span><span class="who"><span class="badge">SA</span>Sara Al-Harbi</span></span></header>
<main><h1>Cases</h1><span class="btn">New case</span>
<div class="tiles"><div class="tile">Open cases<b>1,284</b></div><div class="tile">Hearings today<b>36</b></div><div class="tile">Waiting for documents<b>112</b></div><div class="tile">Closed this week<b>214</b></div></div>
<div class="new" role="group" aria-label="Show cases by status"><span class="tag">New</span>Show ${['All', 'Open', 'Waiting', 'Closed'].map((s) => `<button type="button" class="chip" aria-pressed="${s === 'All'}">${s}</button>`).join('')}</div>
<table><thead><tr><th>Case number</th><th>Title</th><th>Court</th><th>Next hearing</th><th>Status</th></tr></thead><tbody>
${CASES.map(caseRow).join('\n')}
<tr id="none" hidden><td colspan="5">No cases with this status.</td></tr></tbody></table></main>
<script>
var chips=[].slice.call(document.querySelectorAll('.chip')),rows=[].slice.call(document.querySelectorAll('tr[data-status]'));
chips.forEach(function(chip){chip.addEventListener('click',function(){
var pick=chip.textContent,shown=0;
chips.forEach(function(c){c.setAttribute('aria-pressed',String(c===chip))});
rows.forEach(function(r){r.hidden=pick!=='All'&&r.dataset.status!==pick;if(!r.hidden)shown++});
document.getElementById('none').hidden=shown>0;
})});
</script></body></html>`;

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
  const filter = designStory('SK-157', 'Filter the case list by status', {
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
  const reminders = designStory('SK-158', 'Choose when hearing reminders go out', {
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
