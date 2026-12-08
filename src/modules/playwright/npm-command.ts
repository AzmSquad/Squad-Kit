import fs from 'node:fs';
import path from 'node:path';

/**
 * How squad-kit starts npm to install its screenshot browser. A program is started straight, with no shell, so spaces in
 * a path (C:\Program Files\nodejs, a home folder with a space) never split it. Only a .cmd file on Windows needs cmd.exe:
 * Node refuses to start one without it. Then `file` is the whole line, quoted by squad-kit, and `args` is empty, because
 * Node hands args to cmd.exe joined by spaces with no quotes at all.
 */
export interface Command {
  file: string;
  args: string[];
  shell?: true;
}

export interface Place {
  /** The Node that runs squad-kit. */
  node?: string;
  platform?: NodeJS.Platform;
  exists?: (file: string) => boolean;
}

/**
 * npm with these args. npm's own script, run by this same Node, comes first: npm keeps it next to node.exe on Windows,
 * and in lib/ beside bin/ elsewhere. Without it, the npm command beside Node, then the one on PATH.
 */
export function npmCommand(args: string[], o: Place = {}): Command {
  const node = o.node ?? process.execPath;
  const win = (o.platform ?? process.platform) === 'win32';
  const exists = o.exists ?? fs.existsSync;
  const p = win ? path.win32 : path.posix;
  const dir = p.dirname(node);
  const script = win ? p.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js') : p.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (exists(script)) return { file: node, args: [script, ...args] };
  if (!win) {
    const beside = p.join(dir, 'npm');
    return { file: exists(beside) ? beside : 'npm', args };
  }
  const beside = p.join(dir, 'npm.cmd');
  return { file: cmdLine(exists(beside) ? beside : 'npm.cmd', args), args: [], shell: true };
}

/**
 * One line for cmd.exe: a part with a space, a quote or one of & | < > ^ ( ) goes in double quotes. A % is left as it is
 * (cmd.exe reads it even in quotes); squad-kit's own npm paths and arguments have none.
 */
export function cmdLine(file: string, args: string[]): string {
  return [file, ...args].map((s) => (s && !/[\s"&|<>^()]/.test(s) ? s : `"${s.replace(/"/g, '""')}"`)).join(' ');
}
