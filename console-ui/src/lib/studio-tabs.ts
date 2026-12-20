import type { ScreenView } from './studio';

/*
 * The screen tabs of a sketch and the list of all its screens (US-11, US-53): Add screen's stamp, and the words a tab
 * and its Delete use. No screen is approved or locked (US-61). Part of lib/studio,
 * which gives these out again; this file reads only its types, so the two never load each other in a loop.
 */

/**
 * The stamp Add screen sends (AB-129.1): the one the last add answered with, while the page still shows the sketch it
 * read before that add; else the one the page read. A second click before the sketch is read again then adds "New
 * screen 2" instead of being refused with "Changed elsewhere, reload".
 */
export function addScreenStamp(read: string, answered: { read: string; now: string } | null): string {
  return answered && answered.read === read ? answered.now : read;
}

/** A frame's name as a tab shows it: "desktop" → "Desktop". */
export const frameName = (frame: string) => (frame ? frame[0]!.toUpperCase() + frame.slice(1) : frame);

/** What an empty screen shows in a frame: "New screen has no Desktop page yet. Ask the AI Designer in the chat to draw it." */
export function emptyScreenText(screen: string, frame: string | undefined): string {
  return `${screen} has no ${frame ? `${frameName(frame)} ` : ''}page yet. Ask the AI Designer in the chat to draw it.`;
}

/** Delete's question on a screen's tab, naming it. */
export function deleteScreenQuestion(screen: string): { title: string; holds: string } {
  return { title: `Delete "${screen}" and its drawings?`, holds: 'This cannot be undone. The other screens stay as they are.' };
}

/** The tab selected once a screen is deleted: the one after it, or else the one before it, or none. */
export function tabAfterDelete(screens: { id: string }[], gone: string): string | undefined {
  const at = screens.findIndex((s) => s.id === gone);
  const rest = screens.filter((s) => s.id !== gone);
  if (!rest.length) return undefined;
  return (rest[at] ?? rest[rest.length - 1])!.id;
}

/** A message's time, like 16:02. */
export function timeOf(at?: string | null): string {
  if (!at) return '';
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
