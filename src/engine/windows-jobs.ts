import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { log } from '../core/app-log.js';

/**
 * Windows has no process groups. taskkill ends the programs under one that still runs, but it loses those whose own
 * starter has ended: what a check leaves behind, or what a commit hook's shell put in the background. Windows' job objects
 * do keep them together, and Node cannot make one, so one hidden PowerShell does it, for as long as squad-kit runs.
 *
 * What asked for no console at all is let be: it left on purpose, as with setsid on a Mac (adb, the Gradle daemon).
 * Without PowerShell everything works as before, with taskkill alone.
 */

/** How long the first command waits for PowerShell to start. After that it goes on without. */
const JOBS_START_MS = 15_000;
/** How long an ended command's job is kept, to end what it left. */
const JOB_KEPT_MS = 60_000;

/** One line in for each ask: "hold", "end" or "drop", and a process number. It ends by itself when squad-kit does. */
const HELPER = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class SquadJobs {
  [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr a, IntPtr name);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern bool QueryInformationJobObject(IntPtr job, int kind, IntPtr info, int size, IntPtr used);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, int code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern bool FreeConsole();
  [DllImport("kernel32.dll")] static extern bool AttachConsole(int pid);
  static readonly Dictionary<int, IntPtr> jobs = new Dictionary<int, IntPtr>();
  static void Hold(int pid) {
    Drop(pid);
    var process = OpenProcess(0x0101, false, pid);
    if (process == IntPtr.Zero) return;
    var job = CreateJobObject(IntPtr.Zero, IntPtr.Zero);
    if (AssignProcessToJobObject(job, process)) jobs[pid] = job; else CloseHandle(job);
    CloseHandle(process);
  }
  static void Drop(int pid) {
    IntPtr job;
    if (!jobs.TryGetValue(pid, out job)) return;
    jobs.Remove(pid);
    CloseHandle(job);
  }
  static List<int> In(IntPtr job) {
    var pids = new List<int>();
    var size = 8 + 4096 * IntPtr.Size;
    var info = Marshal.AllocHGlobal(size);
    if (QueryInformationJobObject(job, 3, info, size, IntPtr.Zero))
      for (int i = 0, n = Marshal.ReadInt32(info, 4); i < n; i++) pids.Add((int)Marshal.ReadIntPtr(info, 8 + i * IntPtr.Size));
    Marshal.FreeHGlobal(info);
    return pids;
  }
  // Again until nothing new is left: one that is ending can still start another.
  static void End(int pid) {
    IntPtr job;
    if (!jobs.TryGetValue(pid, out job)) return;
    var seen = new HashSet<int>();
    for (var more = true; more; ) {
      more = false;
      foreach (var one in In(job)) {
        if (!seen.Add(one)) continue;
        more = true;
        FreeConsole();
        if (one != pid && !AttachConsole(one)) continue;
        FreeConsole();
        var process = OpenProcess(1, false, one);
        if (process == IntPtr.Zero) continue;
        TerminateProcess(process, 1);
        CloseHandle(process);
      }
      if (more) System.Threading.Thread.Sleep(20);
    }
  }
  public static void Run() {
    Console.Out.WriteLine("ready");
    Console.Out.Flush();
    for (string line; (line = Console.In.ReadLine()) != null; ) {
      var words = line.Split(' ');
      int pid;
      if (words.Length != 2 || !int.TryParse(words[1], out pid)) continue;
      if (words[0] == "hold") Hold(pid);
      else if (words[0] == "end") End(pid);
      else Drop(pid);
    }
  }
}
'@
[SquadJobs]::Run()
`;

let helper: ChildProcess | null = null;
let starting: Promise<void> | null = null;
/** The commands whose job is held right now, by process number: Windows can give a number to another command soon after. */
const held = new Map<number, ChildProcess>();

function ask(what: 'hold' | 'end' | 'drop', pid: number): void {
  helper?.stdin?.write(`${what} ${pid}\n`);
}

/** Waits until squad-kit can hold what a command starts. Only the first command waits, a second or two; nothing fails here. */
export function treesReady(): Promise<void> {
  if (process.platform !== 'win32') return Promise.resolve();
  starting ??= new Promise<void>((done) => {
    const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', HELPER], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let over = false;
    const without = (why: string) => {
      if (over) return;
      over = true;
      // One that worked and ended is started again for the next command; one that never started is not tried again.
      if (helper) starting = null;
      else log.warn(`squad-kit could not start its helper for ending programs on Windows, so taskkill does it alone: ${why}`);
      helper = null;
      held.clear();
      clearTimeout(timer);
      done();
    };
    const timer = setTimeout(() => {
      child.kill();
      without('it took too long');
    }, JOBS_START_MS);
    child.once('error', (err) => without(err.message));
    child.once('exit', (code) => without(`it ended with ${code}`));
    child.stdin.on('error', () => undefined);
    readline.createInterface({ input: child.stdout }).once('line', () => {
      helper = child;
      clearTimeout(timer);
      // It never keeps squad-kit open.
      child.unref();
      for (const pipe of [child.stdin, child.stdout] as unknown as { unref?(): void }[]) pipe.unref?.();
      done();
    });
  });
  return starting;
}

/**
 * From here on, ending this command ends all it started. Call it right after the start: what it started before is not held.
 * All of it also ends when squad-kit itself does, so it is for checks and commits, never for the person's app, which stays
 * up while squad-kit starts again.
 */
export function holdTree<T extends ChildProcess>(child: T): T {
  const pid = child.pid;
  if (!helper || !pid) return child;
  held.set(pid, child);
  ask('hold', pid);
  child.once('exit', () => {
    setTimeout(() => {
      if (held.get(pid) !== child) return;
      held.delete(pid);
      ask('drop', pid);
    }, JOB_KEPT_MS).unref();
  });
  return child;
}

/** Ends what is left of a command squad-kit held, also after the command itself has ended. */
export function endHeld(pid: number): void {
  if (held.has(pid)) ask('end', pid);
}
