import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BoardPaths } from './store.js';
import { isPlain } from './shape.js';
import { readSketch, screenNameKey, stampOfFolder, type AskScreen, type ChatOwner, type DrawnScreen, type SketchScreen, type UnsavedMark } from './studio.js';
import { folders, writeShared } from './studio-files.js';
import { checkedStudioId, ownerChatUnsavedFile, screenDir } from './studio-paths.js';

/**
 * What the AI Designer drew for one message and could not save (US-57, AB-182.1): the screens it drew were changed
 * elsewhere between the message and the save. The drawings are kept with the chat on this computer, like its pictures
 * (AB-130.1), never in the project, until "Save them anyway" saves them as a new version on top (AB-128.2), and the
 * kept file goes. Also here: each screen's drawing stamp when a message is sent, so the one save at the end can sort
 * the screens it drew into unchanged, changed and deleted, each one on its own (US-63, AB-188.1).
 */

export interface UnsavedWork {
  id: string;
  chat: string;
  sketch: string;
  at: string;
  /** An ask for variants (US-17), or screens drawn and changed. */
  kind: 'variants' | 'screens';
  ask?: { id: string; words?: string };
  screens: AskScreen[] | DrawnScreen[];
  by: { madeBy?: string; madeFor?: string; note?: string };
}

/**
 * A screen's drawing stamp (US-63, AB-188.1): made only from its saved versions and the version in use, never from its
 * name, its order, its "not named yet" mark or its "last edited" mark. So a rename of the screen, or another screen
 * added or deleted around it, leaves it as it was, while a new drawing or a new pick changes it.
 */
function drawingStampOf(bp: BoardPaths, sketch: string, screen: SketchScreen): string {
  const dir = screenDir(bp, sketch, screen.id);
  const h = createHash('sha1').update(`chosen:${screen.chosen ?? '-'}\n`);
  for (const v of folders(dir)) h.update(`${v}:${stampOfFolder(path.join(dir, v)) ?? '-'}\n`);
  return h.digest('hex').slice(0, 16);
}

/** Each screen's drawing stamp, by id, when a message is sent. Reading writes nothing. */
export function screenStampsOf(bp: BoardPaths, sketch: string): Record<string, string | null> {
  const s = readSketch(bp, sketch);
  return Object.fromEntries((s?.screens ?? []).map((x) => [x.id, drawingStampOf(bp, sketch, x)]));
}

/** The screens just drawn, sorted for the save at the end (AB-188.1), by the index of each in the drawn list. */
export interface DrawnSort {
  /** Unchanged: saved by themselves, under the newest stamp. */
  unchanged: number[];
  /** A new drawing or a new pick elsewhere, or a new screen whose name was taken meanwhile: kept for "Save them anyway". */
  changed: { at: number; name: string }[];
  /** Deleted while drawn: dropped, with their reason. */
  deleted: { at: number; name: string }[];
}

/**
 * Sorts the screens of `drawn` against `seen`, each one on its own (AB-188.1). A renamed sketch, an empty screen added,
 * another screen changed or deleted, or the drawn screen renamed, is no change to it. Null when the sketch itself is
 * gone. Reading writes nothing.
 */
export function sortDrawnScreens(bp: BoardPaths, sketch: string, seen: Record<string, string | null>, drawn: { id?: string; name: string }[]): DrawnSort | null {
  const now = readSketch(bp, sketch);
  if (!now) return null;
  const out: DrawnSort = { unchanged: [], changed: [], deleted: [] };
  drawn.forEach((d, at) => {
    if (d.id && d.id in seen) {
      const s = now.screens.find((x) => x.id === d.id);
      if (!s) out.deleted.push({ at, name: d.name });
      else if (drawingStampOf(bp, sketch, s) !== seen[d.id]) out.changed.push({ at, name: s.name });
      else out.unchanged.push(at);
    } else if (!d.id && now.screens.some((x) => !(x.id in seen) && screenNameKey(x.name) === screenNameKey(d.name))) out.changed.push({ at, name: d.name });
    else out.unchanged.push(at);
  });
  return out;
}

const newUnsavedId = () => `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Keeps drawings that could not be saved, with the chat on this computer. */
export function keepUnsaved(bp: BoardPaths, owner: ChatOwner, work: Omit<UnsavedWork, 'id' | 'at'>, changed: string[]): UnsavedMark {
  const id = newUnsavedId();
  const kept: UnsavedWork = { ...work, id, at: new Date().toISOString() };
  writeShared(ownerChatUnsavedFile(bp, owner, id), `${JSON.stringify(kept)}\n`);
  return { id, screens: changed };
}

/** Kept drawings, or null when they are not here (saved already, or never kept). */
export function readUnsaved(bp: BoardPaths, owner: ChatOwner, id: string): UnsavedWork | null {
  let file: string;
  try {
    file = ownerChatUnsavedFile(bp, owner, checkedStudioId(id));
  } catch {
    return null;
  }
  if (!fs.existsSync(file)) return null;
  try {
    const w = JSON.parse(fs.readFileSync(file, 'utf8')) as UnsavedWork;
    return isPlain(w) && w.id === id && Array.isArray(w.screens) && (w.kind === 'variants' || w.kind === 'screens') ? w : null;
  } catch {
    return null;
  }
}

/** Lets go of kept drawings once they are saved. */
export function dropUnsaved(bp: BoardPaths, owner: ChatOwner, id: string): void {
  fs.rmSync(ownerChatUnsavedFile(bp, owner, id), { force: true });
}
