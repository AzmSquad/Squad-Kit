import type { Ran } from './types.js';

/**
 * Keeping the screen free for the app. A phone that has just started runs Android's own start-up work: on a slow
 * computer that keeps the processor full for minutes, and Android then puts its "System UI isn't responding" box over
 * the app. So the snapshot is saved only once the phone is quiet, a box that still comes is closed with Wait, and the
 * keyboard is put away with one key instead of the tapping tool's long way.
 */

type Shell = (args: string[]) => Promise<Ran>;
interface Clock {
  sleep(ms: number): Promise<void>;
}

/** The snapshot of older versions, saved as soon as the phone was up: every start from it did the start-up work again. */
export const BUSY_SNAPSHOT = 'squad-kit-ready';
/** Seconds a phone gets to become quiet at most, before its snapshot is saved all the same. */
export const SETTLE_S = 300;
const LOOK_MS = 5000;
/**
 * Quiet: the processor is busy less than this part of the time, in this many looks in a row. A slow computer, which
 * draws the phone's screen itself, never gets below half.
 */
const QUIET = 0.6;
const QUIET_LOOKS = 3;

/** The first line of /proc/stat, in ticks since the start: all of them, and the ones with something to do. */
export function ticksOf(stat: string): { all: number; busy: number } | null {
  const n = /^cpu\s+(.+)$/m.exec(stat)?.[1]?.trim().split(/\s+/).slice(0, 8).map(Number);
  if (!n || n.length < 5 || n.some((x) => !Number.isFinite(x))) return null;
  const all = n.reduce((a, b) => a + b, 0);
  // The fourth is idle, the fifth waits for the disk.
  return { all, busy: all - n[3]! - n[4]! };
}

/**
 * Turns Play Store off: its work in the background took half of the tablet's processor and made each step twice as slow.
 * Stopping it is not enough, as every app put on the phone wakes it. The Android squad-kit gets by itself has none, so
 * the phone is the same on every computer; one without it answers with an error, and that is fine.
 */
export async function storeOff(sh: Shell): Promise<void> {
  await sh(['shell', 'pm', 'disable-user', '--user', '0', 'com.android.vending']);
}

/** Waits until Android's start-up work is done, and closes a box it left: saved, it would come back at every start. */
export async function settle(clock: Clock, sh: Shell, signal?: AbortSignal): Promise<void> {
  await quietDown(clock, sh, signal);
  await pressWait(clock, sh);
}

/** A phone that can't say how busy it is is not waited for. */
async function quietDown(clock: Clock, sh: Shell, signal?: AbortSignal): Promise<void> {
  let before = ticksOf((await sh(['shell', 'cat', '/proc/stat'])).out);
  let quiet = 0;
  for (let i = 0; before && !signal?.aborted && quiet < QUIET_LOOKS && i < (SETTLE_S * 1000) / LOOK_MS; i += 1) {
    await clock.sleep(LOOK_MS);
    const now = ticksOf((await sh(['shell', 'cat', '/proc/stat'])).out);
    if (!now) return;
    const share = now.all > before.all ? (now.busy - before.busy) / (now.all - before.all) : 0;
    quiet = share < QUIET ? quiet + 1 : 0;
    before = now;
  }
}

/** The program Android's "isn't responding" box in front is about, or null when the front window is something else. */
export function boxOf(windows: string): string | null {
  return /mCurrentFocus=Window\{\S+ \S+ Application Not Responding: ([\w.]+)/.exec(windows)?.[1] ?? null;
}

/**
 * Presses Wait in a box about another program than the app. The keys go to the window in front, so they are pressed
 * only while the box is that window: the first Down picks "Close app", the second "Wait".
 */
export async function pressWait(clock: Clock, sh: Shell, appId?: string): Promise<boolean> {
  let pressed = false;
  // One can follow another: each is closed, three at most.
  for (let i = 0; i < 3; i += 1) {
    const about = boxOf((await sh(['shell', 'dumpsys', 'window', 'displays'])).out);
    if (!about || about === appId) return pressed;
    await sh(['shell', 'input', 'keyevent', 'KEYCODE_DPAD_DOWN', 'KEYCODE_DPAD_DOWN', 'KEYCODE_ENTER']);
    // The arrow keys make Android draw a line around what they chose, in the app too: a tap on the status bar's corner
    // brings it back to touch.
    await sh(['shell', 'input', 'tap', '1', '1']);
    pressed = true;
    await clock.sleep(1000);
  }
  return pressed;
}

/** Whether the keyboard shows now. */
export function keyboardShows(state: string): boolean {
  return /\bmInputShown=true\b/.test(state);
}

/** Back closes the keyboard; it is pressed only while one shows, as it would leave the screen otherwise. */
export async function hideKeyboard(clock: Clock, sh: Shell): Promise<boolean> {
  const shows = async () => {
    const r = await sh(['shell', 'dumpsys', 'input_method']);
    return !r.ok || keyboardShows(r.out);
  };
  if (!(await shows())) return true;
  await sh(['shell', 'input', 'keyevent', 'KEYCODE_BACK']);
  for (let i = 0; i < 10; i += 1) {
    await clock.sleep(500);
    if (!(await shows())) return true;
  }
  return false;
}
