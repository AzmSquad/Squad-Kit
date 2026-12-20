import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, X } from 'lucide-react';
import { askCards, frameLabel, frameName, type ScreenView } from '../../lib/studio';
import { ZoomBar, ZoomView, useZoom, useZoomKeys } from './ZoomView';

/* ── A screen alone on the whole monitor (US-65, AB-190.1) ──
   Full screen fills the monitor with the browser's own full screen, so its bars go too; where the browser refuses, it
   fills the window. One thin line on top holds the screen's name, Desktop / Mobile, the options A / B / C when the
   screen has them, the zoom bar (zoom is here only, not on the sketch page), and a close button. It opens on the option in use;
   another option is only looked at: there is no "Use this one" here, and nothing is saved (AB-186.1, AB-127.1). Esc or
   close goes back to the sketch page on the same screen, with the frame picked here. */

/** The Full screen button, at the end of the row with the frame switch. */
export function FullScreenButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="ws-full" title="Show this screen alone, on the whole monitor" onClick={onOpen}>
      <Maximize2 size={14} aria-hidden /> Full screen
    </button>
  );
}

export interface FullScreenProps {
  screen: ScreenView;
  frames: string[];
  /** The frame the sketch page shows: full screen opens on it. */
  frame: string;
  /** Closed, with the frame picked here. */
  onClose: (frame: string) => void;
}

export function FullScreen({ screen, frames, frame: start, onClose }: FullScreenProps) {
  const cards = askCards(screen);
  const [frame, setFrame] = useState(start);
  const [option, setOption] = useState<string | null>(() => cards?.find((c) => c.using)?.letter ?? null);
  const card = cards?.find((c) => c.letter === option) ?? null;
  const html = card ? card.html[frame] : screen.variants.find((v) => v.version === screen.chosen)?.html[frame];
  const zoom = useZoom(frame);
  useZoomKeys(html !== undefined, zoom.act);

  const box = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const last = useRef({ frame, onClose });
  last.current = { frame, onClose };
  const closed = useRef(false);

  useEffect(() => {
    const el = box.current;
    let entered = false;
    const close = () => {
      if (closed.current) return;
      closed.current = true;
      last.current.onClose(last.current.frame);
    };
    // The browser takes Esc to leave its full screen: leaving it closes this view too.
    const onChange = () => {
      if (el && document.fullscreenElement === el) entered = true;
      else if (entered && !document.fullscreenElement) close();
    };
    // First, before any other Esc on the page: it closes only this view.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    document.addEventListener('fullscreenchange', onChange);
    window.addEventListener('keydown', onKey, true);
    // The browser's own full screen hides its bars too; where it is refused (or missing), the window is filled.
    try {
      void el?.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => undefined);
    } catch {
      /* refused: the window is filled */
    }
    closeBtn.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('keydown', onKey, true);
      if (el && document.fullscreenElement === el) void document.exitFullscreen?.().catch(() => undefined);
    };
  }, []);

  const shut = () => {
    if (closed.current) return;
    closed.current = true;
    if (box.current && document.fullscreenElement === box.current) void document.exitFullscreen?.().catch(() => undefined);
    onClose(frame);
  };

  return createPortal(
    <div ref={box} className="zfs" role="dialog" aria-modal="true" aria-label={`${screen.name}, full screen`}>
      <div className="zfs-top">
        <strong className="zfs-name" dir="auto">
          {screen.name}
        </strong>
        {frames.length > 1 && (
          <div className="seg" role="tablist" aria-label="Frames">
            {frames.map((f) => (
              <button key={f} role="tab" aria-selected={f === frame} className={f === frame ? 'on' : ''} onClick={() => setFrame(f)}>
                {frameName(f)}
              </button>
            ))}
          </div>
        )}
        {cards && cards.length > 1 && (
          <div className="seg" role="tablist" aria-label="Options">
            {cards.map((c) => (
              <button
                key={c.letter}
                role="tab"
                aria-selected={c.letter === option}
                aria-label={`Option ${c.letter} · ${c.name}${c.using ? ', in use' : ''}`}
                title={`${c.name}${c.using ? ' (in use)' : ''}`}
                className={c.letter === option ? 'on' : ''}
                onClick={() => setOption(c.letter)}
              >
                {c.letter}
              </button>
            ))}
          </div>
        )}
        <span className="grow" />
        {html !== undefined && <ZoomBar zoom={zoom} />}
        <button ref={closeBtn} type="button" className="zfs-close" aria-label="Close full screen" title="Close (Esc)" onClick={shut}>
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="zfs-body">
        {html !== undefined ? (
          <ZoomView key={`${option ?? ''}:${frame}`} html={html} frame={frame} title={`${screen.name}${card ? `, option ${card.letter}` : ''}, ${frame}`} zoom={zoom} />
        ) : (
          <p className="zfs-empty">No {frameLabel(frame)} page in this drawing.</p>
        )}
      </div>
    </div>,
    document.body,
  );
}
