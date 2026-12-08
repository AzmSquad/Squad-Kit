/*
 * The chat's size beside a sketch (US-64, AB-189.1): how wide it is and whether it is hidden. One setting for all
 * projects, in this browser's lasting memory: it is how the person likes to work, not part of the project, so nothing
 * goes to the board server and teammates never get someone else's layout through git. It stays apart from the tab
 * memory, which keeps the picked screen and frame (AB-127.1). A saved value that is missing, refused or out of range
 * falls back to the default.
 */

/** The chat's width when it was never resized in this browser, a little narrower than the 380 px it had before. */
export const CHAT_WIDTH = 340;
/** The smallest width: its messages are still easy to read. */
export const CHAT_MIN = 280;
/** The largest width; the chat also never takes more than half the page, so the screen keeps plenty of room. */
export const CHAT_MAX = 560;
/** How far one arrow key moves the line. */
export const CHAT_STEP = 20;

/** The key in this browser's lasting memory. */
export const CHAT_LAYOUT_KEY = 'sk.studioChat';

export interface ChatLayout {
  width: number;
  hidden: boolean;
}

/** The largest width on a page this wide: half of it, never more than CHAT_MAX and never less than CHAT_MIN. A page
 *  whose width is not known yet (0) gets CHAT_MAX. */
export function chatMaxWidth(room = 0): number {
  if (!Number.isFinite(room) || room <= 0) return CHAT_MAX;
  return Math.max(CHAT_MIN, Math.min(CHAT_MAX, Math.floor(room / 2)));
}

/** A width kept within the limits; anything that is not a number is the default. */
export function clampChatWidth(width: number, room = 0): number {
  if (typeof width !== 'number' || !Number.isFinite(width)) return CHAT_WIDTH;
  return Math.round(Math.min(chatMaxWidth(room), Math.max(CHAT_MIN, width)));
}

/** The saved choice, or the default: storage refused, nothing saved, or a value that makes no sense. */
export function readChatLayout(): ChatLayout {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(CHAT_LAYOUT_KEY);
  } catch {
    raw = null;
  }
  let saved: unknown = null;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    saved = null;
  }
  const s = saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {};
  const width = typeof s.width === 'number' && Number.isFinite(s.width) && s.width >= CHAT_MIN && s.width <= CHAT_MAX ? Math.round(s.width) : CHAT_WIDTH;
  return { width, hidden: s.hidden === true };
}

/** Keeps the choice in this browser; a private window or full storage keeps it for this visit only. */
export function saveChatLayout(layout: ChatLayout): void {
  try {
    localStorage.setItem(CHAT_LAYOUT_KEY, JSON.stringify({ width: clampChatWidth(layout.width), hidden: layout.hidden }));
  } catch {
    // Nothing to remember: the page goes on with the choice in its own state.
  }
}
