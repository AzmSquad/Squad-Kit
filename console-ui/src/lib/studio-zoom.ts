import { VIEW_SIZES } from './studio';

/* ── Zooming a screen's drawing (US-65, AB-190.1) ──
   A screen is always laid out at its frame's real size (1280 × 800 for Desktop) and then scaled, as the option cards
   already are (AB-171.1): so "100%" is the real size and "Fit" is the whole screen in the space there is. The zoom goes
   by fixed steps from 25% to 400%; + and − go to the next step from any level, Fit too. ⌘+, ⌘− and ⌘0 (Ctrl on other
   computers) zoom the screen and not the board, but never while a text box such as the chat has focus. The zoom lives
   only in the open page: nothing is saved (AB-127.1). */

/** The zoom steps, as scales: 25% to 400%. */
export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4] as const;
export const ZOOM_MIN = ZOOM_STEPS[0];
export const ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1]!;

/** Fit, or a level picked with the buttons or the keys. */
export type Zoom = 'fit' | number;

/** The frame's real size, Desktop when it is unknown. */
export function frameSize(frame: string): { width: number; height: number } {
  return VIEW_SIZES[frame] ?? VIEW_SIZES.desktop!;
}

/**
 * The Fit level: the whole frame inside the space, never above its real size (100%) and never below a tenth. A space
 * not measured yet (0 wide) fits at 100%.
 */
export function fitLevel(frame: string, space: { width: number; height: number }): number {
  const size = frameSize(frame);
  if (!(space.width > 0) || !(space.height > 0)) return 1;
  const s = Math.min(1, space.width / size.width, space.height / size.height);
  return Math.max(0.1, Math.floor(s * 1000) / 1000);
}

/** The next step above the level, or the largest; a level a hair under a step counts as on it. */
export function zoomIn(level: number): number {
  return ZOOM_STEPS.find((s) => s > level + 0.001) ?? ZOOM_MAX;
}

/** The next step below the level, or the smallest. */
export function zoomOut(level: number): number {
  return [...ZOOM_STEPS].reverse().find((s) => s < level - 0.001) ?? ZOOM_MIN;
}

/** The level as people read it: "150%". */
export function zoomText(level: number): string {
  return `${Math.round(level * 100)}%`;
}

/** The level shown for a zoom: Fit's own level once measured. */
export function zoomLevel(zoom: Zoom, fit: number): number {
  return zoom === 'fit' ? fit : zoom;
}

/** What a key press asks of the zoom. */
export type ZoomKey = 'in' | 'out' | 'fit';

interface KeyLike {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey?: boolean;
  target?: EventTarget | null;
}

/** A text box: typing there keeps ⌘+, ⌘− and ⌘0 for the browser. */
export function inTextBox(target: EventTarget | null | undefined): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean; type?: string } | null | undefined;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !/^(button|submit|reset|checkbox|radio|range|color|file|image)$/i.test(el.type ?? 'text');
  return el.isContentEditable === true;
}

/** ⌘/Ctrl +, − or 0 outside a text box: what it asks of the zoom; anything else is left alone. */
export function zoomKey(e: KeyLike): ZoomKey | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  if (inTextBox(e.target)) return null;
  const k = e.key;
  const c = e.code ?? '';
  if (k === '+' || k === '=' || c === 'NumpadAdd' || c === 'Equal') return 'in';
  if (k === '-' || k === '_' || c === 'NumpadSubtract' || c === 'Minus') return 'out';
  if (k === '0' || c === 'Digit0' || c === 'Numpad0') return 'fit';
  return null;
}
