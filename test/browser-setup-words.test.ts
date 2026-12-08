import { describe, it, expect } from 'vitest';
import { BROWSER_CANT_START, BROWSER_OFFLINE, NO_BROWSER, setupWords } from '../src/engine/browser-setup-words.js';
import { isPlain } from '../src/engine/shots.js';

/** The card names what really stopped squad-kit's screenshot browser, and only a download blames the internet (#50). */

describe('the words when the screenshot browser cannot be set up', () => {
  it('a program that could not start says so, and that trying again will not help', () => {
    for (const detail of [
      "Installing Playwright 1.64.1 did not work: npm install playwright-core@1.64.1 in C:\\Users\\me\\.squad-kit\\tools\\playwright.part-1: 'C:\\Program' is not recognized as an internal or external command,\noperable program or batch file.",
      'Installing Playwright 1.64.1 did not work: npm install: spawn C:\\Program Files\\nodejs\\npm.cmd EINVAL',
      'Getting Chromium did not work: spawn /usr/local/bin/node ENOENT',
      'Installing Playwright 1.64.1 did not work: sh: npm: command not found',
      // The browser itself, once set up, refused to start.
      'Chromium did not start: browserType.launch: spawn /Users/me/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-mac/headless_shell EACCES',
    ]) {
      expect(setupWords(detail), detail).toBe(BROWSER_CANT_START);
    }
  });

  it('a download that did not get through asks to check the internet connection', () => {
    for (const detail of [
      'Installing Playwright 1.64.1 did not work: npm ERR! code ENOTFOUND\nnpm ERR! network request to https://registry.npmjs.org/playwright-core failed',
      'Getting Chromium did not work: Error: getaddrinfo EAI_AGAIN cdn.playwright.dev',
      'Getting Chromium did not work: Error: read ECONNRESET',
      'Installing Playwright 1.64.1 did not work: npm ERR! code E503\nnpm ERR! 503 Service Unavailable - GET https://registry.npmjs.org/playwright-core',
      'Getting Chromium did not work: Download failed: server returned code 502',
      'Setting up the browser took too long: It did not finish within 10 minutes',
      'Getting Chromium did not work: Request to https://cdn.playwright.dev/dbazure/download/playwright/builds/chromium/1248/chromium-headless-shell-mac-arm64.zip timed out after 30000ms',
      'Getting Chromium did not work: Download failed: server closed connection',
      'Getting Chromium did not work: Download failed: server returned code 407',
      // A step cut off at its own limit (playwright/index.ts says so after the command's error).
      'Installing Playwright 1.64.1 did not work: npm install: Command failed: npm install playwright-core@1.64.1\nIt timed out after 5 minutes.',
    ]) {
      expect(setupWords(detail), detail).toBe(BROWSER_OFFLINE);
    }
  });

  it('anything else points to the details and never blames the internet', () => {
    for (const detail of [
      'Chromium did not start: Host system is missing dependencies to run browsers.',
      'Playwright did not load: /x/index.mjs: Unexpected token',
      'Installing Playwright 1.64.1 did not work: npm ERR! code ENOSPC',
    ]) {
      expect(setupWords(detail), detail).toBe(NO_BROWSER);
    }
    expect(NO_BROWSER).not.toMatch(/internet/);
    expect(BROWSER_CANT_START).not.toMatch(/internet/);
  });

  it('are plain for a project manager', () => {
    for (const w of [BROWSER_OFFLINE, BROWSER_CANT_START, NO_BROWSER]) expect(isPlain(w), w).toBe(true);
  });
});
