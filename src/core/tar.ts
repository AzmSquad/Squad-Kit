import fs from 'node:fs';
import path from 'node:path';

/**
 * The tar to unpack with. On Windows its own, by full path: started from Git Bash, a plain `tar` is Git's, which takes
 * the `C:` of a path for another computer's name and cannot read zip files. Everywhere else, the one on the PATH.
 */
export function tarProgram(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  if (platform !== 'win32') return 'tar';
  const own = path.join(env.SystemRoot || env.windir || 'C:/Windows', 'System32', 'tar.exe');
  return fs.existsSync(own) ? own : 'tar';
}
