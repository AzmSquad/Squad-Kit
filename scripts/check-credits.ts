/**
 * Keeps credit lines for coding assistants out of the project's git history and pull requests (see AGENTS.md,
 * "Working rules"). Every commit is authored by the person who made it, so a commit, a pull request and a branch name
 * carry no assistant co-author, no assistant author or committer, and no "Generated with …" footer.
 *
 * It checks: each commit's author and committer name and email, each commit message, the pull request's title and
 * description, and its branch name. Saying "Claude Code" in plain words is fine (squad-kit supports it): only credit
 * lines, assistant identities and the footers those tools add are refused.
 *
 * CI runs it with plain Node, no install: `node scripts/check-credits.ts`, with RANGE (base..head), and for a pull request
 * PR_TITLE, PR_BODY and PR_BRANCH in the environment. It prints each problem and exits 1 when there is one.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export interface CommitInfo {
  sha: string;
  authorName: string;
  authorEmail: string;
  committerName: string;
  committerEmail: string;
  message: string;
}

export interface CreditInput {
  commits: CommitInfo[];
  title?: string;
  body?: string;
  branch?: string;
}

/** An assistant's name as a git author ("Claude", "Claude Opus 5.5", "Copilot", "codex[bot]"); a person called Claude passes. */
const ASSISTANT_NAME = /^(?:(?:claude|copilot|codex|devin|cursor ?agent)(?:\[bot\])?|claude (?:opus|sonnet|haiku|fable|code)\b.*)$/i;
/** An assistant's email: its company's domain, or a bot address named after it. */
const ASSISTANT_EMAIL = /@anthropic\.com$|^(?:\d+\+)?(?:claude|copilot|codex|devin)(?:\[bot\])?@/i;

function assistantIdentity(name: string, email: string): boolean {
  return ASSISTANT_NAME.test(name.trim()) || ASSISTANT_EMAIL.test(email.trim());
}

/** A co-author line that names an assistant, anywhere in the text (some tools write it mid-line). */
const ASSISTANT_COAUTHOR = /co-authored-by:[^\n]*(?:claude|anthropic|copilot|codex|cursor|devin)/i;

/** The footers assistants add: "Generated with Claude Code", "🤖 Generated …", their links. */
const ASSISTANT_FOOTER = [
  /generated\s+(?:with|by)\s+\[?(?:claude|copilot|codex|cursor|devin)/i,
  /🤖\s*generated/iu,
  /claude\.ai\/code|claude\.com\/claude-code/i,
];

/** A branch an assistant named after itself: claude/…, copilot/…, codex/…. */
const ASSISTANT_BRANCH = /^(?:claude|copilot|codex|cursor|devin)[/-]/i;

function textProblems(text: string, where: string): string[] {
  const out: string[] = [];
  if (ASSISTANT_COAUTHOR.test(text)) out.push(`${where} has an assistant co-author line.`);
  if (ASSISTANT_FOOTER.some((p) => p.test(text))) out.push(`${where} has a "Generated with …" footer or an assistant's link.`);
  return out;
}

/** Every problem found, in plain words; empty when all is clean. */
export function creditProblems(input: CreditInput): string[] {
  const out: string[] = [];
  for (const c of input.commits) {
    const short = c.sha.slice(0, 7);
    if (assistantIdentity(c.authorName, c.authorEmail)) out.push(`Commit ${short} is authored by ${c.authorName} <${c.authorEmail}>. Commit as yourself.`);
    if (assistantIdentity(c.committerName, c.committerEmail)) out.push(`Commit ${short} is committed by ${c.committerName} <${c.committerEmail}>. Commit as yourself.`);
    out.push(...textProblems(c.message, `Commit ${short}'s message`));
  }
  if (input.title) out.push(...textProblems(input.title, 'The pull request title'));
  if (input.body) out.push(...textProblems(input.body, 'The pull request description'));
  if (input.branch && ASSISTANT_BRANCH.test(input.branch)) out.push(`The branch "${input.branch}" is named after an assistant. Use a plain name.`);
  return out;
}

const FIELD = '\x1f';
const RECORD = '\x1e';

/** The commits in a range, read with git. A range of one commit (no "..") reads that commit alone. */
export function commitsIn(range: string, cwd = process.cwd()): CommitInfo[] {
  const args = ['log', `--format=%H${FIELD}%an${FIELD}%ae${FIELD}%cn${FIELD}%ce${FIELD}%B${RECORD}`];
  if (range.includes('..')) args.push(range);
  else args.push('-1', range);
  const raw = execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return raw
    .split(RECORD)
    .map((r) => r.replace(/^\n/, ''))
    .filter((r) => r.trim())
    .map((r) => {
      const [sha = '', authorName = '', authorEmail = '', committerName = '', committerEmail = '', message = ''] = r.split(FIELD);
      return { sha, authorName, authorEmail, committerName, committerEmail, message };
    });
}

function main(): void {
  const env = process.env;
  const range = env.RANGE?.trim();
  if (!range) {
    console.error('check-credits: set RANGE to base..head (or one commit).');
    process.exit(2);
  }
  const problems = creditProblems({
    commits: commitsIn(range),
    ...(env.PR_TITLE ? { title: env.PR_TITLE } : {}),
    ...(env.PR_BODY ? { body: env.PR_BODY } : {}),
    ...(env.PR_BRANCH ? { branch: env.PR_BRANCH } : {}),
  });
  if (!problems.length) {
    console.log('check-credits: OK, no assistant credit lines.');
    return;
  }
  for (const p of problems) console.error(`::error::${p}`);
  console.error('\nThis project keeps assistant credits out of git and pull requests (AGENTS.md, Working rules).');
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
