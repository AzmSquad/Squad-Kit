import { describe, expect, it } from 'vitest';
import net from 'node:net';
import { MAX_SERVER_PORTS, serverPorts } from '../src/engine/phone/server-ports.js';
import { portsListened } from '../src/engine/leftovers.js';

/**
 * #58: the phone's pictures need the project's own server. squad-kit starts the run command and gives the phone each
 * port that opened meanwhile, the app's address first.
 */

describe('serverPorts (#58)', () => {
  it("gives the app's own port first, then the server behind it that opened meanwhile", () => {
    // A Flutter web app at 8080 with its Node API at 8081; 5037 (adb) and 5554 (the emulator) ran before.
    expect(serverPorts(new Set([5037, 5554]), new Set([5037, 5554, 8080, 8081]), 'http://localhost:8080')).toEqual([8080, 8081]);
  });

  it("keeps the app's port when it listened already (an app moved to its own port again), and leaves out what ran before", () => {
    expect(serverPorts(new Set([3000, 9229]), new Set([3000, 9229, 4000]), 'http://localhost:3000/')).toEqual([3000, 4000]);
  });

  it('reads the port a scheme implies, and needs no address at all', () => {
    expect(serverPorts(new Set(), new Set([80]), 'http://localhost')).toEqual([80]);
    expect(serverPorts(new Set(), new Set([8443]), 'https://localhost')).toEqual([443, 8443]);
    expect(serverPorts(new Set([1]), new Set([1, 7000]), '')).toEqual([7000]);
  });

  it(`gives at most ${MAX_SERVER_PORTS}`, () => {
    const after = new Set(Array.from({ length: 50 }, (_, i) => 20_000 + i));
    const ports = serverPorts(new Set(), after, 'http://localhost:8080');
    expect(ports).toHaveLength(MAX_SERVER_PORTS);
    expect(ports[0]).toBe(8080);
  });
});

describe('portsListened (#58)', () => {
  it('sees a server that listens on this computer, and no longer once it stopped', async () => {
    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as net.AddressInfo).port;
    try {
      expect(portsListened().has(port)).toBe(true);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
    expect(portsListened().has(port)).toBe(false);
  });
});
