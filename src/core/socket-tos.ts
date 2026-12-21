import net from 'node:net';

/**
 * Node 24's own fetch sets the "type of service" of every request's socket (to 0, the default) just before it writes
 * the request. On macOS that is refused with EINVAL when the other side has just closed the connection, as an app does
 * while it stops, and Node throws it inside a socket event, where no caller can catch it: the request never answers,
 * and the error reaches the process as one nobody caught. Node already treats this setting as best effort on Windows;
 * squad-kit does the same everywhere, so a refused one is left as it was. Every other error still throws.
 */

type SetTos = (this: unknown, tos: number) => unknown;
type Guarded = SetTos & { [ORIGINAL]?: SetTos };

const ORIGINAL = Symbol.for('squad-kit.setTypeOfService.original');

function refused(err: unknown): boolean {
  const e = err as NodeJS.ErrnoException | undefined;
  return e?.code === 'EINVAL' && e.syscall === 'setTypeOfService';
}

/** Makes `setTypeOfService` best effort on `proto` (sockets, by default). Once is enough: a second call changes nothing. */
export function bestEffortTypeOfService(proto: object = net.Socket.prototype): void {
  const target = proto as { setTypeOfService?: Guarded };
  const original = target.setTypeOfService;
  if (typeof original !== 'function' || original[ORIGINAL]) return;
  const guarded: Guarded = function (this: unknown, tos: number) {
    try {
      return original.call(this, tos);
    } catch (err) {
      if (refused(err)) return this;
      throw err;
    }
  };
  guarded[ORIGINAL] = original;
  target.setTypeOfService = guarded;
}

/** Node's own `setTypeOfService` under the guard, or null when there is no guard. */
export function unguardedTypeOfService(proto: object = net.Socket.prototype): SetTos | null {
  return (proto as { setTypeOfService?: Guarded }).setTypeOfService?.[ORIGINAL] ?? null;
}
