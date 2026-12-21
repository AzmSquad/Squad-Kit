import { describe, expect, it } from 'vitest';
import net from 'node:net';
import os from 'node:os';
import { bestEffortTypeOfService, unguardedTypeOfService } from '../src/core/socket-tos.js';

/**
 * Node 24's fetch sets every request's socket "type of service" before it writes. On macOS that is refused with EINVAL
 * once the other side has closed the connection (an app that stops), and Node throws it where nobody can catch it: a
 * full test run failed on it while tests stopped their apps. The board and the tests make the setting best effort.
 */

/** Node's newer socket setting, which the Node types here do not list yet. */
const setTos = (socket: net.Socket, tos: number): unknown => (socket as unknown as { setTypeOfService(tos: number): unknown }).setTypeOfService(tos);

/** A real socket whose system handle refuses the setting with `errno`, as macOS does on a closed connection. */
function refusingSocket(errno: number): { socket: net.Socket; done(): void } {
  const socket = new net.Socket();
  const s = socket as unknown as { _handle: unknown };
  s._handle = { setTypeOfService: () => -errno };
  return { socket, done: () => void (s._handle = null) };
}

describe('the type of service of a socket is best effort', () => {
  it("is refused by Node's own setting on a closed connection: it throws EINVAL", () => {
    const own = unguardedTypeOfService();
    expect(own).not.toBeNull();
    const { socket, done } = refusingSocket(os.constants.errno.EINVAL);
    try {
      expect(() => own!.call(socket, 0)).toThrow(expect.objectContaining({ code: 'EINVAL', syscall: 'setTypeOfService' }));
    } finally {
      done();
    }
  });

  it('is left as it was under the guard, the board and the tests use, and the socket goes on', () => {
    const { socket, done } = refusingSocket(os.constants.errno.EINVAL);
    try {
      expect(setTos(socket, 0)).toBe(socket);
    } finally {
      done();
    }
  });

  it('still throws every other error: a value out of range, or another refusal', () => {
    const { socket, done } = refusingSocket(os.constants.errno.EPERM);
    try {
      expect(() => setTos(socket, 0)).toThrow(expect.objectContaining({ code: 'EPERM' }));
      expect(() => setTos(socket, 300)).toThrow(expect.objectContaining({ code: 'ERR_OUT_OF_RANGE' }));
    } finally {
      done();
    }
  });

  it('guards once, however often it is installed', () => {
    let calls = 0;
    const proto = {
      setTypeOfService(this: unknown) {
        calls += 1;
        throw Object.assign(new Error('setTypeOfService EINVAL'), { code: 'EINVAL', syscall: 'setTypeOfService' });
      },
    };
    bestEffortTypeOfService(proto);
    const once = proto.setTypeOfService;
    bestEffortTypeOfService(proto);
    expect(proto.setTypeOfService).toBe(once);
    expect(proto.setTypeOfService.call(proto)).toBe(proto);
    expect(calls).toBe(1);
  });
});
