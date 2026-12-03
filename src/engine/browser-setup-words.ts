import { BrowserSetupError } from '../modules/browser/types.js';

/**
 * The person's words when squad-kit's screenshot browser could not be set up or started, by what really went wrong
 * (#50). Only a download that did not get through asks to check the connection and try again: when a program it needs
 * cannot even start, trying again fails the same way, so the card says so and points to the details.
 */

export const BROWSER_OFFLINE = 'squad-kit could not download its screenshot browser. Check the internet connection, then press Try again.';
export const BROWSER_CANT_START =
  'squad-kit could not start a program its screenshot browser needs on this computer, so trying again will not help. An engineer can see why in the details.';
export const NO_BROWSER = 'squad-kit could not set up its screenshot browser. An engineer can see why in the details.';

/** The program itself did not start: not found, refused, or cut at a space by cmd.exe ('C:\Program' is not recognized). */
const CANT_START = /is not recognized as an internal or external command|\bcommand not found\b|\bspawn(Sync)?\b[^\n]*\b(ENOENT|EINVAL|EACCES)\b/i;

/** The download did not get through: a name not found, no answer, a cut connection, a proxy, the server's own trouble, or too slow. */
const OFFLINE =
  /\b(ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ECONNABORTED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN|ERR_SOCKET_TIMEOUT|UND_ERR_CONNECT_TIMEOUT|E50[0-4])\b|socket hang up|getaddrinfo|\bnetwork\b|\b50[0-4] (Internal Server Error|Bad Gateway|Service Unavailable|Gateway Time-?out)\b|server returned code (5\d\d|407)|Proxy Authentication Required|server closed connection|timed out|took too long/i;

/** The words for a setup that did not work, from its exact error. */
export function setupWords(detail: string): string {
  if (CANT_START.test(detail)) return BROWSER_CANT_START;
  if (OFFLINE.test(detail)) return BROWSER_OFFLINE;
  return NO_BROWSER;
}

/** A setup or start of squad-kit's browser that did not work: the person's words, and the exact error for engineers. */
export function setupFailure(err: unknown): { words: string; detail: string } {
  const detail = err instanceof BrowserSetupError ? `${err.message}: ${err.detail}` : ((err as Error).message ?? String(err));
  return { words: setupWords(detail), detail };
}
