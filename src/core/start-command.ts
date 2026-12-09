import fs from 'node:fs';
import path from 'node:path';

/**
 * How squad-kit starts one tool (`flutter`, `gradlew.bat`, `avdmanager.bat`, `pod`, `xcodebuild`). A program is started
 * straight, with no shell, so a space in a path never splits it. On Windows some are not programs but batch files:
 * Flutter's `flutter.bat`, Gradle's `gradlew.bat`, the Android SDK's `avdmanager.bat`. Started with no shell, Node
 * never finds a bare `flutter` (it does not try .bat), and it refuses to start a .bat or .cmd file at all (EINVAL). So on Windows a bare name is looked up on
 * the PATH first, and a .bat or .cmd file goes through cmd.exe: then `file` is the whole line, quoted by squad-kit, and
 * `args` is empty, because Node hands args to cmd.exe joined by spaces with no quotes.
 */
export interface StartCommand {
  file: string;
  args: string[];
  shell?: true;
}

export interface StartPlace {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (file: string) => boolean;
}

export function startCommand(cmd: string, args: string[], o: StartPlace = {}): StartCommand {
  if ((o.platform ?? process.platform) !== 'win32') return { file: cmd, args };
  const file = onWindowsPath(cmd, o.env ?? process.env, o.exists ?? fs.existsSync) ?? cmd;
  return /\.(bat|cmd)$/i.test(file) ? { file: cmdLine(file, args), args: [], shell: true } : { file, args };
}

/** A bare name on the Windows PATH, as cmd.exe would find it: name.exe, then .bat, .cmd. A path is kept as it is. */
function onWindowsPath(cmd: string, env: NodeJS.ProcessEnv, exists: (file: string) => boolean): string | null {
  if (/[\\/]/.test(cmd) || path.win32.extname(cmd)) return cmd;
  const dirs = (env.PATH ?? env.Path ?? '').split(';').filter(Boolean);
  for (const d of dirs) for (const ext of ['.exe', '.bat', '.cmd']) if (exists(path.win32.join(d, cmd + ext))) return path.win32.join(d, cmd + ext);
  return null;
}

/**
 * One line for cmd.exe: a part with a space, a quote or one of & | < > ^ ( ) goes in double quotes. Node puts the whole
 * line in one more pair itself (cmd.exe /d /s /c "..."). A % is left as it is: the build's own arguments have none, and
 * cmd.exe reads one even in quotes.
 */
export function cmdLine(file: string, args: string[]): string {
  return [file, ...args].map((s) => (s && !/[\s"&|<>^()]/.test(s) ? s : `"${s.replace(/"/g, '""')}"`)).join(' ');
}
