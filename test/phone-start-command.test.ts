import { beforeEach, describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cmdLine, startCommand } from '../src/core/start-command.js';
import { homeOption } from '../src/modules/maestro/index.js';
import { CMD } from './support/fake-tool.js';

/** #52: on Windows, Flutter is flutter.bat and Gradle gradlew.bat, which Node never starts straight. */

const FLUTTER = 'C:\\src\\flutter\\bin';
// A .bat file is cmd.exe's: here the shell is the real one.
beforeEach(() => {
  if (process.platform === 'win32') process.env.COMSPEC = CMD;
});
const there = (...files: string[]) => (f: string) => files.includes(f);

describe('startCommand (#52)', () => {
  it('starts a program straight, with no shell, off Windows', () => {
    expect(startCommand('flutter', ['build', 'apk', '--debug'], { platform: 'linux', env: { PATH: '/usr/bin' }, exists: () => true })).toEqual({ file: 'flutter', args: ['build', 'apk', '--debug'] });
  });

  it("finds flutter.bat on the Windows PATH and runs it through cmd.exe, so a bare 'flutter' is no ENOENT", () => {
    const c = startCommand('flutter', ['build', 'apk', '--debug'], { platform: 'win32', env: { Path: `C:\\Windows;${FLUTTER}` }, exists: there(`${FLUTTER}\\flutter.bat`) });
    expect(c).toEqual({ file: `${FLUTTER}\\flutter.bat build apk --debug`, args: [], shell: true });
  });

  it('quotes a .bat path with spaces, as a story copy has (a project name with spaces)', () => {
    const gradlew = 'C:\\Users\\Ana Lima\\worktrees\\PRD App-87a8eac2\\pcp-4\\android\\gradlew.bat';
    expect(startCommand(gradlew, ['assembleDebug'], { platform: 'win32', env: {}, exists: () => false })).toEqual({ file: `"${gradlew}" assembleDebug`, args: [], shell: true });
  });

  it('prefers a real .exe on the Windows PATH and starts it with no shell', () => {
    expect(startCommand('xcodebuild', ['build'], { platform: 'win32', env: { PATH: 'C:\\a;C:\\b' }, exists: there('C:\\b\\xcodebuild.exe', 'C:\\b\\xcodebuild.cmd') })).toEqual({ file: 'C:\\b\\xcodebuild.exe', args: ['build'] });
  });

  it('runs npx.cmd through cmd.exe too, for an Expo prebuild', () => {
    const c = startCommand('npx', ['expo', 'prebuild'], { platform: 'win32', env: { PATH: 'C:\\Program Files\\nodejs' }, exists: there('C:\\Program Files\\nodejs\\npx.cmd') });
    expect(c).toEqual({ file: '"C:\\Program Files\\nodejs\\npx.cmd" expo prebuild', args: [], shell: true });
  });

  it('leaves a name it cannot find as it is, so the error still names the command', () => {
    expect(startCommand('flutter', ['doctor'], { platform: 'win32', env: { PATH: 'C:\\x' }, exists: () => false })).toEqual({ file: 'flutter', args: ['doctor'] });
  });

  it('quotes parts with cmd.exe specials and doubles quotes', () => {
    expect(cmdLine('a.bat', ['x&y', 'say "hi"', ''])).toBe('a.bat "x&y" "say ""hi""" ""');
  });

  it.runIf(process.platform === 'win32')('really runs a .bat from a folder with a space on Windows', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squad flutter '));
    try {
      fs.writeFileSync(path.join(dir, 'flutter.bat'), '@echo off\r\necho ran %1 %2 %3\r\n');
      const c = startCommand('flutter', ['build', 'apk', '--debug'], { env: { ...process.env, PATH: `${dir};${process.env.PATH ?? ''}` } });
      const r = spawnSync(c.file, c.args, { shell: c.shell, encoding: 'utf8' });
      expect(r.error).toBeUndefined();
      expect(r.stdout.trim()).toBe('ran build apk --debug');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Maestro's home option (#52)", () => {
  const HOME = String.raw`C:\Users\Ana Lima\home`;
  it('quotes a home with a space, so maestro.bat does not split it into a class name', () => {
    expect(homeOption(HOME)).toBe(`"-Duser.home=${HOME}"`);
    expect(homeOption('/home/ana/.squad-kit/home')).toBe('-Duser.home=/home/ana/.squad-kit/home');
  });

  it.runIf(process.platform === 'win32')('reaches the program as one argument through an unquoted %MAESTRO_OPTS% in a .bat', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squad maestro '));
    try {
      const bat = path.join(dir, 'maestro.bat');
      const js = path.join(dir, 'args.js');
      fs.writeFileSync(js, 'console.log(JSON.stringify(process.argv.slice(2)));');
      // Like maestro.bat: the options go on the line unquoted.
      fs.writeFileSync(bat, `@echo off\r\n"${process.execPath}" "${js}" %MAESTRO_OPTS%\r\n`);
      const c = startCommand(bat, []);
      const r = spawnSync(c.file, c.args, { shell: c.shell, encoding: 'utf8', env: { ...process.env, MAESTRO_OPTS: homeOption(HOME) } });
      expect(JSON.parse(r.stdout.trim())).toEqual([`-Duser.home=${HOME}`]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
