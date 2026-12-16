import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { PanelLeftOpen } from 'lucide-react';
import { CHAT_MIN, CHAT_STEP, CHAT_WIDTH, chatMaxWidth, clampChatWidth, readChatLayout, saveChatLayout, type ChatLayout } from '../../lib/studio-chat-size';

/* ── The chat's size beside a sketch (US-64, AB-189.1) ──
   The line between the chat and the screen moves with the mouse or the arrow keys, between the smallest and the
   largest width; a double click puts it back to the default. The width shows live while dragging and is saved when the
   drag ends. The chat can be hidden: the screen then takes the whole width, and a small Show chat button, first in the
   row of screen tabs, brings it back at the width it had. On a phone none of this shows: the chat and the screen stay
   one under the other. */

/** The phone width the board's own layout uses (app.css). */
export const PHONE = '(max-width: 760px)';

/** True on a phone-wide window, followed as the window changes. */
export function usePhone(): boolean {
  const query = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE).matches;
  const [phone, setPhone] = useState(query);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const m = window.matchMedia(PHONE);
    const changed = () => setPhone(m.matches);
    m.addEventListener?.('change', changed);
    return () => m.removeEventListener?.('change', changed);
  }, []);
  return phone;
}

/** The chat's width and whether it is hidden, read from this browser once and saved on each choice. */
export function useChatLayout(): {
  layout: ChatLayout;
  /** The width while dragging: shown, not saved. */
  preview(width: number): void;
  /** The width chosen: shown and saved. */
  resize(width: number): void;
  hide(hidden: boolean): void;
} {
  const [layout, setLayout] = useState<ChatLayout>(readChatLayout);
  const preview = useCallback((width: number) => setLayout((l) => (l.width === width ? l : { ...l, width })), []);
  const resize = useCallback((width: number) => {
    // The line shows only while the chat does.
    setLayout({ width, hidden: false });
    saveChatLayout({ width, hidden: false });
  }, []);
  const hide = useCallback((hidden: boolean) => {
    setLayout((l) => {
      saveChatLayout({ ...l, hidden });
      return { ...l, hidden };
    });
  }, []);
  return { layout, preview, resize, hide };
}

/** The line between the chat and the screen. */
export function ChatResizer({ width, area, onPreview, onResize }: { width: number; area: RefObject<HTMLElement | null>; onPreview: (w: number) => void; onResize: (w: number) => void }) {
  const drag = useRef<{ x: number; from: number; now: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const room = () => area.current?.getBoundingClientRect?.().width ?? 0;
  const max = chatMaxWidth(room());

  // While dragging, the page shows the resize cursor everywhere and the drawings do not catch the mouse.
  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add('ws-resizing');
    return () => document.body.classList.remove('ws-resizing');
  }, [dragging]);

  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // No text selection while dragging; that also keeps the focus away, so the line takes it here for the arrow keys.
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, from: width, now: width };
    setDragging(true);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    d.now = clampChatWidth(d.from + e.clientX - d.x, room());
    onPreview(d.now);
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(false);
    onResize(d.now);
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const to =
      e.key === 'ArrowLeft' ? width - CHAT_STEP : e.key === 'ArrowRight' ? width + CHAT_STEP : e.key === 'Home' ? CHAT_MIN : e.key === 'End' ? max : null;
    if (to === null) return;
    e.preventDefault();
    onResize(clampChatWidth(to, room()));
  };

  return (
    <div
      className={`ws-sep${dragging ? ' on' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="Chat width"
      title="Drag to resize the chat · double click for the default width"
      aria-valuenow={width}
      aria-valuemin={CHAT_MIN}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={keys}
      onDoubleClick={() => onResize(clampChatWidth(CHAT_WIDTH, room()))}
    />
  );
}

/** Shows the hidden chat again; a dot says the AI Designer finished or needs you while it was hidden. */
export function ShowChatButton({ dot, onShow }: { dot: boolean; onShow: () => void }) {
  return (
    <button type="button" className="ws-show" onClick={onShow} aria-label={dot ? 'Show chat, the AI Designer has news' : 'Show chat'} title="Show chat">
      <PanelLeftOpen size={16} aria-hidden />
      {dot && <span className="ws-show-dot" aria-hidden />}
    </button>
  );
}
