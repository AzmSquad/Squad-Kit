# squad-kit

Guidance for coding agents working on this repo. Read `CONTRIBUTING.md` too: its rules for squad-kit's own code are
checked by tests.

## What it is

squad-kit is a spec-driven development CLI (`squad`, published to npm as `squad-kit`). It runs an AI engineering squad
(Analyst, Architect, Builder, Reviewer, Tester) on a project's stories, with a local web board to drive the work.

## Stack

- TypeScript (strict, ESM), Node 22 or newer, pnpm 9 (pinned in `packageManager`; use `corepack enable`).
- CLI bundled with tsup to `dist/cli.js`. Local server on Hono. Tests with Vitest.
- Board UI in `console-ui/`: Vite, React, TanStack Router and Query. It builds into `dist/console-ui`.
- Website in `site/` (Astro, deployed from `main`). `site-v1/` is the old site; don't copy its logo or slogan. The
  current logo is `site/public/logo.svg`.

## Layout

- `src/cli.ts`: the `squad` commands. `src/commands/`: one file per command.
- `src/engine/`: the engine (agents, checks, git, guard, stops, live runs). It never imports the board, the terminal
  commands or the server.
- `src/board/`: board state and actions shared by the REST API and the CLI. State lives in the project's
  `.squad/board/` as YAML, written atomically.
- `src/console/`: the local server and its REST API (`/api/v1`). `src/console/auth.ts` is the board's own local
  access token, not an AI provider login.
- `src/modules/`: every outside tool (trackers, code hosts, AI tools, phone and browser drivers) behind one interface
  each. Nothing outside a module names a product.
- `console-ui/src/`: the board. It imports nothing outside its folder and talks to the engine over REST only.
- `templates/`: agent prompts and files `init` ships. `docs/`: user docs (`docs/console.md` is the board guide).
- `test/`: Vitest tests. `test/architecture/` enforces the code rules. `test/support/` has fakes and env isolation.

## Design rules

- The engine is in charge; agents are replaceable; the board and the CLI are equal interfaces; files are the truth.
- Every board button has a matching `squad` command doing the same REST call (`test/architecture/rest-commands.json`).
- The user is never stuck: only the user can skip a failed check, and they must give a reason.
- People can ask freely, but real changes go through engine actions and approvals. Limits are enforced with tools and
  permissions, not prompts alone.
- Released work never changes. A fix is a new linked story or bug.
- Docs and UI copy stay tool-neutral: say "tracker", "code host", "AI tool", not product names. squad-kit must not
  depend on one AI vendor.
- Copy is plain English for non-technical readers. The product name is lowercase "squad-kit".

## Code rules (tested)

- A source file stays under 600 lines. Older files above that are in `test/architecture/file-size-caps.json`, and
  their numbers may only go down.
- The npm package stays under the size cap checked by `pnpm size:guard`. Ask before adding a big dependency; prefer
  small libraries.
- No `any`. Comments say why, not what.
- New commands follow "Command authoring guidelines" in `CONTRIBUTING.md` (`--yes`, TTY detection, `@inquirer/prompts`).
- Prompt texts are snapshot-tested (`test/prompt-texts.test.ts`). Update the snapshot on purpose, never blindly.

## Commands

```bash
pnpm install
pnpm lint                 # tsc --noEmit
pnpm test                 # vitest run (engine tests only)
pnpm -C console-ui lint   # board type check (tsc -b)
pnpm -C console-ui test   # board tests; the root pnpm test does not run these
pnpm build                # board + CLI + console build check
pnpm size:guard           # npm package size cap
pnpm -C site build        # website
```

- Run the board headless: `node dist/cli.js console --no-open` (default port 4571, falls back to the next free port).
- Demo board with sample data: `node dist/cli.js demo --no-open --port <free port> --speed 0.01`.
- `SQUAD_KIT_HOME` points squad-kit at another home folder (default `~/.squad-kit/`). Use it in tests and second copies.
- Run one test by name with `pnpm test -t "group > test name"` (groups joined by `" > "`).
- Before a release, run the whole gate: lint, board lint, build, size:guard, test.

## Working rules

- Headless only: always pass `--no-open`, use headless Playwright. Never open windows on the developer's machine.
- Never kill processes by name or pattern (`pkill`, `killall`). Stop only the exact PIDs you started.
- Don't touch `~/.squad-kit/` except through squad-kit's own CLI or REST API.
- Never print secrets, the board token or `.squad/secrets.yaml` values.
- Stage named files only (`git add <paths>`), never `git add -A` or `git add .`. No bare `git stash`.
- Commit messages: one line, under 60 characters, plain words, no `feat:`/`fix:` prefixes, no emojis, no trailers.
- No assistant credits in git, ever. Commit as the human you work for (`git config user.name` and `user.email` set to
  them before the first commit), never as Claude, Copilot or any other assistant. No `Co-authored-by:` line naming an
  assistant, no "Generated with …" footer or assistant link in a commit, a PR title or a PR description, and no branch
  named after an assistant (`claude/…`). If a tool adds a footer to a PR description, delete it. The `credits` check
  (`scripts/check-credits.ts`, `.github/workflows/credits.yml`) fails a PR that has any of these.
- Don't commit or push unless asked. Ask before every release or publish.
- Show a mockup or before/after picture before any visible UI change.
- Prove a guard test: inject the bug, confirm the test fails, then restore it.
- Test fixtures must match real API payload shapes. Fake shapes have let real bugs ship green.

## Releases

- `main` is the release branch. Bump `package.json`, date the `CHANGELOG.md` entry (Keep a Changelog, SemVer), commit
  "release X.Y.Z", tag `vX.Y.Z`.
- Creating the GitHub release runs `.github/workflows/publish.yml`, which publishes to npm with trusted publishing.
  npm is only published this way. Re-run it with `gh workflow run publish.yml --ref vX.Y.Z`.
- Tags are protected and releases are immutable: a bad release needs a new patch version.

## Gotchas

- `test/support/env-isolation.ts` clears `CI` and `GITHUB_ACTIONS`, so outside probes are not skipped in the suite:
  stub them. A sudden jump in suite time usually means a probe leaked. Reproduce a CI runner with
  `GITHUB_ACTIONS=true pnpm test`.
- Assertions that depend on the OS (for example the macOS Keychain) pass on a Mac and fail on Linux CI.
- jsdom has no `ResizeObserver` or `scrollTo`; guard them in board code (see `console-ui/src/test-setup.ts`).
- The root lint has no DOM types: pass page code to Playwright `evaluate` as a string.
- A board route can be defined but not registered in `console-ui/src/router.tsx`; check both.
- The board build needs `assetsInlineLimit: 0` for its content security policy.
- In board URLs, the ticket drawer uses `?ticket=`, because `?t=` is the session token.
- Don't pin a pnpm version in CI's `pnpm/action-setup`; it comes from `packageManager`. A newer corepack pnpm can rewrite
  `packageManager` and add `pnpm-workspace.yaml`: don't commit that.
- `console-ui/tsconfig.tsbuildinfo` stays untracked.
- AI SDK sessions: `tools: []` only turns off built-in tools. Use a strict MCP config and a `canUseTool` allow-list.
  A cold start can take about 9 seconds, so allow generous timeouts.
- Windows: process-group kill and the busy-port lookup rely on POSIX tools; treat Windows paths as untested.
- npm `404 on PUT` while publishing means the npm session expired.
