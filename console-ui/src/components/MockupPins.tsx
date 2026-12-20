import { useEffect, useRef, useState, type RefObject } from 'react';
import { MessageSquarePlus, X } from 'lucide-react';
import type { MockupPin, PlanComment, Ticket } from '../api/types';
import { typedDir } from '../lib/lang';
import type { Review } from './PlanReview';
import { Written } from './ui';

/*
 * Pins on the design's mockup (BUG-4.1). A pin is a plan comment on the part "mockup", so it is a draft until Send back
 * and goes with the other comments at once; the ones sent last time stay on the new mockup, grey and marked "sent",
 * until the design is approved. The mockup page is sealed: its own small script (MOCKUP_PINS, server api/mockup.ts)
 * reports the place clicked and draws the pins it is given. Everything it says is checked here and on the server.
 */

export type Pinned = PlanComment & { pin: MockupPin };

export const isPin = (c: PlanComment): c is Pinned => c.part === 'mockup' && Boolean(c.pin);

/** What the mockup, the full-size viewer and the note list share. */
export interface PinsCtl {
  /** Comment is offered: the design waits for review. */
  canComment: boolean;
  commenting: boolean;
  setCommenting(on: boolean): void;
  /** Pins not sent yet, numbered in order after the pins sent last time: 3, 4 when pins 1 and 2 were sent. */
  drafts: Pinned[];
  /** The pins sent last time, shown again on the new mockup. */
  sent: Pinned[];
  /** Sent pins whose element the new mockup no longer has. */
  missing: number[];
  setMissing(ns: number[]): void;
  /** The pin just added, whose note box takes the focus. */
  fresh: number | null;
  add(pin: Omit<MockupPin, 'n'>): void;
  setNote(n: number, text: string): void;
  remove(n: number): void;
}

/** Numbers the pins in order after `from`, the last number sent, so a new pin never shares a number with a grey sent one. */
const renumber = (cs: PlanComment[], from: number): PlanComment[] => {
  let k = from;
  return cs.map((c) => (isPin(c) ? { ...c, pin: { ...c.pin, n: ++k } } : c));
};

export function usePins(t: Ticket, review?: Review): PinsCtl {
  const [commenting, setCommenting] = useState(false);
  const [missing, setMissing] = useState<number[]>([]);
  const [fresh, setFresh] = useState<number | null>(null);
  const canComment = Boolean(review && t.waiting?.kind === 'plan');
  const drafts = (review?.comments ?? []).filter(isPin);
  const sent = (t.planReview?.sent ?? []).filter(isPin);
  const after = sent.reduce((most, c) => Math.max(most, c.pin.n), 0);
  return {
    canComment,
    commenting: canComment && commenting,
    setCommenting,
    drafts,
    sent,
    missing,
    setMissing: (ns) => setMissing((was) => (was.join() === ns.join() ? was : ns)),
    fresh,
    add: (pin) => {
      if (!review) return;
      setFresh(after + drafts.length + 1);
      review.update((cs) => renumber([...cs, { part: 'mockup', text: '', pin: { ...pin, n: 0 } }], after));
    },
    setNote: (n, text) => review?.update((cs) => cs.map((c) => (isPin(c) && c.pin.n === n ? { ...c, text } : c))),
    remove: (n) => review?.update((cs) => renumber(cs.filter((c) => !(isPin(c) && c.pin.n === n)), after)),
  };
}

const percent = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
const short = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined);

/** A pin as the sealed page reported it, or null when any part is wrong. The server checks it again on Send back. */
export function pinFromPage(d: unknown): Omit<MockupPin, 'n'> | null {
  if (!d || typeof d !== 'object') return null;
  const m = d as Record<string, unknown>;
  const el = m.el as Record<string, unknown> | null;
  if (!percent(m.x) || !percent(m.y) || !percent(m.dx) || !percent(m.dy) || !el || typeof el !== 'object') return null;
  const tag = short(el.tag, 31);
  if (!tag || !/^[a-z][a-z0-9-]*$/.test(tag)) return null;
  const pick = { text: short(el.text, 80), role: short(el.role, 31), area: short(el.area, 60), id: short(el.id, 100), path: short(el.path, 400) };
  const out: MockupPin['el'] = { tag };
  for (const [k, v] of Object.entries(pick)) if (v) out[k as keyof typeof pick] = v;
  return { x: m.x as number, y: m.y as number, dx: m.dx as number, dy: m.dy as number, el: out };
}

/** What the page is told: comment mode, and each pin's place and element. Never the notes: the page needs only numbers. */
function framePins(p: PinsCtl) {
  const strip = (c: Pinned, sent: boolean) => ({ n: c.pin.n, x: c.pin.x, y: c.pin.y, dx: c.pin.dx, dy: c.pin.dy, el: c.pin.el, sent });
  return { squadKit: 'mockup-pins', comment: p.commenting, pins: [...p.sent.map((c) => strip(c, true)), ...p.drafts.map((c) => strip(c, false))] };
}

/** Talks with the mockup's own pin script in this one frame: tells it the pins, hears the places clicked. */
export function useFramePins(frame: RefObject<HTMLIFrameElement | null>, pins?: PinsCtl): void {
  const latest = useRef(pins);
  latest.current = pins;
  const said = pins ? JSON.stringify(framePins(pins)) : '';
  useEffect(() => {
    if (!said) return;
    const tell = () => frame.current?.contentWindow?.postMessage(JSON.parse(said), '*');
    tell();
    const onMessage = (e: MessageEvent) => {
      const p = latest.current;
      if (!p || e.source !== frame.current?.contentWindow) return;
      const d = e.data as { squadKit?: unknown; missing?: unknown } | null;
      if (d?.squadKit === 'mockup-ready') tell();
      else if (d?.squadKit === 'mockup-pin' && p.commenting) {
        const pin = pinFromPage(d);
        if (pin) p.add(pin);
      } else if (d?.squadKit === 'mockup-found' && Array.isArray(d.missing)) {
        p.setMissing(d.missing.filter((n): n is number => Number.isInteger(n) && p.sent.some((c) => c.pin.n === n)));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frame, said]);
}

/** The Comment button above the mockup, in the Plan tab and in the full-size viewer. */
export function CommentButton({ pins }: { pins: PinsCtl }) {
  if (!pins.canComment) return null;
  return (
    <button className={`btn sm ${pins.commenting ? 'pri' : ''}`} aria-pressed={pins.commenting} onClick={() => pins.setCommenting(!pins.commenting)} title="Click places on the mockup to pin numbered notes">
      <MessageSquarePlus size={12} /> {pins.commenting ? 'Commenting' : 'Comment'}
    </button>
  );
}

export const pinHint = (pins?: PinsCtl) => (pins?.commenting ? 'Click a place on the mockup to pin a note there' : undefined);

/** Each pin's note box, and the pins sent last time with their notes. */
export function PinNotes({ pins }: { pins: PinsCtl }) {
  if (!pins.drafts.length && !pins.sent.length) return null;
  return (
    <div className="pinnotes">
      {pins.drafts.map((c) => (
        <div className="pinnote" key={`d${c.pin.n}`}>
          <span className="pinnum" aria-hidden="true">{c.pin.n}</span>
          <input
            className="input"
            autoFocus={pins.fresh === c.pin.n}
            aria-label={`Note for pin ${c.pin.n}`}
            placeholder={`Note for pin ${c.pin.n}${c.pin.el.text ? `, on “${c.pin.el.text}”` : ''}`}
            dir={typedDir(c.text)}
            value={c.text}
            onChange={(e) => pins.setNote(c.pin.n, e.target.value)}
          />
          <button className="iconbtn" aria-label={`Remove pin ${c.pin.n}`} title="Remove this pin" onClick={() => pins.remove(c.pin.n)}>
            <X size={13} />
          </button>
        </div>
      ))}
      {pins.sent.length > 0 && <div className="pinsenthead">Sent last time</div>}
      {pins.sent.map((c) => (
        <div className="pinnote sent" key={`s${c.pin.n}`}>
          <span className="pinnum" aria-hidden="true">{c.pin.n}</span>
          <span className="pinsent">sent</span>
          <Written className="pintext" text={c.text} />
          {pins.missing.includes(c.pin.n) && <span className="pinlost">not found on the new mockup</span>}
        </div>
      ))}
    </div>
  );
}
