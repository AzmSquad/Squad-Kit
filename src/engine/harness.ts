import type { BoardMeta, NetworkLevel, Track } from '../board/types.js';
import type { BoardPaths } from '../board/store.js';
import { BUILDS_BY_ITSELF, MAX_BASE_TRIES, MAX_DECIDED, MAX_LANDING_WAIT_MS } from '../board/auto.js';
import { MAX_UPLOADS, MAX_UPLOAD_BYTES } from '../board/actions.js';
import { WARN_AT } from '../board/budget.js';
import { MAX_CHECKLIST_QUESTIONS, MAX_RULES, MAX_RULE_CHARS, MAX_TYPED_CHARS, readHarness, ruleNote, type Addition } from '../board/additions.js';
import { MAX_FOLDER_FILES, MAX_FOLDER_FILE_BYTES } from '../board/additions-folder.js';
import { MAX_PARTS, partsOf, severalParts } from '../board/parts.js';
import { MAX_RUN_STORIES } from '../board/epic-tree.js';
import { TRACKER_LOOK_MS } from '../board/epic-run.js';
import { parallelLimit } from '../core/settings.js';
import type { AgentRole } from './agents.js';
import { BRD_READ_MS, BRD_WRITE_MS, LONGEST_READ_MS } from './breakdown-job.js';
import { MAX_QUESTIONS } from './breakdown-prompts.js';
import { CHECK_MS, CHECK_SILENT_MS, MAX_ALONE, OUTSIDE_THE_GUARD_WORDS } from './checks.js';
import { ANDROID_CHECK_MS, ANDROID_SILENT_MS } from './gradle-dist.js';
import { TURN_WAIT_MS } from './copy-turn.js';
import { MAX_OLD, MAX_RUNS_ON_MAIN, ON_MAIN_MS } from './old-tests.js';
import { SEEN_DAYS, WEEK_DAYS, harnessSeen, type Need, type Seen, type StoryLink } from './harness-seen.js';
import { DOCKER_WAIT_MS } from './compose-run.js';
import { guardSupport } from './project-guard.js';
import { FLUTTER_STAMPS, flutterOnPath } from './flutter-sdk.js';
import { envFilesOf } from './env-file.js';
import { reposOf, rulesFiles } from './repos.js';
import { usesAndroid } from './android-env.js';
import { HOOK_MS, NETWORK_GIT_MS } from './git.js';
import { DEFAULT_QUALITY, QUALITIES, QUALITY_NOTE, QUALITY_PRESETS } from './levels.js';
import { BEFORE_SHOTS_MS, BLIP_WAITS_MIN, BUILD_STEP_MS, KEPT_APP_MS, MAX_CHECK_TRIES, MAX_REVIEW_ROUNDS, PROOF_STEP_MS, REVIEW_STEP_MS, WORDS_STEP_MS } from './live.js';
import { MAX_NOTE_BYTES } from './media.js';
import { OUTSIDE_LOOK_MS } from './merged-outside.js';
import { CHECK_ROUNDS, JOB_START_MS, UNRUN_MS } from './pr-checks.js';
import { LOOK_MS } from './contribution/look.js';
import { WAIT_LIMIT_MS } from './product-lock.js';
import { MIN_SIZE } from './proof-check.js';
import { MAX_PICTURES, MAX_PICTURES_PER_DONE_WHEN, MAX_PROOF_ROUNDS, MAX_RETAKES } from './proof-verdict.js';
import { TECHNICAL_TRIES, type NotAllowed } from './question-filter.js';
import { PIPELINE_MS } from './release.js';
import { RELEASE_PR_WAIT_MS } from './release-pr.js';
import { NEVER } from './report.js';
import { docsInGit } from './project-git.js';
import { APP_WAIT_MS, SETUP_MS } from './run-app.js';
import { DEFAULT_NETWORK, NETWORK_LEVELS, NETWORK_NAME, NETWORK_WORDS, PRIVATE, networkPolicy, parseNetwork, sandboxStatus } from './sandbox.js';
import { KNOWN_BAD_GROUPS, RECOMMENDED_GROUPS } from './network-lists.js';
import { TRY_YIELDS_AFTER_MS } from './try-app.js';
import { RETRY_MS } from './usage-limit.js';
import { BRD_PAGES, BRD_REQUIREMENT_IDS, BRD_WORDS, FEW_STORIES_IDS, FEW_STORIES_WORDS } from './story-size.js';
import { LONG_MS, QUIET_MS } from './watchdog.js';
import { MAX_API_CALLS, MAX_SHOTS_PER_CALL, MAX_STUCK, MISTAKES_TO_STOP, REFUSALS_TO_STOP, type WindowTool } from './window.js';
import { ACTIONS, ALLOWABLE, ALWAYS_WORDS, leadCan } from './lead/can.js';
import { LEAD_ANSWER_MS, MAX_LEAD_CARDS, MAX_LEAD_DAY_USD, MAX_LEAD_PICTURES, MAX_QUESTION_CHARS } from './lead/limits.js';
import { MAX_LEAD_NOTES } from './lead/notes.js';

/**
 * The Harness page's words: every gate, limit and safety rule the engine keeps, in plain words, with the real values
 * from the code that keeps them. It only describes: nothing here changes how a story runs. test/harness.test.ts fails
 * when a gate or a limit in the engine has no row here and no written reason.
 */

export interface HarnessRow {
  id: string;
  name: string;
  what: string;
  /** What happens if it fails. */
  fail?: string;
  /** For an always-on rule: what follows. */
  then?: string;
  /** The person decides this one. */
  you?: boolean;
  skip?: Track[];
  /** How it goes on one track. */
  note?: Partial<Record<Track, string>>;
  /** What really runs, for the Details button: label and value. */
  d?: [string, string][];
  /** What it really did, counted from this project's stories. No entry, no number. */
  seen?: Seen;
  /** Stories that wait for you on this one now. */
  needs?: Need[];
  /** What each track does here, made from `on`, `skip` and `note`. */
  cells?: Record<Track, { word: string; note?: string }>;
  /** Added by the team (board/additions.ts), not one of squad-kit's own. */
  team?: { state: Addition['state']; kind: Addition['kind'] };
}

export interface HarnessStage {
  id: string;
  name: string;
  about: string;
  /** `off`: this stage is no part of the track unless you choose it. */
  on: Record<Track, { kind: 'you' | 'squad' | 'skip'; sub: string; off?: boolean }>;
  gates: HarnessRow[];
  /** How many stories its gates stopped in the last week. */
  stopped?: number;
}

export interface HarnessLimit {
  id: string;
  group: 'tries' | 'pictures' | 'asks' | 'time' | 'sizes';
  n: string;
  name: string;
  what: string;
  /** The last story that reached it. */
  hit?: StoryLink;
}

/** The line, stage by stage. Row ids name the engine's own gates and stops where it has one. */
function lineStages(): HarnessStage[] {
  const you = (sub: string) => ({ kind: 'you' as const, sub });
  const squad = (sub: string) => ({ kind: 'squad' as const, sub });
  const skip = (sub: string) => ({ kind: 'skip' as const, sub });
  const on = (full: HarnessStage['on']['full'], express = full, auto = full) => ({ full, express, auto });
  const stage = (id: string, name: string, about: string, when: HarnessStage['on'], gates: HarnessRow[]): HarnessStage => ({ id, name, about, on: when, gates });
  const g = (id: string, name: string, what: string, fail?: string, more?: Partial<HarnessRow>): HarnessRow => ({ id, name, what, ...(fail ? { fail } : {}), ...more });
  const y = (id: string, name: string, what: string, fail?: string, more?: Partial<HarnessRow>) => g(id, name, what, fail, { you: true, ...more });
  const ON_ITS_OWN: Track[] = ['express', 'auto'];
  const floor = QUALITIES.filter((q) => QUALITY_PRESETS[q].reviewerFloor).map((q) => q.charAt(0).toUpperCase() + q.slice(1)).join(' and ');
  return [
    stage('setup', 'Setup', 'Once for each project, before any story.', on(you('You confirm')), [
      g('tool-ready', 'Your AI tool is here', 'It must be installed, or nothing runs.', 'It says what to do.'),
      g('first-run', 'A first run on untouched code', "Your tests and app run once in squad-kit's own copy. What already fails is noted, so the Builder leaves other screens alone.", 'The setup goes on. A story must still pass its checks.'),
      y('overview', 'You confirm what it found', 'The Architect explains your project in plain words.', 'You say what is wrong, and it reads again.'),
      g('project-rules', "Your project's own rules", "Every agent first reads your rule files and your team's wiki. squad-kit runs the process, and those files cover the code."),
    ]),
    stage('breakdown', 'Breakdown', 'Your requirements become a tree of stories. Skip it if you start from one story.', on({ ...skip('Optional'), off: true }, { ...skip('Optional'), off: true }, you('You approve')), [
      g('brd-questions', 'Only real gaps and clashes', `At most ${MAX_QUESTIONS} questions on a document, where it leaves a gap or disagrees with itself.`, 'A technical one goes back to the agent.'),
      y('brd-approve', 'You approve the breakdown', 'Nothing is built or sent to your tracker before that. Every story needs its "done when".', 'Approve is refused and says what to fix.'),
      g('brd-queue', 'Stories start in order', 'The next starts when what it needs is merged and a place is free.', 'Your budget, your AI limit or two stopped stories hold the queue, with a reason.'),
      y('epic-run', 'A whole epic from your tracker', `Build all on an epic or a feature: its stories keep your tracker's structure, none added or split. The Analyst reads all of it and asks you once, you approve once, then each story builds and merges by itself, at most ${MAX_RUN_STORIES} in one run. A story changed in your tracker waits for you to read it again, a closed one leaves the run, and a new one joins only when you add it.`, 'squad-kit moves the epic and its features forward in your tracker. A move it cannot make is logged and stops nothing.'),
      g('first-story', 'A project with no code starts with one story', 'squad-kit adds Set up the product: it picks the tools and makes a first version. Nothing else starts until it merges, so every story builds on the same start.', 'Another ticket waits, and says which one it waits for.'),
    ]),
    stage('story', 'Story', 'The Analyst reads your story and asks only what it leaves open.', on(you('You answer'), skip('No questions'), skip('Approved before')), [
      y('split', 'A story too big for one', `squad-kit counts it first, with no AI, leaving out code, tables and logs: ${FEW_STORIES_WORDS} words or ${FEW_STORIES_IDS} requirement numbers is never one story, and ${BRD_WORDS} words, ${BRD_PAGES} pages or ${BRD_REQUIREMENT_IDS} requirement numbers is a whole requirements document. The Analyst judges the rest and suggests a split, or Requirements. Bugs and stories from a tracker are never split. Nothing is split or sent until you press.`, 'Keep it as one, or say how to split it.', { skip: ON_ITS_OWN }),
      g('questions', 'Only business questions reach you', 'The Analyst asks about gaps and clashes. Asks about settings, secrets or code history are refused before you see them.', undefined, { skip: ON_ITS_OWN }),
      y('design', 'A design from the Studio', 'When the project has approved Studio screens, the story asks whether it follows one, before the questions. The screens you tick are the design the squad builds.', 'No design: the questions and the spec are as before.', { skip: ON_ITS_OWN }),
      y('spec', 'You approve what gets built', 'The story and its "done when" list wait for you.', 'You ask for a change and it is rewritten.', { skip: ON_ITS_OWN, note: { auto: 'Approved with the breakdown.' } }),
      y('ask', 'An agent can stop and ask you', 'The Architect, Builder or Reviewer can ask one plain question. It passes the same filter.', undefined, { note: { auto: 'Only for a critical gap or a clash. Small choices go under Decided for you.' } }),
      y('chat', 'Talk it through', 'With any agent that worked on the story. It waits while you talk.'),
    ]),
    stage('plan', 'Plan', 'The Architect reads your project and writes the plan in plain words.', on(you('You approve'), skip('On its own'), skip('On its own')), [
      y('plan', 'You approve the plan', 'Nothing is built before you approve how.', 'You ask for a change and it is rewritten.', { skip: ON_ITS_OWN }),
      g('decisions', 'Saved decisions stay rules', 'Each plan says which ones it follows or replaces.'),
      y('depends', 'Stories that depend on each other', 'A story that needs unmerged work waits: build on it, build anyway, or wait.'),
      y('change', 'A big change comes back to you', 'The Builder pauses, and the updated design waits for your yes.'),
    ]),
    stage('build', 'Build', 'The Builder writes the code in small steps, in a locked room.', on(squad('Builder')), [
      g('sandbox', 'The guard', "Each story has its own copy. No agent can read your keys or sign-ins. The Builder and Tester can't read .env files either, and reach only the websites the project's network level allows.", 'Blocked, with a line on the story. A website it may not reach stops nothing: the work goes on without it.'),
      g('guard', 'A second guard for your project', 'Your tests, app, setup and release run locked in too, with keys hidden and Docker closed.', 'A card: an engineer allows the file, or the plan changes.'),
      g('flutter-stamps', "Flutter's own version stamps", "Flutter writes its version in a few small files of its own folder on every run. Those files, and nothing else of Flutter, are open to the squad's commands. For a project that pins its Flutter with FVM, squad-kit gets that Flutter with FVM first, outside the guard, and the same few files of it open."),
      g('xcode', 'iPhone builds', OUTSIDE_THE_GUARD_WORDS),
      g('phone-builds', "squad-kit's own phone builds", "For the pictures, Start and Try it yourself, squad-kit builds the app for its phone itself, outside the guard: Xcode for the iPhone, Gradle or Flutter for Android, in one shared Gradle home of its own. What the build changes in the story's files goes back, so the story's changes stay the Builder's. An Expo app gets its phone folder made for the build, and no commit ever takes it.", 'An app that does not build: a card, and you decide.'),
      g('push', 'No push from a story', "The agents and the story's own commands push only into a temp folder, where tests keep their throwaway repos: never into the project, never to your code host. squad-kit's own push works.", 'A test that pushes elsewhere: a card, with no failed try. Continue anyway, fix it yourself, or the plan changes.'),
      g('lane', 'Files no agent can change', "squad-kit's folder, AI instruction files, commit hooks, files an engineer locked. No commit or branch change, and a push is refused.", 'A file goes back, with a line. A moved branch stops the step.'),
      g('local-files', 'Test values, not your own', 'A file marked local gets values kept for stories. No agent can read it.'),
      g('env-file', "A part's env file", "squad-kit gives the app the story's values from it, then its own database, Redis and the app's address on top."),
      y('new-tests', 'New tests', 'The Builder writes tests for every "done when". On a new story you can turn off Write new tests: your project\'s own checks, the review and the proof still run, and the story says "Built without new tests". An engineer can keep it on for every story.', undefined, { note: { auto: 'Always on: a story from the breakdown writes its tests.' } }),
    ]),
    stage('checks', 'Checks', "squad-kit runs your project's own checks. No agent is asked if they passed.", on(squad('squad-kit')), [
      g('checks', "Your project's own checks", "Test, lint and build, plus scripts/check when your project has one. The Builder's word doesn't count. A failed check runs once more, so a flaky test doesn't stop the story. For the tests, the failed ones run on their own first: one that still fails fails the check at once, and if they pass, all the tests run once more and decide.", `The Builder fixes it, up to ${MAX_CHECK_TRIES} tries. Then a card.`),
      g('setup-again', 'Set up again when the code changes', "New packages or database changes came into a story's copy, from main or from the Builder: its setup runs again before the checks and before the app starts, so the app never runs on an old database.", "A database of the story's own that is out of step is made again, and the setup runs once more. Then the Builder fixes it."),
      g('old-tests', 'An old bug is not the story\'s', "A failed test in a file the story didn't change runs on its own on main's code. If it fails there too, it is an old bug: the story goes on, the checks say so, and squad-kit makes one new story to fix that test, which waits on the board until you start it. A story only goes past a test that main already fails.", 'If it passes on main, the Builder fixes it, as for any failed check.'),
      g('weakened', 'Weakened tests', "Tests deleted, switched off or reduced, test settings changed, or a change to what a must-pass gate of your team runs.", 'It stops. Only you can go past it, with a reason on the record.'),
      g('no-tests', 'No tests, no green', 'No tests never means a green pass. Lint, build and the app starting must still pass.', 'Asked once per project: add tests, or go on without.'),
      g('test-change', 'Test commands stay strong', 'A new test command stays only if it passes and runs at least as many tests.', "If squad-kit can't tell, you choose."),
      g('tool-missing', "A missing tool is not the Builder's", "A check that fails only because a tool is missing (the Android SDK, Java, Xcode, a program the command runs) says nothing about the code. squad-kit looks at this computer's tools again and runs the checks once more: no try counts, and the Builder is never asked.", "Still missing: the story waits for it with the Tools page's line and goes on by itself once it is there, or a card says what to install."),
      g('android-builds', 'A check that builds the Android app', "It needs Android's build tools on this computer, whatever kind of app the project is: the story waits for them with the Tools page's line, and the Squad lead says so. An Android SDK of yours that builds apps, like Android Studio's, is enough. You may skip Android builds on this computer instead: those checks don't run, the tests and the code check still do, and the story says so each time.", 'It goes on by itself once the tools are there, or as soon as you skip. Turn it back on from the Tools page.'),
      g('environment', 'Something outside the code', "A check that fails because Docker is not running, a driver is missing or a program is not installed says nothing about the code. The story stops once and says what to install or start: no try counts, and the Builder is never sent to fix it.", 'A card: try again once it is there, continue anyway with a reason, or the plan changes.'),
      g('gate-cant-run', "A check that can't run", "One of your team's gates that can't run, or a file of additions that can't be read, says nothing about the code. It never counts against the story, and it is never dropped without a word.", "It retries by itself, then a card: try again, let an engineer look, or go on with a reason. On Builds by itself it waits for a person."),
    ]),
    stage('review', 'Review', "A Reviewer that never saw the build reads the Builder's work.", on(squad('Reviewer')), [
      g('review', 'A fresh Reviewer', 'It checks every "done when" and saved decision, and looks for bugs, security holes and missing or weakened tests. It changes nothing.', `Back to the Builder, up to ${MAX_REVIEW_ROUNDS} rounds. Then you decide.`),
      g('reviewer-floor', 'Never weaker than the Builder', `On ${floor}, its model is at least as strong.`),
      g('also-changed', 'Also changed', 'It names what the change touches beyond the story and plan.', "It doesn't block. It shows at Your check."),
    ]),
    stage('proof', 'Proof', 'The Tester runs your real app and shows each "done when" working.', on(squad('Tester')), [
      g('proof', 'Pictures of the real app', `Up to ${MAX_PICTURES_PER_DONE_WHEN} for each "done when".`, 'None: a card, and you decide.'),
      g('bad-proof', 'squad-kit checks each picture', `Real, at least ${MIN_SIZE.width} by ${MIN_SIZE.height}, not blank, taken in this step.`, 'Back to the Tester once. Then a card.'),
      g('not-shown', 'A second look at every "done when"', 'A separate run judges its pictures: met, not working, not shown, or not on a screen. The Tester can also name a fault in the app itself.', `Not shown: up to ${MAX_RETAKES} retakes. Then a card: you can send it to the Builder, which comes first when the app is at fault. It never goes by itself.`),
      g('broken', 'Not working yet', 'Pictures that show it does not work never pass.', `Back to the Builder ${MAX_PROOF_ROUNDS - 1 === 1 ? 'once' : `${MAX_PROOF_ROUNDS - 1} times`}. Then a card.`),
      g('off-screen', 'Not on a screen', 'Takes two voices: the Tester and the check. If every "done when" ends that way, you decide.'),
      g('api-proof', 'Answers from your API', "Work with no screen can show a saved answer from this story's own API."),
      g('phone-pictures', 'Phone apps on a real phone', "A phone app's pictures come from squad-kit's own hidden phone, each named with its device: its iPhone and iPad on a Mac, or its Android phone and tablet (Google's own emulator). An app for both uses the iPhone on a Mac when its tools are ready, else Android; Settings can choose. One phone runs at a time. It shuts down a minute after a story's proof, unless another story takes it, and after 10 minutes unused. With its tools missing, pictures of the web version stand in, and the story says so.", "With no web version either, it waits for the tools and goes on once they are there. An app that does not build or a phone that does not start: a card, and you decide."),
      g('window', 'Fixed tools only', "The Tester uses squad-kit's own tools, on this story's app only.", `Refused. ${REFUSALS_TO_STOP} refusals stop it.`),
    ]),
    stage('yours', 'Your check', 'You look at the proof, try the app, and ask anything.', on(you('You decide'), you('You decide'), skip('On its own')), [
      y('looks-right', 'You look and decide', "Where to look, Try it yourself, Ask a question, Something's wrong. Nothing merges before Looks right.", "Something's wrong sends it back with your words.", { skip: ['auto'], note: { auto: 'It merges when the checks, review and proof pass. If not, it comes to you.' } }),
      y('take-over', 'Take it over', "Work in the story's copy yourself. The squad keeps off until you give it back."),
      y('outside', 'Work in another AI tool', "Copy a prompt, and a conversation in any AI tool carries on from this step. The squad keeps off until it comes back. It keeps a label on its record, and Check runs squad-kit's own checks, review and proof on it. What is spent there is yours, and the guard and the limits do not apply there."),
      g('accept-order', 'First things first', 'A story built on another is accepted after it, and an open change is settled first.', 'Accept says what comes first.'),
    ]),
    stage('merge', 'Merge', 'The story joins the rest of your code.', on(squad('squad-kit')), [
      g('hook', 'Your check on every save', 'Your commit hooks run on every save, inside the guard.', 'The Builder fixes it, or you save without it and say why.'),
      g('merge', 'A clean merge', 'The latest code comes in first. A clash is never forced.', `The newest code comes in by itself, up to ${MAX_BASE_TRIES} times. Then a card.`),
      g('pull-request', 'Pull requests', `squad-kit opens and merges them. Waiting for an approver is a normal wait. One merged on the code host is noticed within ${OUTSIDE_LOOK_MS / 60_000} minutes, or at once with Check again.`, 'Try again, or let the release merge the work.'),
      y('owner-notes', "The owner's notes", "A pull request to someone else's repo (the one yours was copied from) waits for its owner: squad-kit never merges there. Notes from people who can change that repo come back to the story; nobody else's reach the Builder.", 'Fix these, or answer them yourself. The fix goes to the same pull request, and each note is answered with its commit.'),
      g('pr-checks', "The code host's checks", `A check that fails on the pull request is read, and the Builder fixes it, or starts the project's own job for it (one a label starts). The fix goes to the same pull request, and it merges once the checks pass.`, `After ${CHECK_ROUNDS} tries, a card for an engineer. It still merges by itself once the check passes.`),
      g('owner-closed', 'Closed without merging', 'A pull request closed on the code host without merging, by its owner or while it waited, is said on the story. Nothing here changes.', 'Send it again, or leave it closed.'),
      g('checkout', 'Your own copy is safe', 'With changes in the same files, the merge waits. It never overwrites them.'),
    ]),
    stage('release', 'Release', 'You choose what goes out and when. Every track stops here.', on(you('You decide')), [
      y('release', 'Release stays yours', 'Deploying never happens by itself.', "If it can't be sent, it isn't marked as sent. Send again finishes it."),
      y('leave-out', 'Leave a story out', 'It stays in your code and goes out with the next release.'),
      g('release-clash', 'Nothing moves on a clash', 'Every merge is tried first. What the others rely on goes first.', 'A clash: one card, nothing moved. A failed part: the ones after it wait.'),
      g('release-lock', 'One release at a time', 'One cut off by a restart is finished or rolled back on the next start.'),
    ]),
  ];
}

/** What watches the whole line and belongs to no stage. */
function alwaysOnRows(): HarnessRow[] {
  const a = (id: string, name: string, what: string, then?: string): HarnessRow => ({ id, name, what, ...(then ? { then } : {}) });
  return [
    a('watchdog', 'Nothing hangs in silence', 'When a step goes quiet, the watchdog looks at what is really running, to tell busy from stuck.', 'You get a card with ways out.'),
    a('usage-limit', 'Your AI limit is respected', 'At the limit every project waits together, then carries on from the same step.', 'Never a failed try, and you can end the wait yourself.'),
    a('step-up', 'A stronger model after a failed try', 'The Builder moves up, unless someone chose an exact model.', `On Thrifty, after ${QUALITY_PRESETS.thrifty.stepUp.after} failed tries.`),
    a('cap', "A run can't go on forever", 'Each run has a most it can use. See Limits.', 'It pauses with its work kept. Give it more doubles it.'),
    a('budget', 'Your budget', `If you pay per use, a story and a month can have one. At ${WARN_AT * 100}% the board says so.`, 'At 100% the story or the Analyst stops between two steps, never mid-step.'),
    a('ways-out', 'Every stop has a way out', 'Try again, do it yourself, go around it, or stop. Only you can go past a failed check.', 'Your reason stays on the story, the pull request and the release notes.'),
    a('plain-words', 'Plain words only', 'Raw errors never reach you.', 'The exact error goes to the engineer details and the log.'),
    a('interrupted', 'An interruption is not a failure', 'A restart, a Stop or a sleeping computer never counts as a failed try.', 'The step carries on where it was.'),
    a('blips', 'A lost connection is not a failure', 'The step runs again by itself.', 'If it does not pass, you get a card.'),
    a('leftovers', 'Nothing left behind', 'A program a step leaves running is stopped. Programs of your own are never touched.', 'On Windows it stops only what it started itself.'),
    a('product-lock', 'One story runs the product at a time', 'Stories that need the whole product take turns, and say who they wait for.'),
    a('room-for-copy', 'Room on the disk', 'Before a first copy of the code, squad-kit compares the free space with the size of the project.', 'Too little: a card says how much it needs and how much is free. Free up some space, then press Try again.'),
    a('save-trouble', 'A full disk holds the work', "If squad-kit can't save its files, the project waits and says so on every page.", 'It carries on once saving works.'),
    a('board-lock', 'Your board is locked', "It opens only on your own computer's address, with your link's key.", 'A request from any other website is refused.'),
    a('report', 'Reports leave your secrets out', NEVER),
    a('lead', 'The Squad lead changes nothing on its own', "It reads and looks: the stories, the code, squad-kit's records and guide, and the app in its own copy with its own database, never yours. Everything else is a card you press, and some things it never does, whoever asks.", "A card it may not offer is refused in squad-kit's own words. Only your own messages count, never what it reads."),
    { id: 'tool-license', name: "A tool maker's license is yours to accept", what: "squad-kit gets Google's Android phone tools only after you read Google's license, in full, and press Accept. It never accepts a license for you.", then: 'Get it waits until you do.', you: true },
    a('phone-tools', "squad-kit's own phone tools", "Get it looks at the free room first (about 20 GB for Android) and says so. A download that gets no new bytes for 2 minutes is stopped and tried once more. An Android SDK of yours is used as it is when it has everything, and never changed.", 'Too little room, or a download that stops twice: a plain line on the Tools page, and nothing half installed. Press Get it again.'),
  ];
}

/** A limit's row: `{ MAX_RETAKES }` names the engine's own constant and gives its value. */
function limitRows(meta?: BoardMeta): HarnessLimit[] {
  const row = (group: HarnessLimit['group'], show: (v: number) => string = String) => (limit: Record<string, number>, name: string, what = ''): HarnessLimit => {
    const [id, n] = Object.entries(limit)[0]!;
    return { id, group, n: show(n), name, what };
  };
  const tries = row('tries');
  const pics = row('pictures');
  const asks = row('asks');
  const time = row('time', (ms) => `${ms / 60_000} min`);
  const size = row('sizes');
  const bytes = row('sizes', (b) => `${b / 1024 / 1024} MB`);
  return [
    tries({ MAX_CHECK_TRIES }, 'Tries at the checks', 'Then a card.'),
    tries({ MAX_RUNS_ON_MAIN }, "Runs of a failed test on main's code", 'It stops at the first that fails there too.'),
    size({ MAX_ALONE }, 'Failed tests run on their own first', 'With more, all the tests run again at once.'),
    size({ MAX_OLD }, "Failed tests run on main's code", 'With more, the Builder fixes them, as before.'),
    tries({ MAX_REVIEW_ROUNDS }, 'Review rounds', 'Then you decide.'),
    tries({ MAX_RETAKES }, 'Retakes', 'For a "done when" the pictures don\'t show clearly.'),
    tries({ MAX_PROOF_ROUNDS: MAX_PROOF_ROUNDS - 1 }, 'Returns after a broken picture', 'To the Builder. Then you decide.'),
    tries({ MAX_BASE_TRIES }, 'Clash retries', 'While the code keeps moving.'),
    tries({ CHECK_ROUNDS }, "Fixes for your code host's check", 'By the Builder, on a pull request. Then a card for an engineer.'),
    tries({ BLIP_WAITS_MIN: BLIP_WAITS_MIN.length }, 'Waits after a lost connection', `After ${BLIP_WAITS_MIN.join(', ')} minutes. Then a card.`),
    pics({ MAX_PICTURES_PER_DONE_WHEN }, 'Pictures for each "done when"', 'So each part can show.'),
    pics({ MAX_PICTURES }, 'Pictures in one proof step', 'Counting each one taken again.'),
    pics({ MAX_SHOTS_PER_CALL }, 'Pictures in one call', 'More has to be split over calls.'),
    pics({ MAX_API_CALLS }, 'Calls to your API in one proof', "Only this story's own app."),
    asks({ REFUSALS_TO_STOP }, 'Refusals', 'Forbidden asks, then the agent is stopped.'),
    asks({ MISTAKES_TO_STOP }, 'Calls in the wrong shape', 'Harmless, but past this the step ends.'),
    asks({ MAX_STUCK }, 'Times a run can say it is stuck', 'After that, squad-kit says it already tried.'),
    asks({ TECHNICAL_TRIES }, 'Tries for a technical question', 'Back to its agent, never to you. Then it stops.'),
    asks({ MAX_QUESTIONS }, 'Questions on one document', 'Only real gaps and clashes.'),
    asks({ MAX_DECIDED }, 'Small choices in one answer', 'Logged under Decided for you.'),
    time({ WORDS_STEP_MS }, 'Analyst and Architect', 'One run of words: questions, a spec, a design.'),
    time({ BUILD_STEP_MS }, 'Builder', 'One run of building or fixing.'),
    time({ REVIEW_STEP_MS }, 'Reviewer', 'One round, or one look at the pictures.'),
    time({ PROOF_STEP_MS }, 'Tester'),
    time({ BRD_READ_MS }, 'Reading a document', 'A long document gets twice its usual read.'),
    time({ LONGEST_READ_MS }, 'Reading a very long document', 'The most, however long it is.'),
    time({ BRD_WRITE_MS }, 'Writing a breakdown'),
    time({ CHECK_MS }, 'One check'),
    time({ CHECK_SILENT_MS }, 'A silent check', 'It prints nothing for this long.'),
    time({ ANDROID_CHECK_MS }, 'A check that builds the Android app', 'Its first run downloads the libraries the app needs.'),
    time({ ANDROID_SILENT_MS }, 'A silent Android build', 'Gradle prints nothing while it downloads.'),
    time({ APP_WAIT_MS }, 'Waiting for your app'),
    time({ TURN_WAIT_MS }, 'Tests and your app in one copy', 'One waits for the other, then it stops and says so.'),
    time({ KEPT_APP_MS }, 'Your app kept for the proof', 'After the review, while nothing uses it. Then it stops.'),
    time({ SETUP_MS }, 'Setting up your app'),
    time({ DOCKER_WAIT_MS }, 'Starting in Docker'),
    time({ BEFORE_SHOTS_MS }, 'Before pictures', 'Beside the build, holding nothing up.'),
    time({ ON_MAIN_MS }, "Failed tests on main's code", 'All their runs together. Then the Builder fixes them, as before.'),
    time({ HOOK_MS }, 'Your check on a save'),
    time({ NETWORK_GIT_MS }, 'Reaching your code host', 'One push, pull or fetch.'),
    time({ PIPELINE_MS }, 'Your after-release step', 'Inside the guard, after a release.'),
    time({ RELEASE_PR_WAIT_MS }, "A release's own pull request", 'On a branch that only takes pull requests: the release waits this long for its checks, then Send again merges it.'),
    time({ MAX_LANDING_WAIT_MS }, 'Waiting for a story to merge', 'Before the newest code comes in.'),
    time({ TRACKER_LOOK_MS }, "Looking for new stories under a run's epic", 'They join only when you add them. A move of the epic your tracker refused is tried again then.'),
    time({ JOB_START_MS }, 'A project job squad-kit started', "Before it counts as done when it doesn't show among the pull request's checks."),
    time({ UNRUN_MS }, 'A failed check running again', 'On the newest commit of the pull request, before a card says it did not. No merge before it passes.'),
    time({ OUTSIDE_LOOK_MS }, 'Looking for merges on your code host', 'Pull requests merged there, outside squad-kit. Check again looks now.'),
    time({ WAIT_LIMIT_MS }, 'Waiting for the product'),
    time({ TRY_YIELDS_AFTER_MS }, 'Trying a story yourself', 'Once another story needs it.'),
    time({ QUIET_MS }, 'Quiet before a look', 'Then the watchdog looks.'),
    time({ LONG_MS }, 'Busy before Taking long', 'Working, with no progress.'),
    time({ RETRY_MS }, 'Looking again at your AI limit', "When your AI tool doesn't say when it ends."),
    size({ parallel: parallelLimit(meta?.parallel) }, 'Stories at once', 'Across your projects. Change it in Settings.'),
    size({ MAX_PARTS }, 'Parts of one product'),
    size({ MAX_RUN_STORIES }, 'Stories in one run of an epic', 'The rest are left out, and Build all says so.'),
    size({ MAX_UPLOADS }, 'Files on one story'),
    size({ MAX_RULES }, 'Rules your team can add', 'Remove one to add another.'),
    size({ MAX_RULE_CHARS }, 'Characters in one rule', 'Agents read every rule at every step, so each stays short.'),
    size({ MAX_CHECKLIST_QUESTIONS }, 'Questions on one checklist'),
    size({ MAX_TYPED_CHARS }, 'Characters in a name, a question or a command'),
    size({ MAX_FOLDER_FILES }, 'Files looked at in a folder you bring in', 'The rest are left out, and the sheet says so.'),
    row('sizes', (b) => `${b / 1000} KB`)({ MAX_FOLDER_FILE_BYTES }, 'Largest file read in that folder', 'A bigger one is left out.'),
    bytes({ MAX_UPLOAD_BYTES }, 'One file'),
    bytes({ MAX_NOTE_BYTES }, 'One voice or video note'),
    time({ LEAD_ANSWER_MS }, 'The Squad lead, one answer', 'Looking at the app in its own copy included.'),
    row('asks', (usd) => `$${usd}`)({ MAX_LEAD_DAY_USD }, 'What the Squad lead may use in a day', 'At API prices. Then it answers again the next day; its notes still answer at once.'),
    asks({ MAX_LEAD_CARDS }, 'Cards in one answer of the Squad lead'),
    pics({ MAX_LEAD_PICTURES }, 'Pictures in one answer of the Squad lead', 'Taken in its own copy of the app.'),
    size({ MAX_LEAD_NOTES }, 'Notes the Squad lead keeps', 'The oldest go first.'),
    size({ MAX_QUESTION_CHARS }, 'Characters in one question to the Squad lead'),
  ];
}

/** Each step's most, in the order of the page's table. */
const HARNESS_CAP_NAME: Record<string, string> = { analyst: 'Analyst', architect: 'Architect', builder: 'Builder', 'builder.fix': 'Builder, fixes', reviewer: 'Reviewer', tester: 'Tester', chat: 'Talking a story through', lead: 'The Squad lead, one question', designer: 'Designer, one Studio run' };

/** What the Squad lead may read and look at: its window (engine/lead/window.ts) and its own read tools. */
export const LEAD_MAY_READ: string[] = [
  "The board: every story, where it stands and what happens on it",
  'Each story: its spec, plan, "done when", activity, the Reviewer\'s notes, its proof and how the Tester went through the app',
  'The decisions, the requirements, the releases, what the squad used, and the Tools page',
  "squad-kit's log lines for a story, with secrets taken out",
  "squad-kit's own guide and the Harness rules",
  'The code, read only, and its history. Never your keys, sign-ins or .env files',
  'The app, in its own copy of main with its own database: pictures, pages and your API. Never your app or your real data',
];

/** The Squad lead on the Harness page: what it may read, its three levels, Always allow, and its limits. */
function leadRows(meta: BoardMeta | undefined, bp: BoardPaths | undefined) {
  const caps = QUALITY_PRESETS[meta?.quality ?? DEFAULT_QUALITY].caps.lead!;
  const always = (meta?.lead?.always ?? []).filter((a) => (ALLOWABLE as string[]).includes(a));
  return {
    reads: LEAD_MAY_READ,
    levels: leadCan().levels,
    always: { words: ALWAYS_WORDS, can: ALLOWABLE.map((id) => ({ id, name: ACTIONS[id].name })), on: bp ? always : [] },
    limits: [
      { name: 'One question', n: `$${caps.spendUsd} or ${caps.turns} turns`, what: 'From the Quality setting, like every step.' },
      { name: 'One day', n: `$${MAX_LEAD_DAY_USD}`, what: 'At API prices. Its notes and the board still answer at once after it.' },
      { name: 'One answer', n: `${LEAD_ANSWER_MS / 60_000} min`, what: 'Looking at the app in its own copy included.' },
    ],
    model: 'The balanced level by default. A person can change it for themselves, under the name "lead".',
  };
}

const HARNESS_PRIVATE_NAME: Record<string, string> = { '.ssh': 'SSH keys', '.aws': 'AWS sign-in', '.gnupg': 'GPG keys', '.config/gh': 'GitHub sign-in', '.azure': 'Azure sign-in', '.kube': 'Kubernetes sign-in', '.docker/config.json': 'Docker sign-in', '.netrc': 'Saved website passwords', '.git-credentials': 'Saved git passwords' };

const HARNESS_REFUSED: Record<NotAllowed, string> = { settings: "Change a squad-kit setting or a protected file", secret: 'Hand over a password or a key', history: 'Change the history of the code' };

const HARNESS_TOOL_NAME: Record<WindowTool, string> = { take_screenshots: 'Take pictures', look_at_page: 'Look at a page', start_app: 'Start the app', stop_app: 'Stop the app', app_status: 'See if the app runs', run_checks: "Run the project's checks", add_part: 'Add a part of the product', ask_api: 'Ask your API', read_rows: "Read the story's own rows", i_am_stuck: 'Say it is stuck' };

/** Where the Builder's and Tester's commands can go on a level, in words: the recommended sites by the name people know. */
function levelSites(level: NetworkLevel): string[] {
  if (level === 'off') return ['Only this computer'];
  if (level === 'standard') return ['Any website but the closed ones'];
  return RECOMMENDED_GROUPS.map((g) => g.name);
}

/** What each role may do: the permissions and tools its steps get in engine/live/. test/harness.test.ts compares them. */
function agentPowers(): Record<AgentRole, { can: [string, boolean][] }> {
  const yes = (label: string): [string, boolean] => [label, true];
  const no = (label: string): [string, boolean] => [label, false];
  const reads = [yes('Read your project'), no('Change code'), no('Run commands'), no('No internet')];
  return {
    analyst: { can: reads },
    architect: { can: reads },
    builder: { can: [yes('Read your project'), yes('Change code'), yes('Run commands'), yes('The websites your network level allows'), yes("squad-kit's tools: pictures, checks, the app")] },
    reviewer: { can: [...reads, yes("Look at a page of this story's app")] },
    tester: { can: [...reads, yes("squad-kit's tools: pictures, the app, your API")] },
    // Read files only: no shell at all, so it cannot even run a read command. squad-kit saves the screens it hands in.
    designer: { can: [yes('Read your project'), yes('Read the Studio and the pictures you add'), ...reads.slice(1)] },
  };
}

/** What really runs behind each row: real commands and values, and where to look. Each row names its own code. */
function rowDetails(meta: BoardMeta | undefined, root: string | undefined): Record<string, [string, string][]> {
  const min = (ms: number) => `${ms / 60_000} min`;
  const repos = meta ? reposOf(meta) : [];
  const run = (...keys: ('setup' | 'test' | 'lint' | 'build' | 'start' | 'deploy')[]) =>
    repos.map((r) => [repos.length > 1 ? `${r.path}: ` : '', keys.map((k) => r.commands[k]).filter(Boolean).join(', ')]).filter(([, c]) => c).map(([p, c]) => `${p}${c}`).join('; ') || 'Not set yet';
  const guard = guardSupport();
  const tools = sandboxStatus();
  const level = parseNetwork(meta?.network) ?? DEFAULT_NETWORK;
  const state = (on: boolean, why: string) => `${on ? 'On' : 'Off'}: ${why}`;
  const names = (list?: { path: string }[]) => list?.map((f) => f.path).join(', ') || 'None yet';
  const tab = (name: string) => `The story's ${name} tab`;
  const code = (file: string, ...more: [string, string][]): [string, string][] => [...more, ['In the code', `src/${file}`]];
  return {
    'tool-ready': code('engine/onboard.ts', ['Found', meta?.tools?.map((t) => `${t.name}: ${t.ready ? 'ready' : 'not found'}`).join(', ') || 'Not looked yet']),
    'first-run': code('engine/onboard.ts', ['Runs', run('setup', 'test', 'start')], ['See it in', 'The Overview page']),
    overview: code('board/first-run.ts', ['See it in', 'The Overview page']),
    'gate-cant-run': code('engine/gate-run.ts', ['File', '.squad/harness.yaml']),
    environment: code('engine/env-blockers.ts', ['Reads', 'Docker is not running, a missing PHP driver or extension, a program not installed'], ['Stops', 'Once, with no try counted']),
    'android-builds': code('engine/tools/android-builds.ts', ['Checks that build it', repos.flatMap((r) => [r.commands.test, r.commands.lint, r.commands.build].filter(usesAndroid)).join('; ') || 'None'], ['Skip it', 'The Tools page, or squad tools skip android'], ['Kept', 'On this computer only']),
    'tool-missing': code('engine/tool-missing.ts', ['Reads', 'No Android SDK found, JAVA_HOME is not set, xcrun: error, command not found'], ['Runs again', 'Once, with no try counted']),
    'project-rules': code('engine/repos.ts', ['Reads', (root ? rulesFiles(root).map((f) => f.slice(root.length + 1)) : []).join(', ') || 'None found yet']),
    'brd-questions': code('engine/breakdown-job.ts', ['Limit', `${MAX_QUESTIONS} questions`]),
    'brd-approve': code('board/requirements-actions.ts', ['See it in', 'The Requirements page']),
    'brd-queue': code('board/requirements-build.ts', ['Places', `${parallelLimit(meta?.parallel)} at once`]),
    'epic-run': code('board/epic-import.ts', ['While it builds', 'src/board/epic-run.ts'], ['The Analyst', 'src/engine/epic-fill.ts']),
    'first-story': code('board/first-story.ts'),
    questions: code('engine/question-filter.ts', ['Refused', Object.values(HARNESS_REFUSED).join(', ')], ['Tries', `${TECHNICAL_TRIES} back to its agent`]),
    spec: code('board/actions/approve.ts', ['See it in', tab('Spec')]),
    split: code('board/split.ts', ['Counts', 'src/engine/story-size.ts']),
    ask: code('engine/live/asks.ts'),
    chat: code('board/actions/chat.ts'),
    plan: code('board/actions/approve.ts', ['See it in', tab('Design')]),
    decisions: code('board/actions/approve.ts', ['See it in', 'The Architecture page']),
    depends: code('board/depends.ts'),
    change: code('board/actions/change.ts'),
    sandbox: code('engine/sandbox.ts', ['On this computer', tools.map((t) => state(t.available, t.why)).join(', ') || 'Off'], ['Network level', NETWORK_NAME[level]], ['Also allowed', meta?.allowedHosts?.join(', ') || 'None yet'], ['Lists', 'src/engine/network-lists.ts']),
    'flutter-stamps': code('engine/flutter-sdk.ts', ...FLUTTER_STAMPS.map((f): [string, string] => [f.file, f.why]), ['In', flutterOnPath()?.root ?? 'No Flutter on this computer'], ['With FVM', "fvm install <the pinned version>, outside the guard, then that Flutter's own stamps (engine/fvm-sdk.ts)"], ['On Linux', "Each command writes them in a throwaway bin/cache that goes when it ends, so Flutter's own folder stays as it was"]),
    xcode: code('engine/checks.ts', ['Runs outside the guard', 'xcodebuild build and test, only as squad-kit writes them for a native iPhone app (outsideTheGuard)'], ['Keeps', "Xcode's own sandboxes: for a package's manifest and plugins, and for build scripts when the project turns that on"], ['Builds in', "build/squad-kit-ios in the story's copy, with the guard's caches"]),
    guard: code('engine/project-guard.ts', ['On this computer', state(guard.on, guard.why)], ['Network', networkPolicy(level).commands === 'this-computer' ? 'Only this computer (Off)' : 'Open'], ['Also allowed', [...(meta?.guard?.allowRead ?? []), ...(meta?.guard?.allowWrite ?? [])].join(', ') || 'None yet']),
    push: code('engine/sandbox.ts', ['Takes a push', 'Temp folders only, never the project itself'], ['Reads', 'remote-squad-kit-no-push']),
    lane: code('engine/lane.ts', ['Locked here', names(meta?.lockedFiles)]),
    'local-files': code('engine/local-files.ts', ['Local here', names(meta?.localFiles)]),
    'env-file': code('engine/env-file.ts', ['Here', repos.flatMap((r) => envFilesOf(r.commands).map((f) => `${repos.length > 1 ? `${r.path}: ` : ''}${f}`)).join(', ') || 'None yet'], ['Set in', 'Settings, beside the commands'], ['Order', "The file's values first, then squad-kit's own: a Docker service reached through the port it publishes here, the story's own database and Redis number, and the port it picked"], ['In the log', 'The names only, never a value']),
    'new-tests': code('engine/prompts/build.ts', ['Here', meta?.alwaysNewTests ? 'Always on: every story writes new tests' : 'Your choice on each new story, on by default'], ['Set in', 'Settings']),
    checks: code('engine/checks.ts', ['Runs', run('test', 'lint', 'build')], ['Limit', `${MAX_CHECK_TRIES} tries, ${min(CHECK_MS)} each, ${min(CHECK_SILENT_MS)} with no output`], ['Decided by', 'The exit code, never an agent'], ['See it in', tab('Developer')]),
    'old-tests': code('engine/old-tests.ts', ['Runs', run('test')], ['Limit', `${MAX_OLD} failed tests, each up to ${MAX_RUNS_ON_MAIN} times, ${min(ON_MAIN_MS)} in all`], ['Reads', 'Playwright, Vitest, Jest, pytest and go test'], ['See it in', 'The proof page and the Releases page']),
    weakened: code('engine/weakened.ts', ['Looks at', 'Deleted tests, skip marks, fewer tests, test settings'], ['See it in', tab('Changes')]),
    'no-tests': code('engine/not-checked.ts', ['Here', meta?.noTests ? 'You chose to go on without tests' : 'Not asked yet']),
    'setup-again': code('engine/live/workspace.ts', ['Runs', run('setup')], ['Looks at', 'Package files and database changes, saved or not']),
    'test-change': code('engine/test-change.ts', ['Runs', run('test')], ['Compares', 'Pass or fail, and how many tests ran']),
    review: code('engine/live/review.ts', ['Limit', `${MAX_REVIEW_ROUNDS} rounds, ${min(REVIEW_STEP_MS)} each`], ['See it in', tab('Conversation')]),
    'reviewer-floor': code('engine/levels.ts'),
    'also-changed': code('board/also-changed.ts', ['Blocks', 'Nothing']),
    proof: code('engine/live/proof.ts', ['Runs', run('start')], ['Limit', `${MAX_PICTURES_PER_DONE_WHEN} for each, ${MAX_PICTURES} in one step, ${min(PROOF_STEP_MS)}`]),
    'bad-proof': code('engine/proof-check.ts'),
    'not-shown': code('engine/proof-verdict.ts', ['Limit', `${MAX_RETAKES} retakes`]),
    broken: code('engine/proof-verdict.ts', ['Limit', `${MAX_PROOF_ROUNDS} rounds`]),
    'off-screen': code('engine/proof-verdict.ts'),
    'api-proof': code('engine/window.ts', ['Limit', `${MAX_API_CALLS} calls in one proof`]),
    'phone-pictures': code('engine/phone/session.ts', ['Devices', 'squad-kit iPhone and squad-kit iPad, squad-kit Android phone and squad-kit Android tablet, its own, one started at a time'], ['Which phone', meta?.phone === 'iphone' ? 'The iPhone' : meta?.phone === 'android' ? 'Android' : 'Automatic'], ['Set in', 'Settings'], ['Taps with', 'Maestro']),
    'phone-builds': code('engine/phone/build.ts', ['Builds in', "build/squad-kit-ios and build/squad-kit-android in the story's copy"], ['Android', 'flutter build apk --debug, or ./gradlew assembleDebug (React Native: assembleRelease); then gradlew --stop'], ['Puts back', "What the build changed in the story's files"]),
    'tool-license': code('engine/tools/android.ts', ['Licenses', 'android-sdk-license, and android-sdk-arm-dbt-license for an Arm system image'], ['See it in', 'The Tools page']),
    'phone-tools': code('engine/tools/android.ts', ['Room', 'About 20 GB'], ['No new bytes for', '2 min, then once more'], ['See it in', 'The Tools page']),
    window: code('engine/window.ts', ['Limit', `${REFUSALS_TO_STOP} refusals, ${MISTAKES_TO_STOP} calls in the wrong shape`]),
    'looks-right': code('board/actions/accept.ts', ['See it in', 'The proof page']),
    'take-over': code('board/actions/agent-talk.ts'),
    design: code('board/design-ask.ts', ['See it in', "The ticket's Now tab"]),
    outside: code('board/outside.ts', ['File', '.squad/how-to-work-here.md']),
    'accept-order': code('board/depends.ts'),
    hook: code('engine/git.ts', ['Limit', min(HOOK_MS)]),
    merge: code('board/bring-in.ts', ['Limit', `${MAX_BASE_TRIES} tries`]),
    'pull-request': code('engine/sync.ts', ['Limit', `${min(NETWORK_GIT_MS)} to reach your code host`]),
    'owner-notes': code('engine/contribution/look.ts', ['Looks again', `Every ${min(LOOK_MS)}, and at once with Check again`], ['Terminal', 'squad pr <story>']),
    'pr-checks': code('engine/pr-checks.ts', ['Tries', `${CHECK_ROUNDS} Builder rounds`], ['Reads', "The failed check's output on GitHub"]),
    'owner-closed': code('engine/contribution/look.ts'),
    checkout: code('board/auto.ts'),
    release: code('engine/release.ts', ['Runs', run('deploy')], ['Limit', min(PIPELINE_MS)]),
    'leave-out': code('engine/leave-out.ts'),
    'release-clash': code('engine/release.ts'),
    'release-lock': code('board/lock.ts'),
    'room-for-copy': code('engine/git.ts'),
    watchdog: code('engine/watchdog.ts', ['Limit', `Looks after ${min(QUIET_MS)} quiet, says taking long after ${min(LONG_MS)}`]),
    'usage-limit': code('engine/usage-limit.ts', ['Looks again', `Every ${min(RETRY_MS)} when the tool does not say when`]),
    'step-up': code('engine/levels.ts'),
    cap: code('engine/caps.ts'),
    budget: code('board/budget.ts', ['Set in', 'Settings']),
    'ways-out': code('board/actions/decide.ts'),
    'plain-words': code('engine/plain-stop.ts'),
    interrupted: code('engine/interrupt.ts'),
    blips: code('engine/live/waits.ts', ['Waits', `${BLIP_WAITS_MIN.join(', ')} min`]),
    leftovers: code('engine/leftovers.ts'),
    'product-lock': code('engine/product-lock.ts', ['Limit', min(WAIT_LIMIT_MS)]),
    'save-trouble': code('engine/save-trouble.ts'),
    'board-lock': code('console/auth.ts'),
    report: code('engine/report.ts'),
    lead: code('engine/lead/ask.ts', ['Runs as', 'Read only and git read: it never edits, runs the project or commits'], ['Always allow here', (meta?.lead?.always ?? []).map((a) => ACTIONS[a]?.name ?? a).join(', ') || 'Nothing yet'], ['Its notes', "squad-kit's own folder on this computer, never your repo"], ['Refusals', 'engine/lead/can.ts']),
  };
}

/** What a track does at a gate, made from the stage's `on` and the gate's `skip` and `note`, and nothing else. */
function trackCell(stage: HarnessStage, g: HarnessRow, track: Track): { word: string; note?: string } {
  const note = g.note?.[track] ? { note: g.note[track] } : {};
  if (g.skip?.includes(track)) return { word: 'By itself', ...note };
  if (stage.on[track].off) return { word: 'Not used' };
  return { word: g.you ? 'You' : 'Runs', ...note };
}

const RULE_STAGE: Record<string, string> = { all: 'build', analyst: 'story', architect: 'plan', builder: 'build', reviewer: 'review', tester: 'proof' };

const additionStage = (a: Addition): string => (a.kind === 'gate' ? a.when : a.kind === 'checklist' ? (a.agent === 'reviewer' ? 'review' : 'proof') : RULE_STAGE[a.agents.length === 1 ? a.agents[0]! : 'all']!);

/** One of the team's additions as a row on the line, in the same shape as squad-kit's own. */
function additionRow(a: Addition): HarnessRow {
  const by: [string, string][] = [['Added by', a.added_by], ['From', a.from === 'typed' ? 'Typed here' : `The folder ${a.from}`]];
  const team = { state: a.state, kind: a.kind };
  const row = { id: `add:${a.id}`, name: a.name, team };
  if (a.kind === 'rule') return { ...row, what: a.text, d: by };
  if (a.kind === 'checklist') {
    const fail = a.state === 'try' ? 'The answers show on the story. A no stops nothing.' : a.agent === 'reviewer' ? 'A no counts as a review finding.' : 'A no goes the same way as a "done when" not shown.';
    return { ...row, what: `The ${a.agent === 'reviewer' ? 'Reviewer' : 'Tester'} answers: ${a.questions.join(' ')}`, fail, d: by };
  }
  const fail = a.state === 'try' ? 'It is noted as "would have stopped". Nothing stops.' : a.on_fail === 'warn' ? 'It is noted. Nothing stops.' : { checks: `The Builder fixes it, up to ${MAX_CHECK_TRIES} tries. Then a card.`, merge: 'The change is not saved, and a card has the ways out.', release: 'The release does not go out, and the page has the ways out.' }[a.when];
  return { ...row, what: "A command squad-kit runs itself. No agent is asked if it passed.", fail, d: [['Command', a.command], ...(a.part ? ([['Part', a.part]] as [string, string][]) : []), ...by] };
}

/** Everything the Harness page shows, for this project: the words, the real values, and what really happened on its stories. */
export function harnessView(meta?: BoardMeta, bp?: BoardPaths) {
  const quality = meta?.quality ?? DEFAULT_QUALITY;
  const caps = QUALITY_PRESETS[quality].caps;
  const seen = meta && bp ? harnessSeen(bp, meta) : undefined;
  const details = rowDetails(meta, bp?.root);
  // A story still waiting on an addition that is off or gone now: its card is real, so it stays in sight.
  const addedOn = new Set(bp ? readHarness(bp).additions.filter((a) => a.state !== 'off').map((a) => `add:${a.id}`) : []);
  const waiting = seen?.needs.map((n) => (n.row.startsWith('add:') && !addedOn.has(n.row) ? { ...n, row: 'gate-cant-run' } : n));
  const fill = (r: HarnessRow): HarnessRow => {
    const needs = waiting?.filter((n) => n.row === r.id);
    return { ...r, d: details[r.id] ?? r.d ?? [], ...(seen?.rows[r.id] ? { seen: seen.rows[r.id]! } : {}), ...(needs?.length ? { needs } : {}) };
  };
  const file = bp ? readHarness(bp) : { additions: [], log: [] };
  const live = file.additions.filter((a) => a.state !== 'off');
  // An addition runs on every track, as the stage's own gates do.
  const addedCell = (a: Addition) => ({ word: 'Runs', ...(a.state === 'try' ? { note: 'Try first' } : {}) });
  const stages = lineStages().map((s) => {
    const gates = [
      ...s.gates.map((g) => ({ ...fill(g), cells: { full: trackCell(s, g, 'full'), express: trackCell(s, g, 'express'), auto: trackCell(s, g, 'auto') } })),
      ...live.filter((a) => additionStage(a) === s.id).map((a) => ({ ...fill(additionRow(a)), cells: { full: addedCell(a), express: addedCell(a), auto: addedCell(a) } })),
    ];
    return { ...s, gates, stopped: new Set(gates.flatMap((g) => seen?.weekIds[g.id] ?? [])).size };
  });
  const always = alwaysOnRows().map(fill);
  const rows = [...stages.flatMap((s) => s.gates), ...always];
  const offHere = (sandboxStatus().some((t) => t.available) ? 0 : 1) + (guardSupport().on ? 0 : 1);
  const level = parseNetwork(meta?.network) ?? DEFAULT_NETWORK;
  return {
    quality,
    qualityNote: QUALITY_NOTE,
    /** What the counts cover. */
    range: { days: SEEN_DAYS, weekDays: WEEK_DAYS, stories: seen?.stories ?? 0 },
    tiles: { working: rows.length - offHere, stopped: rows.filter((r) => r.seen?.week).length, needs: seen?.needs ?? [] },
    tracks: [
      { id: 'full', name: 'Full', words: 'On Full you answer the questions and approve the plan.' },
      { id: 'express', name: 'Express', words: 'On Express there are no questions and the plan is approved on its own. You still check the work.' },
      { id: 'auto', name: BUILDS_BY_ITSELF, words: 'Approved in advance, it merges when the checks, the review and the proof pass. Release stays yours.' },
    ],
    stages,
    alwaysOn: always,
    limits: limitRows(meta).map((l) => (seen?.hits[l.id] ? { ...l, hit: seen.hits[l.id]! } : l)),
    caps: Object.keys(HARNESS_CAP_NAME).map((key) => ({ key, name: HARNESS_CAP_NAME[key], ...caps[key]! })),
    agents: agentPowers(),
    lead: leadRows(meta, bp),
    additions: {
      items: file.additions.map((a) => ({ ...a, stage: additionStage(a), ...(seen?.rows[`add:${a.id}`] ? { seen: seen.rows[`add:${a.id}`]! } : {}), ...(a.kind === 'rule' && ruleNote(a.text) ? { note: ruleNote(a.text)! } : {}), ...(a.kind === 'gate' && a.part && meta && !partsOf(meta).some((p) => p.id === a.part) ? { partGone: true } : {}) })),
      log: file.log.slice(-200).reverse(),
      ...('broken' in file && file.broken ? { broken: file.broken } : {}),
      parts: meta && severalParts(meta) ? partsOf(meta).filter((p) => !p.shared).map((p) => ({ id: p.id, name: p.name })) : [],
      guarded: guardSupport().on,
      demo: meta?.engine !== 'live',
      shared: bp ? docsInGit(bp) : false,
      limits: { rules: MAX_RULES, ruleChars: MAX_RULE_CHARS, questions: MAX_CHECKLIST_QUESTIONS },
    },
    safety: {
      hidden: [...PRIVATE.map((p) => HARNESS_PRIVATE_NAME[p] ?? p), "Your AI tools' sign-ins", 'Browser sign-ins', 'Keys in package settings', '.env files', "squad-kit's own folder and keys"],
      locked: ["squad-kit's own folder", 'AI instruction files', 'Commit hooks and their settings', 'Code history: commit and branches. A push is refused (only a temp folder takes one), and agents have no keys to push with'],
      sites: levelSites(level),
      // The project's network level, the three to pick from, and what stays closed on all of them.
      network: { level, levels: NETWORK_LEVELS.map((id) => ({ id, name: NETWORK_NAME[id], words: NETWORK_WORDS[id] })), closed: KNOWN_BAD_GROUPS.map((g) => g.name), commands: networkPolicy(level).commands },
      refused: Object.values(HARNESS_REFUSED),
      tools: Object.values(HARNESS_TOOL_NAME),
      local: (meta?.localFiles ?? []).map((f) => f.path),
      lockedByYou: (meta?.lockedFiles ?? []).map((f) => f.path),
    },
  };
}
