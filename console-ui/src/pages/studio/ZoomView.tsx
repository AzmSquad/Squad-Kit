import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useRevealed } from '../../lib/studio-reveal';
import { fitLevel, frameSize, zoomIn, zoomKey, zoomLevel, zoomOut, zoomText, type Zoom, type ZoomKey } from '../../lib/studio-zoom';
import { staysPut } from '../../lib/studio';

/* ── A screen, zoomed (US-65, AB-190.1) ──
   The screen's drawing is laid out at its frame's real size in the same sealed frame as before (no scripts, no
   network), then scaled: to Fit, the whole screen in the space there is, or to the level picked. The area scrolls both
   ways, so every part of a zoomed screen can be reached. The bar is −, the level, +, Fit and 100%. ⌘+, ⌘− and ⌘0 are
   caught before the browser zooms the whole board, but not while a text box such as the chat has focus; a click inside
   the drawing gives the keys back to the board at once. The zoom starts at Fit again for another screen or frame, and
   is never saved (AB-127.1). The bar and the keys are in Full screen only (FullScreen.tsx); the sketch page shows the
   same view at Fit, with neither. */

export interface ZoomState {
  /** Fit, or the level picked. */
  zoom: Zoom;
  /** The scale the drawing shows at now. */
  level: number;
  /** The view measured its space: Fit's own level. */
  setFit(level: number): void;
  act(k: ZoomKey | 'real'): void;
}

/** The zoom of one view: back to Fit whenever `reset` (the screen and frame shown) changes. */
export function useZoom(reset: string): ZoomState {
  const [state, setState] = useState<{ at: string; zoom: Zoom }>({ at: reset, zoom: 'fit' });
  const [fit, setFitNow] = useState(1);
  const fitNow = useRef(fit);
  fitNow.current = fit;
  // Another screen or frame: Fit again, also when coming back to the one zoomed before.
  if (state.at !== reset) setState({ at: reset, zoom: 'fit' });
  const zoom = state.at === reset ? state.zoom : 'fit';
  const setFit = useCallback((level: number) => setFitNow((f) => (Math.abs(f - level) < 0.0005 ? f : level)), []);
  const act = useCallback(
    (k: ZoomKey | 'real') =>
      setState((s) => {
        const level = zoomLevel(s.at === reset ? s.zoom : 'fit', fitNow.current);
        const next: Zoom = k === 'fit' ? 'fit' : k === 'real' ? 1 : k === 'in' ? zoomIn(level) : zoomOut(level);
        return { at: reset, zoom: next };
      }),
    [reset],
  );
  return { zoom, level: zoomLevel(zoom, fit), setFit, act };
}

/**
 * ⌘/Ctrl +, − and 0 zoom the screen, caught before the browser zooms the board. Off while `on` is false; a text box
 * with the focus keeps them.
 */
export function useZoomKeys(on: boolean, act: (k: ZoomKey) => void): void {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      const k = zoomKey(e);
      if (!k) return;
      e.preventDefault();
      e.stopPropagation();
      act(k);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [on, act]);
}

/** −, the level, +, Fit and 100%. */
export function ZoomBar({ zoom }: { zoom: ZoomState }) {
  const { level } = zoom;
  const fit = zoom.zoom === 'fit';
  const real = zoom.zoom === 1;
  return (
    <div className="zv-bar" role="group" aria-label="Zoom">
      <button type="button" className="zv-step" aria-label="Zoom out" title="Zoom out (⌘−)" disabled={level <= 0.25 + 0.001} onClick={() => zoom.act('out')}>
        <Minus size={14} aria-hidden />
      </button>
      <span className="zv-level" role="status" aria-label={`Zoom ${zoomText(level)}${fit ? ', Fit' : ''}`}>
        {zoomText(level)}
      </span>
      <button type="button" className="zv-step" aria-label="Zoom in" title="Zoom in (⌘+)" disabled={level >= 4 - 0.001} onClick={() => zoom.act('in')}>
        <Plus size={14} aria-hidden />
      </button>
      <button type="button" className={`zv-fit${fit ? ' on' : ''}`} aria-pressed={fit} title="Show the whole screen (⌘0)" onClick={() => zoom.act('fit')}>
        Fit
      </button>
      <button type="button" className={`zv-fit${real ? ' on' : ''}`} aria-pressed={real} title="Real size" onClick={() => zoom.act('real')}>
        100%
      </button>
    </div>
  );
}

/** The screen at its frame's real size, scaled to the zoom, in an area that scrolls both ways. */
export function ZoomView({ html: given, frame, title, zoom }: { html: string; frame: string; title: string; zoom: ZoomState }) {
  const html = useRevealed(given);
  const size = frameSize(frame);
  const area = useRef<HTMLDivElement | null>(null);
  const watch = useRef<ResizeObserver | null>(null);
  const { setFit } = zoom;
  const measure = useCallback(
    (el: HTMLDivElement | null) => {
      area.current = el;
      watch.current?.disconnect();
      watch.current = null;
      if (!el) return;
      const set = () => {
        const pad = 48;
        setFit(fitLevel(frame, { width: el.clientWidth - pad, height: el.clientHeight - pad }));
      };
      set();
      if (typeof ResizeObserver === 'undefined') return;
      watch.current = new ResizeObserver(set);
      watch.current.observe(el);
    },
    [frame, setFit],
  );

  // A click inside the drawing moves the focus into its frame, where the board no longer hears ⌘+: take it back.
  useEffect(() => {
    const back = () =>
      setTimeout(() => {
        const el = area.current;
        const now = document.activeElement;
        if (el && now && now.tagName === 'IFRAME' && el.contains(now)) el.focus({ preventScroll: true });
      }, 0);
    window.addEventListener('blur', back);
    return () => window.removeEventListener('blur', back);
  }, []);

  const s = zoom.level;
  return (
    <div className={`zv ${frame}`} ref={measure} tabIndex={-1} data-zoom={zoom.zoom === 'fit' ? 'fit' : String(zoom.zoom)}>
      <div className="zv-page" style={{ width: `${Math.round(size.width * s)}px`, height: `${Math.round(size.height * s)}px` }}>
        <iframe
          className={`ws-frame zv-frame ${frame}`}
          title={title}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={staysPut(html)}
          style={{ width: `${size.width}px`, height: `${size.height}px`, transform: `scale(${s})` }}
        />
      </div>
    </div>
  );
}
