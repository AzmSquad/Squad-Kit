/**
 * The ports the project's own server opened on this computer, for the phone's pictures (#58): what listens now and did
 * not before the run command started, and the app's own address. On an Android phone `localhost` is the phone itself,
 * so each of these is led back to the computer (adb reverse) before a picture. Another program that opened a port
 * meanwhile is let through too, which is harmless: the phone only reaches this computer at that port, as the computer
 * itself does.
 */

/** At most this many: a run command that opens more is not one server, and the rest are left out. */
export const MAX_SERVER_PORTS = 20;

export function serverPorts(before: Set<number>, after: Set<number>, url: string): number[] {
  const own = portOfUrl(url);
  const opened = [...after].filter((p) => !before.has(p) && p !== own).sort((a, b) => a - b);
  return (own ? [own, ...opened] : opened).slice(0, MAX_SERVER_PORTS);
}

/** The port of an address, said or implied by its scheme: http://localhost:8080 is 8080, http://localhost is 80. */
function portOfUrl(url: string): number | null {
  try {
    const u = new URL(url);
    if (u.port) return Number(u.port);
    return u.protocol === 'https:' ? 443 : u.protocol === 'http:' ? 80 : null;
  } catch {
    return null;
  }
}
