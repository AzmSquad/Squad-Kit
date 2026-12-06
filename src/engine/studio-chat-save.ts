import type { BoardPaths } from '../board/store.js';
import { StudioChangedElsewhere, newAskId, saveAskVariants, saveDrawnScreens, studioStamp, type AskScreen, type ChatOwner, type ChatReplyKind, type DrawnScreen, type StudioChatMessage, type UnsavedMark } from '../board/studio.js';
import { StudioNotFound } from '../board/studio-actions.js';
import { updateChat } from '../board/studio-chats.js';
import { holdStudio } from '../board/studio-lock.js';
import { dropUnsaved, keepUnsaved, readUnsaved, sortDrawnScreens, type UnsavedWork } from '../board/studio-unsaved.js';
import { draftKey, type ChatDraft } from './studio-chat-progress.js';
import type { CHAT_WORDS } from './studio-chat-words.js';

/**
 * The one save at the end of a chat message (US-57, AB-182.1). It goes with the stamp read when the message was sent
 * (AB-129.1). When that stamp is old, each screen just drawn is judged on its own, on its drawings and its pick only
 * (US-63, AB-188.1): unchanged (the sketch was renamed, an empty screen added, another screen changed or deleted, the
 * screen itself renamed), its drawing is saved under the newest stamp, under the Studio lock, with no button and no
 * message. Changed (a new drawing or a new pick elsewhere), its drawing is kept with the chat on this computer and the
 * reply says "Not saved"; "Save them anyway" then saves it as a new version on top, so the other version stays in the
 * history (AB-128.2), adds its line to the chat after the save (AB-143.1), and lets go of the kept drawings. Deleted,
 * its drawing is dropped and the reply says why, with no button. One message can save some screens and keep others.
 */

/** What the save at the end did: what it saved (null when nothing), what it kept "Not saved", what it dropped. */
export interface SaveOutcome<T> {
  saved: T | null;
  kept?: UnsavedMark;
  /** The names of the screens kept, changed elsewhere. */
  changed: string[];
  /** The names of the screens dropped, deleted while they were drawn. */
  deleted: string[];
}

/** The turn as the save needs it: whose chat, the stamp read, and each screen's own stamp when it was sent. */
export interface SavingTurn {
  owner: ChatOwner;
  chat: string;
  stamp: string | null;
  seen?: Record<string, string | null>;
}

export function saveOrKeep<S extends AskScreen | DrawnScreen, T>(
  bp: BoardPaths,
  turn: SavingTurn,
  work: Omit<UnsavedWork, 'id' | 'at' | 'chat' | 'screens'> & { screens: S[] },
  save: (stamp: string, screens: S[]) => T,
): SaveOutcome<T> {
  try {
    return { saved: save(turn.stamp ?? '', work.screens), changed: [], deleted: [] };
  } catch (err) {
    if (!(err instanceof StudioChangedElsewhere) || !turn.seen) throw err;
  }
  // Under the Studio lock, so nothing changes between the check and the second save.
  return holdStudio(bp, () => {
    const sorted = sortDrawnScreens(bp, work.sketch, turn.seen!, work.screens);
    if (!sorted) throw new StudioChangedElsewhere();
    const ok = sorted.unchanged.map((i) => work.screens[i]!);
    const saved = ok.length ? save(studioStamp(bp, { kind: 'sketch', id: work.sketch }) ?? '', ok) : null;
    const changed = sorted.changed.map((c) => c.name);
    const keep = sorted.changed.map((c) => work.screens[c.at]!) as AskScreen[] | DrawnScreen[];
    const kept = keep.length ? keepUnsaved(bp, turn.owner, { ...work, screens: keep, chat: turn.chat }, changed) : undefined;
    return { saved, ...(kept ? { kept } : {}), changed, deleted: sorted.deleted.map((d) => d.name) };
  });
}

/**
 * What a reply says after the save about the screens it could not save (AB-188.1): "Not saved" for the ones changed
 * elsewhere, with "Save them anyway", and a plain line for each one deleted while it was drawn. Its kind is "not-saved"
 * while drawings wait for the button; else, when nothing saved, "failed".
 */
export function leftOver(W: (typeof CHAT_WORDS)[keyof typeof CHAT_WORDS], out: SaveOutcome<unknown>): { lines: string[]; kind?: ChatReplyKind; unsaved?: UnsavedMark } {
  const lines = [...(out.kept ? [W.notSaved(out.changed)] : []), ...out.deleted.map((d) => W.deletedWhileDrawn(d))];
  const kind: ChatReplyKind | undefined = out.kept ? 'not-saved' : out.saved === null ? 'failed' : undefined;
  return { lines, ...(kind ? { kind } : {}), ...(out.kept ? { unsaved: out.kept } : {}) };
}

/** The kept drawings as the page shows them: one done frame per variant or screen, marked "Not saved" there. */
export function unsavedDrafts(w: UnsavedWork): ChatDraft[] {
  if (w.kind === 'variants')
    return (w.screens as AskScreen[]).flatMap((s) =>
      s.variants.map((v) => ({ key: draftKey({ ...(s.id ? { screen: s.id } : {}), name: s.name }, v.letter), ...(s.id ? { screen: s.id } : {}), name: s.name, letter: v.letter, variantName: v.name, state: 'done' as const, pages: v.frames })),
    );
  return (w.screens as DrawnScreen[]).map((s) => ({ key: draftKey({ ...(s.id ? { screen: s.id } : {}), name: s.name }), ...(s.id ? { screen: s.id, redraw: true } : {}), name: s.name, state: 'done' as const, pages: s.frames }));
}

/** The words of the line "Save them anyway" adds: "You saved them anyway: Form A v4 · Form B v5". */
export function savedAnywayWords(rows: { name?: string; screen: string; version: number; letter?: string }[]): string {
  return `You saved them anyway: ${rows.map((r) => `${r.name ?? r.screen}${r.letter ? ` ${r.letter}` : ''} v${r.version}`).join(' · ')}`;
}

/**
 * "Save them anyway": the kept drawings saved as a new version on top, with the stamp the page read, marked as the AI
 * Designer's work for the person who asked (AB-131.1). After the save, the reply says what was saved, the line goes at
 * the end of the chat, and the kept drawings go. A stale stamp is refused, and nothing changes.
 */
export function saveUnsaved(bp: BoardPaths, owner: ChatOwner, chat: string, id: string, stamp?: string): StudioChatMessage {
  const w = readUnsaved(bp, owner, id);
  if (!w || w.chat !== chat || owner.kind !== 'sketch' || w.sketch !== owner.id) throw new StudioNotFound('These drawings are not kept here any more: they may be saved already.');
  const use = stamp || (studioStamp(bp, { kind: 'sketch', id: w.sketch }) ?? '');
  const result = w.kind === 'variants' ? saveAskVariants(bp, w.sketch, w.ask ?? { id: newAskId() }, w.screens as AskScreen[], use, w.by) : saveDrawnScreens(bp, w.sketch, w.screens as DrawnScreen[], use, w.by);
  const nameOf = (screen: string) => result.sketch.screens.find((x) => x.id === screen)?.name ?? screen;
  const rows = result.saved.map((s) => ({ screen: s.screen, name: nameOf(s.screen), version: s.version, ...('letter' in s && typeof s.letter === 'string' ? { letter: s.letter } : {}) }));
  const at = new Date().toISOString();
  const line: StudioChatMessage = { role: 'action', text: savedAnywayWords(rows), at, savedAnyway: { saved: rows.map(({ screen, name, version }) => ({ screen, name, version })), at } };
  updateChat(bp, owner, chat, (c) => {
    for (const m of c.messages) {
      if (m.unsaved?.id !== id) continue;
      delete m.unsaved;
      m.kind = 'changed';
      // Added to what the reply already saved by itself (US-63): one message can save some screens and keep others.
      m.saved = [...(m.saved ?? []), ...rows.map(({ screen, name, version }) => ({ screen, name, version }))];
    }
    c.messages.push(line);
  });
  dropUnsaved(bp, owner, id);
  return line;
}
