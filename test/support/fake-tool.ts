import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Made-up programs for a test, written as sh (or node) scripts: a gh that is signed in, a git that is slow. On a Mac and Linux the
 * script is the program. Windows starts a program by its name only when it is an .exe, so there the script would be
 * passed over and the person's real gh would run instead. A small launcher named like the program goes beside the
 * script and runs it, with the sh that comes with Git. It is built once for a run (fake-tool-setup.ts).
 */

const WINDOWS = process.platform === 'win32';
/** The real cmd.exe, for a test about it: the others run their commands in sh (env-isolation.ts). */
export const CMD = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'cmd.exe');
/** The launcher under the name of the computer's shell: it runs a command in Git's sh. */
export const testShell = () => path.join(path.dirname(process.env[LAUNCHER]!), 'shell.exe');
/** Where the launcher of this run is: every test file's process gets it from the run's own. */
const LAUNCHER = 'SQUAD_TEST_LAUNCHER';

/**
 * Writes a made-up program into a folder. Put that folder first on the PATH to have it found. Returns the script's path.
 * `cmd`: on Windows the real one is a .cmd file, and squad-kit starts it by that name.
 */
export function fakeTool(dir: string, name: string, script: string, opts: { cmd?: boolean } = {}): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, script, { mode: 0o755 });
  // A file written again keeps the mode it had: set it plainly.
  fs.chmodSync(file, 0o755);
  if (WINDOWS) {
    const launcher = process.env[LAUNCHER];
    if (!launcher) throw new Error('The launcher for made-up programs was not built: run the tests with the vitest.config.ts of this repo.');
    // One that runs just now cannot be written over, and needs no change: only the script does.
    if (!fs.existsSync(`${file}.exe`)) fs.copyFileSync(launcher, `${file}.exe`);
    if (opts.cmd) fs.writeFileSync(`${file}.cmd`, `@"%~dp0${name}.exe" %*\r\n`);
  }
  return file;
}

/** The folders on the PATH that hold none of these programs, under any name Windows would start them by. */
export function pathLessTools(tools: string[], from = process.env.PATH ?? ''): string {
  const names = tools.flatMap((t) => [t, ...['.exe', '.cmd', '.bat', '.com'].map((e) => t + e)]);
  return from.split(path.delimiter).filter((d) => d && !names.some((n) => fs.existsSync(path.join(d, n)))).join(path.delimiter);
}

/** A program's full path, found on the PATH as a terminal would. */
export function whereIs(name: string): string {
  const out = WINDOWS ? execFileSync('where.exe', [name], { encoding: 'utf8' }) : execFileSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8' });
  const all = out.split(/\r?\n/).filter(Boolean);
  // Forward slashes work for Windows' programs too, and nothing in a script reads them as an escape.
  return WINDOWS ? (all.find((p) => /\.exe$/i.test(p)) ?? all[0]!).replace(/\\/g, '/') : all[0]!;
}

/** The number of the program sh just started with `&`. Git's sh on Windows counts its own: the system's is in its /proc. */
export const LAST_PID = WINDOWS ? '$(sleep 0.5; cat /proc/$!/winpid)' : '$!';

/** A hook that says its process number, then waits. In Git's sh on Windows a program taken over by exec gets a new number: there it waits beside. */
export const hangingHook = (file: string, seconds: number) =>
  WINDOWS ? `sleep ${seconds} &\necho ${LAST_PID} > "${file}"\nwait $!` : `echo $$ > "${file}"\nexec sleep ${seconds}`;

/** What this process runs, as `ps` says it. */
export function commandOf(pid: number): string {
  const [cmd, args] = WINDOWS ? ['tasklist', ['/fi', `PID eq ${pid}`, '/nh']] : ['ps', ['-o', 'command=', '-p', String(pid)]];
  return spawnSync(cmd as string, args as string[], { encoding: 'utf8' }).stdout;
}

/** Ends what a hook left (hangingHook) after squad-kit crashed. On Windows it may have gone with squad-kit already. */
export async function endHookLeft(pid: number, seconds: number): Promise<void> {
  if (!WINDOWS) {
    // It writes its number just before it becomes the sleep: on a slow computer, a look can fall in between.
    for (let i = 0; i < 100 && !commandOf(pid).includes(`sleep ${seconds}`); i += 1) await new Promise((r) => setTimeout(r, 50));
    if (!commandOf(pid).includes(`sleep ${seconds}`)) throw new Error(`The hook's own program (${pid}) is not the one that runs: ${commandOf(pid)}`);
    process.kill(pid, 'SIGKILL');
    return;
  }
  try {
    if (commandOf(pid).includes('sleep.exe')) process.kill(pid, 'SIGKILL');
  } catch {
    // It ended in between.
  }
}

/** The sh that comes with Git for Windows; /bin/sh everywhere else. */
export function shPath(): string {
  if (!WINDOWS) return '/bin/sh';
  for (const git of execFileSync('where.exe', ['git'], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean)) {
    for (let at = path.dirname(git); at !== path.dirname(at); at = path.dirname(at)) {
      const sh = path.join(at, 'bin', 'sh.exe');
      if (path.basename(at) !== 'usr' && fs.existsSync(sh)) return sh;
    }
  }
  throw new Error('No sh.exe beside git: the tests need Git for Windows.');
}

/**
 * Runs the script beside it, named like it without ".exe", with the same words, the same in and out, and gives back its
 * exit code. Everything it starts is in one job, which ends with it: a test that stops the made-up gh stops its script.
 */
const SOURCE = (sh: string, node: string) => String.raw`
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
static class Launcher {
  [StructLayout(LayoutKind.Sequential)] struct Basic { public long a, b; public uint Flags; public UIntPtr c, d; public uint e; public UIntPtr f; public uint g, h; }
  [StructLayout(LayoutKind.Sequential)] struct Io { public ulong a, b, c, d, e, f; }
  [StructLayout(LayoutKind.Sequential)] struct Extended { public Basic Basic; public Io Io; public UIntPtr a, b, c, d; }
  [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr a, IntPtr name);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Extended info, int size);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  // Git's sh reads a word without quotes again: it drops ' and {}, and opens up *. So every word gets quotes.
  static string Quote(string word) {
    var s = new StringBuilder("\""); int slashes = 0;
    foreach (var c in word) {
      if (c == '\\') { slashes++; continue; }
      s.Append('\\', c == '"' ? slashes * 2 + 1 : slashes).Append(c); slashes = 0;
    }
    return s.Append('\\', slashes * 2).Append('"').ToString();
  }
  static int Main(string[] words) {
    var self = Assembly.GetExecutingAssembly().Location;
    if (Path.GetFileName(self) == "shell.exe") return Shell(words);
    var job = CreateJobObject(IntPtr.Zero, IntPtr.Zero);
    var info = new Extended();
    info.Basic.Flags = 0x2000; // ends all in it when its last handle closes
    SetInformationJobObject(job, 9, ref info, Marshal.SizeOf(typeof(Extended)));
    AssignProcessToJobObject(job, GetCurrentProcess());
    var script = self.Substring(0, self.Length - 4);
    string first; using (var r = new StreamReader(script)) first = r.ReadLine() ?? "";
    var line = new StringBuilder(Quote(script.Replace('\\', '/')));
    foreach (var word in words) line.Append(' ').Append(Quote(word));
    return Run(first.EndsWith(" node") ? @"${node}" : @"${sh}", line, null);
  }
  // Started as the computer's shell. What runs in it gets the real cmd.exe back: sh starts a .cmd file with it.
  static int Shell(string[] words) {
    var line = new StringBuilder();
    foreach (var word in words) line.Append(Quote(word)).Append(' ');
    return Run(@"${sh}", line, @"${CMD}");
  }
  static int Run(string program, StringBuilder line, string shell) {
    var start = new ProcessStartInfo(program, line.ToString());
    start.UseShellExecute = false;
    if (shell != null) start.EnvironmentVariables["ComSpec"] = shell;
    // Or a word like /tmp or :/ would be rewritten to a Windows path on its way to the real git.
    start.EnvironmentVariables["MSYS_NO_PATHCONV"] = "1";
    using (var p = Process.Start(start)) { p.WaitForExit(); return p.ExitCode; }
  }
}
`;

/** Builds the launcher with the compiler that is part of Windows, and says where it is. Returns what takes it away. */
export function buildLauncher(): () => void {
  if (!WINDOWS) return () => undefined;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-launcher-'));
  const root = process.env.SystemRoot ?? 'C:\\Windows';
  const compiler = ['Framework64', 'Framework'].map((f) => path.join(root, 'Microsoft.NET', f, 'v4.0.30319', 'csc.exe')).find((f) => fs.existsSync(f));
  if (!compiler) throw new Error("Windows' own C# compiler (.NET Framework 4) is not here: the tests need it to build the launcher for made-up programs.");
  const exe = path.join(dir, 'launcher.exe');
  fs.writeFileSync(path.join(dir, 'launcher.cs'), SOURCE(shPath(), process.execPath));
  execFileSync(compiler, ['/nologo', '/optimize', '/target:exe', `/out:${exe}`, path.join(dir, 'launcher.cs')], { stdio: 'pipe' });
  fs.copyFileSync(exe, path.join(dir, 'shell.exe'));
  process.env[LAUNCHER] = exe;
  return () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
