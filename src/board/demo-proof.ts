import { wayOptions } from './actions/decide.js';
import { ago, base, log } from './demo-ticket.js';
import type { Ticket } from './types.js';

/** The sample tickets stopped at the proof: one not working yet, one not shown, and one where the app is at fault. */
export function demoProofStops(): Ticket[] {
  return [
    // The screenshots still show a "done when" not working after the Builder's second round: a plain stop with ways out.
    // Each row shows its own verdict: met, not working yet, not shown yet.
    base('SK-135', 'Case search on a phone', {
      ask: 'Clerks in court use their phones. The case search must work on a phone screen.',
      stage: 'review',
      status: 'The screenshots show it is not working yet',
      waiting: { kind: 'stuck', summary: 'The screenshots show it is not working yet: needs one decision' },
      retryPhase: 'proof-fix',
      proofRound: 2,
      story: 'As a clerk in court, I want to search cases on my phone, so I find a case without a laptop.',
      criteria: [
        { given: "I'm on the case list on a phone", when: 'I open it', then: 'the search box shows above the list' },
        { given: "I'm on the case list on a phone", when: 'I scroll the results', then: 'the page fits the screen and does not scroll sideways' },
        { given: 'I searched on a phone', when: 'I open a case', then: 'the back button returns to my results' },
      ],
      specApproved: { by: 'Momen', at: ago(90) },
      steps: [
        { title: 'Search box on small screens', status: 'done', minutes: 4 },
        { title: 'Results list on small screens', status: 'done', minutes: 5 },
        { title: 'Tests for every "done when"', status: 'done', minutes: 3 },
      ],
      work: { steps: 3, tests: 6, screens: 3 },
      gates: { checks: 'pass', checksText: '14 of 14 checks pass', review: 'pass', reviewBy: 'Claude', proof: 'fail' },
      proof: [
        {
          criterion: 'The search box shows above the list',
          before: 'sk139-before.png',
          after: 'sk139-after.png',
          beforeLabel: 'Before',
          afterLabel: 'After',
          note: 'The search box sits above the case list on a phone screen.',
          page: '/cases',
          shows: 'met',
        },
        {
          criterion: 'The page fits the screen and does not scroll sideways',
          before: 'sk139-before.png',
          after: 'sk139-after.png',
          beforeLabel: 'Before',
          afterLabel: 'After',
          note: 'The results list is wider than the phone screen.',
          page: '/cases',
          shows: 'broken',
          why: 'At phone width the results list runs off the right edge, so the page scrolls sideways.',
        },
        {
          criterion: 'The back button returns to my results',
          before: 'sk139-before.png',
          after: 'sk139-after.png',
          beforeLabel: 'Before',
          afterLabel: 'After',
          note: 'The case page is open.',
          page: '/cases/4417',
          more: [{ after: 'sk148-light.png', page: '/cases', note: 'The results before opening the case.' }],
          shows: 'not-shown',
          why: 'The pictures show the case page and the results before it, but not the results after pressing the back button.',
        },
      ],
      stuck: {
        gate: 'proof',
        kind: 'broken',
        question: 'The screenshots show "done when" 2 is not working yet: at phone width the results list runs off the right edge, so the page scrolls sideways.',
        points: ['"Done when" 2: The page fits the screen and does not scroll sideways', '"Done when" 3, The back button returns to my results: The pictures show the case page and the results before it, but not the results after pressing the back button.'],
        options: wayOptions({ gate: 'proof', kind: 'broken', copy: true }),
      },
      activity: log([
        [3, 'tester', 'Still not working after 2 rounds: "done when" 2'],
        [4, 'reviewer', 'Looked at the pictures of each "done when": 1 shown working, 1 not working yet, 1 not shown yet'],
        [12, 'builder', 'Fixed what the screenshots showed'],
        [20, 'tester', 'The screenshots show one "done when" not working yet, so the Builder fixes it: "done when" 2: At phone width the results list runs off the right edge.'],
      ]),
    }),
    // The Tester could not get a "done when" into a picture, even with squad-kit's advice, and named no fault in the app: the
    // pictures come first, and the Builder gets it only with the person's note.
    base('SK-155', 'Hearing room on the case page', {
      ask: 'Clerks want to see the hearing room on the case page, with the room number.',
      stage: 'review',
      status: 'The screenshots do not show it yet',
      waiting: { kind: 'stuck', summary: 'The screenshots do not show it yet: needs one decision' },
      retryPhase: 'proof',
      story: 'As a clerk, I want to see the hearing room on the case page, so I know where to go.',
      criteria: [
        { given: 'a case with a hearing', when: 'I open the case page', then: 'the hearing room shows with its number' },
        { given: 'a case with no hearing yet', when: 'I open the case page', then: 'it says no room yet' },
      ],
      specApproved: { by: 'Momen', at: ago(70) },
      steps: [
        { title: 'Add the hearing room to the case page', status: 'done', minutes: 3 },
        { title: 'Tests for every "done when"', status: 'done', minutes: 2 },
      ],
      work: { steps: 2, tests: 3, screens: 2 },
      gates: { checks: 'pass', checksText: '9 of 9 checks pass', review: 'pass', reviewBy: 'Claude', proof: 'fail' },
      proof: [
        {
          criterion: 'The hearing room shows with its number',
          before: 'sk139-before.png',
          after: 'sk139-after.png',
          beforeLabel: 'Before',
          afterLabel: 'After',
          note: 'Room 4 shows under the hearing date.',
          page: '/cases/4417',
          shows: 'met',
        },
        {
          criterion: 'It says no room yet',
          before: 'sk139-before.png',
          after: 'sk139-after.png',
          beforeLabel: 'Before',
          afterLabel: 'After',
          note: 'The case page is open.',
          page: '/cases/4502',
          shows: 'not-shown',
          why: 'The picture shows a case with a hearing, so the words for a case with no hearing are not in it.',
        },
      ],
      stuck: {
        gate: 'proof',
        kind: 'not-shown',
        question: 'The squad could not show "done when" 2 on a screen. Try it yourself, or ask a question.',
        points: ['"Done when" 2, It says no room yet: The picture shows a case with a hearing, so the words for a case with no hearing are not in it.'],
        options: wayOptions({ gate: 'proof', kind: 'not-shown', copy: true }),
      },
      activity: log([
        [3, 'tester', 'Could not show "done when" 2 on a screen after 2 more tries'],
        [4, 'reviewer', 'Looked at the pictures of each "done when": 1 shown working, 1 not shown yet'],
        [8, 'tester', 'The screenshots do not show "done when" 2 clearly yet, so the Tester takes it again (try 2 of 2)'],
        [11, 'tester', 'The screenshots do not show "done when" 2 clearly yet, so the Tester takes it again (try 1 of 2)'],
      ]),
    }),
    // The app itself is at fault, and the Tester named it: the fault leads the card, and the Builder is the first way out.
    base('SK-156', 'Clerk notes on a phone', {
      ask: 'Clerks in court want to add a note to a case from their phone.',
      stage: 'review',
      status: 'The screenshots do not show it yet',
      waiting: { kind: 'stuck', summary: 'The screenshots do not show it yet: needs one decision' },
      retryPhase: 'proof',
      story: 'As a clerk in court, I want to add a note to a case on my phone, so I do not forget it later.',
      criteria: [
        { given: 'a case on a phone', when: 'I open it', then: 'the note box shows under the hearing date' },
        { given: 'a case on a phone', when: 'I write a note and press Save', then: 'the note shows on the case with my name' },
      ],
      specApproved: { by: 'Momen', at: ago(80) },
      steps: [
        { title: 'Add the note box to the case page on a phone', status: 'done', minutes: 4 },
        { title: 'Tests for every "done when"', status: 'done', minutes: 2 },
      ],
      work: { steps: 2, tests: 4, screens: 2 },
      gates: { checks: 'pass', checksText: '11 of 11 checks pass', review: 'pass', reviewBy: 'Claude', proof: 'fail' },
      proof: [
        {
          criterion: 'The note box shows under the hearing date',
          before: 'sk139-before.png',
          after: 'sk139-after.png',
          beforeLabel: 'Before',
          afterLabel: 'After',
          note: 'The note box shows under the hearing date.',
          page: '/cases/4417',
          shows: 'met',
        },
        {
          criterion: 'The note shows on the case with my name',
          before: 'sk139-before.png',
          after: 'sk139-after.png',
          beforeLabel: 'Before',
          afterLabel: 'After',
          note: 'The note box stays empty after typing in it.',
          page: '/cases/4417',
          shows: 'not-shown',
          why: 'The picture shows an empty note box, so no saved note is in it.',
        },
      ],
      appFaults: [{ criterion: 'The note shows on the case with my name', what: 'The note box cannot be typed into on a phone.', fix: 'Let people type in the note box: it is set to read only on small screens.' }],
      stuck: {
        gate: 'proof',
        kind: 'not-shown',
        question: 'The Tester says the app is at fault, so "done when" 2 is not shown yet: the note box cannot be typed into on a phone.',
        points: [
          'The small fix the Tester suggests: Let people type in the note box: it is set to read only on small screens.',
          '"Done when" 2, The note shows on the case with my name: The picture shows an empty note box, so no saved note is in it.',
        ],
        options: wayOptions({ gate: 'proof', kind: 'not-shown', copy: true, fault: true }),
      },
      activity: log([
        [3, 'tester', 'Could not show "done when" 2 on a screen after 2 more tries'],
        [4, 'reviewer', 'Looked at the pictures of each "done when": 1 shown working, 1 not shown yet'],
        [8, 'tester', 'Says the app is at fault: The note box cannot be typed into on a phone.'],
        [11, 'tester', 'The screenshots do not show "done when" 2 clearly yet, so the Tester takes it again (try 1 of 2)'],
      ]),
    }),
  ];
}
