import fs from 'node:fs';
import type { BoardPaths } from './store.js';
import { checkedStudioId, screenDir, screenFile, screenThumbnailsDir, sketchFile } from './studio-paths.js';
import { dumpYaml, versionsIn, writeShared } from './studio-files.js';
import { readSketch, readSketchFile, type Sketch } from './studio-read.js';
import { changeStudioItem, existingScreen, markNow, writeMarked, type EditBy } from './studio-write.js';

/**
 * Picking the variant a screen uses ("Use this one", the only pick since US-61) and deleting a screen. Part of the
 * Studio store: studio.ts gives these out again. Both run under the sketch's lock and stamp check (AB-129.1): a stale
 * stamp is refused with "Changed elsewhere, reload" and writes nothing. No screen is locked (AB-186.1): a screen
 * approved before US-61 is picked or deleted like any other, and its next change saves it as a plain pick.
 */

/** Marks one saved variant of a screen as the chosen one. The others stay, pickable later. The screen file gets the mark. */
export function pickVariant(bp: BoardPaths, sketch: string, screen: string, version: number, stamp: string, who: EditBy = {}): Sketch {
  checkedStudioId(sketch);
  return changeStudioItem(bp, { kind: 'sketch', id: sketch }, stamp, () => {
    const before = existingScreen(bp, sketch, screen);
    if (!versionsIn(screenDir(bp, sketch, screen)).includes(version)) throw new Error(`The screen "${screen}" has no variant ${version}.`);
    writeMarked(screenFile(bp, sketch, screen), before, { ...before, chosen: version }, who);
    return readSketch(bp, sketch)!;
  });
}

/**
 * Deletes one screen of a sketch and every variant of it for good, with this computer's thumbnails for it. The sketch
 * file keeps the mark of the delete, since the screen's own files are gone (AB-131.1).
 */
export function deleteScreen(bp: BoardPaths, sketch: string, screen: string, stamp: string, who: EditBy = {}): Sketch {
  checkedStudioId(sketch);
  return changeStudioItem(bp, { kind: 'sketch', id: sketch }, stamp, () => {
    existingScreen(bp, sketch, screen);
    fs.rmSync(screenDir(bp, sketch, screen), { recursive: true, force: true });
    fs.rmSync(screenThumbnailsDir(bp, sketch, screen), { recursive: true, force: true });
    writeShared(sketchFile(bp, sketch), dumpYaml({ ...readSketchFile(sketchFile(bp, sketch)), edited: markNow(who) }));
    return readSketch(bp, sketch)!;
  });
}
