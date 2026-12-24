import { execFile, execFileSync } from 'node:child_process';
import net from 'node:net';

/** What the module reads of this computer. Tests give a made-up one. */
export interface AndroidHost {
  alive(pid: number): boolean;
  /** True when the process with this number is an emulator: a number another program took over is never signalled. */
  isEmulator(pid: number): boolean;
  kill(pid: number, signal: NodeJS.Signals): void;
  portFree(port: number): Promise<boolean>;
  /** The process listening on a port of this computer, or null when none (or this computer can't say). */
  listener(port: number): Promise<number | null>;
  /** A process's command line, or null when it is gone. */
  commandOf(pid: number): string | null;
  sleep(ms: number): Promise<void>;
}

export const realHost: AndroidHost = {
  alive: (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'EPERM';
    }
  },
  isEmulator: (pid) => {
    if (process.platform === 'win32') return true;
    try {
      return /emulator|qemu/i.test(execFileSync('ps', ['-o', 'comm=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }));
    } catch {
      return false;
    }
  },
  kill: (pid, signal) => {
    try {
      process.kill(pid, signal);
    } catch {
      // Already gone.
    }
  },
  portFree: (port) =>
    new Promise((resolve) => {
      const s = net.createServer();
      s.once('error', () => resolve(false));
      s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
    }),
  listener: (port) =>
    new Promise((resolve) => {
      // Windows says it with netstat; the Mac and Linux with lsof. Only read, never changed.
      const win = process.platform === 'win32';
      execFile(win ? 'netstat' : 'lsof', win ? ['-ano', '-p', 'TCP'] : ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8', timeout: 5000, windowsHide: true }, (err, out) => {
        if (win) {
          const line = String(out ?? '').split('\n').find((l) => new RegExp(`:${port}\\s+\\S+\\s+LISTENING\\s+\\d+`).test(l));
          return resolve(line ? Number(line.trim().split(/\s+/).pop()) || null : null);
        }
        const pid = Number(String(out ?? '').trim().split('\n')[0]);
        resolve(!err && pid ? pid : null);
      });
    }),
  commandOf: (pid) => {
    try {
      if (process.platform === 'win32') return execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, windowsHide: true }).trim() || null;
      return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim() || null;
    } catch {
      return null;
    }
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};
