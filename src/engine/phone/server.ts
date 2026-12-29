import { isUp, type ProjectApp } from '../../board/apps.js';
import { partsOf } from '../../board/parts.js';
import { readMeta, type BoardPaths } from '../../board/store.js';
import type { BoardMeta, Ticket } from '../../board/types.js';
import { copiesOf } from '../copies.js';
import { folderOf, portsListened } from '../leftovers.js';
import { ProductError, startPart } from '../part-start.js';
import { productPlan, startProduct, stopProduct, waitWords } from '../product-run.js';
import { KILL_AFTER_MS } from '../process-group.js';
import type { GuardSpec } from '../project-guard.js';
import { serverPorts } from './server-ports.js';

/**
 * The server behind a phone app that is one part of a product, while a person has the app open on squad-kit's phone
 * (phone/open.ts). It starts on its usual address, as the app was built to look for it there, and it stops with the app.
 */
export interface PhoneServer {
  /** What the app reaches at localhost: on an Android phone each is led back to this computer. */
  ports: number[];
  /** The addresses it runs at: free again a moment after `stop`. */
  urls?: string[];
  stop(): void;
}

const NOTHING: PhoneServer = { ports: [], stop: () => undefined };

/** Waits, for a moment at most, until a stopped server no longer answers: what starts next may want its address. */
export async function serverGone(server: PhoneServer): Promise<void> {
  const until = Date.now() + KILL_AFTER_MS + 1500;
  for (const url of server.urls ?? []) while (Date.now() < until && (await isUp(url))) await new Promise((r) => setTimeout(r, 200));
}

/** Whether a repo starts more than the phone app: its server too. Alone, its command is only the app's web version. */
const startsMore = (meta: BoardMeta, repo: string): boolean => partsOf(meta).filter((p) => p.repo === repo && !p.shared && !p.off && !p.noRun).length > 1;

/** For Your apps: the repo's own command, in squad-kit's copy of main. `needs` are the addresses of the other parts that run already. */
export async function appServer(bp: BoardPaths, app: ProjectApp, dir: string, guard: GuardSpec | undefined, o: { needs: string[]; signal: AbortSignal; waitMs?: number }): Promise<PhoneServer> {
  const needs = o.needs.flatMap((url) => serverPorts(new Set(), new Set(), url));
  if (!startsMore(readMeta(bp), app.repo)) return { ...NOTHING, ports: needs };
  const name = `the server behind ${app.name}`;
  if (!app.start) throw new ProductError(`squad-kit does not know how to start ${name} yet. An engineer can set it in Settings.`);
  if (!app.url) throw new ProductError(`squad-kit does not know the address of ${name} yet. An engineer can set it in Settings.`);
  const before = portsListened();
  const running = await startPart(bp, { part: { name }, repo: { path: app.repo }, dir, start: app.start, url: app.url }, guard, o);
  return { ports: [...serverPorts(before, portsListened(), running.url), ...needs], urls: [running.url], stop: running.stop };
}

/** For Try it yourself: everything the story's change touches, as its web version runs it, without the phone app's own web version. */
export async function storyServer(bp: BoardPaths, t: Ticket, holder: string, dir: string, o: { signal: AbortSignal; waitMs?: number; note(text: string): void }): Promise<PhoneServer> {
  const meta = readMeta(bp);
  const mine = copiesOf(meta, t).find((c) => folderOf(dir, [c.dir]))?.repo.path;
  const without = mine !== undefined && !startsMore(meta, mine) ? mine : undefined;
  const plan = productPlan(bp, meta, t, without);
  if (!plan.why && !plan.places.length) return NOTHING;
  let before = new Set<number>();
  await startProduct(bp, t, holder, 'try', {
    signal: o.signal,
    ...(o.waitMs ? { waitMs: o.waitMs } : {}),
    ...(without !== undefined ? { without } : {}),
    onWait: (hold) => o.note(waitWords(hold)),
    onTurn: () => (before = portsListened()),
  });
  const after = portsListened();
  return { ports: plan.places.flatMap((p) => serverPorts(before, after, p.url)), urls: plan.places.map((p) => p.url), stop: () => stopProduct(bp, holder) };
}
