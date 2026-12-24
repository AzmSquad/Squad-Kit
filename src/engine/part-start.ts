import { readMeta, type BoardPaths } from '../board/store.js';
import { AddressTaken, runCommand, startApp, type RunningApp } from './checks.js';
import { DOCKER_STOP_MS, DOCKER_WAIT_MS, composeRun, dockerGuard } from './compose-run.js';
import { dockerBlockedWords, type GuardSpec } from './project-guard.js';

/** One part of a product, started on its usual address: for a story (product-run.ts), and for an app on the phone (phone/server.ts). */

export interface PartPlace {
  part: { name: string };
  repo: { path: string };
  dir: string;
  start: string;
  url: string;
}

export class ProductError extends Error {
  constructor(
    message: string,
    /** The exact words, for engineers. */
    readonly detail?: string,
  ) {
    super(message);
  }
}

/** A Docker stack that is still stopping holds its addresses: the next start waits for it. */
const composeStops = new Map<string, Promise<void>>();

/** One part, on its usual address. A part that runs in Docker gets the one opening compose-run.ts allows. */
export async function startPart(bp: BoardPaths, place: PartPlace, guard: GuardSpec | undefined, o: { signal?: AbortSignal; waitMs?: number } = {}): Promise<RunningApp> {
  await composeStops.get(place.url);
  const compose = composeRun(readMeta(bp), place.repo.path, place.start, place.dir, bp.root);
  if (compose && 'why' in compose) throw new ProductError(compose.why);
  const own = compose && guard ? dockerGuard(guard, compose) : guard;
  try {
    const app = await startApp(place.dir, compose?.command ?? place.start, place.url, o.waitMs ?? (compose ? DOCKER_WAIT_MS : undefined), o.signal, own, { fixed: true, ...(compose ? { env: compose.env } : {}) });
    if (!compose) return app;
    return {
      ...app,
      stop: () => {
        app.stop();
        const stopped = runCommand(place.dir, compose.stop, DOCKER_STOP_MS, { ...(own ? { guard: own } : {}), env: compose.env }).then(() => undefined, () => undefined);
        composeStops.set(place.url, stopped);
        void stopped.then(() => composeStops.delete(place.url));
      },
    };
  } catch (err) {
    throw productFailure(err, place, own);
  }
}

/** A part that would not start, in one plain sentence, with the exact words for engineers. */
export function productFailure(err: unknown, place: Pick<PartPlace, 'part'>, guard?: GuardSpec): ProductError {
  const message = (err as Error).message;
  if (err instanceof ProductError) return err;
  if (err instanceof AddressTaken) return new ProductError(`Another program on this computer is using the address of ${place.part.name}, so squad-kit could not run the product. Close that program, then press Try again.`, message);
  return new ProductError(dockerBlockedWords(message, guard) ?? `squad-kit could not start ${place.part.name}.`, message);
}
