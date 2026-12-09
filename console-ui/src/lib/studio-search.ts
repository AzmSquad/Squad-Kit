import { designSystemsFuture } from './studio-future';
import type { SketchRow } from './studio';

/*
 * The Studio's search and filters (US-07, AB-132.1): kept in the page address, so a reload, a new tab or a link sent to
 * a teammate shows the same search. Filtering works on the list the server already sends, so searching writes nothing
 * (AB-127.1). The tab last used still stays in the browser tab's memory (lib/studio).
 *
 * The address keys: `q` the search words, `ds` a design system's id. A link to one screen of a sketch carries `screen`
 * (its id) on the sketch's address. Later Studio filters (a status filter, archived sketches, searching design systems)
 * add their own short key here and use these same helpers.
 */

/** What the /studio address keeps. An empty value is never kept: it is left out of the address. */
export interface StudioSearch {
  q?: string;
  ds?: string;
}

/** What a sketch's address keeps: the screen a link opens on. */
export interface SketchSearch {
  screen?: string;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : undefined);

/** Reads the Studio's search from the address (the /studio route's validateSearch). */
export function studioSearchFrom(s: Record<string, unknown>): StudioSearch {
  const out: StudioSearch = {};
  const q = text(s.q);
  const ds = text(s.ds);
  if (q !== undefined) out.q = q.slice(0, 200);
  if (ds !== undefined) out.ds = ds;
  return out;
}

/** Reads the screen a sketch's link opens on (the sketch route's validateSearch). */
export function sketchSearchFrom(s: Record<string, unknown>): SketchSearch {
  const screen = text(s.screen);
  return screen !== undefined ? { screen } : {};
}

/**
 * The search with a change applied, ready to write back to the address: a value set to '' or undefined is taken out,
 * so clearing the box takes `q` out of the address.
 */
export function withSearch(now: StudioSearch, change: Partial<StudioSearch>): StudioSearch {
  return studioSearchFrom({ ...now, ...change });
}

/** True when the address holds a search or a filter. A link that carries one opens on the Sketches tab. */
export function hasStudioSearch(s: StudioSearch): boolean {
  return Boolean(s.q?.trim()) || Boolean(s.ds);
}

/** The matching rule, the same as for names (AB-136.1): capital letters and spaces at the ends do not count. */
export const searchKey = (words: string): string => words.normalize('NFC').trim().toLowerCase();

/** One card left after the search: the sketch, and the screens whose names matched (none when only its name did). */
export interface FoundSketch {
  sketch: SketchRow;
  screens: { id: string; name: string }[];
}

/**
 * The sketches the search keeps, in the order the server sent them. The words match a sketch's name or any of its
 * screen names. The design system filter counts only while design systems are not Future (AB-185.1): while they are,
 * nothing shows it, so it must not hide cards either.
 */
export function findSketches(sketches: SketchRow[], search: StudioSearch, dsFuture = designSystemsFuture()): FoundSketch[] {
  const words = searchKey(search.q ?? '');
  const ds = dsFuture ? undefined : search.ds;
  const out: FoundSketch[] = [];
  for (const sketch of sketches) {
    if (ds && sketch.designSystem?.id !== ds) continue;
    if (!words) {
      out.push({ sketch, screens: [] });
      continue;
    }
    const screens = sketch.screens.filter((x) => searchKey(x.name).includes(words));
    if (screens.length || searchKey(sketch.name).includes(words)) out.push({ sketch, screens });
  }
  return out;
}
