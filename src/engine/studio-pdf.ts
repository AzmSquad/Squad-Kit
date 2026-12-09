import type { ExportPage, ExportPlan } from '../board/studio.js';
import type { Browser } from '../modules/browser/types.js';
import { NO_BROWSER } from './browser-setup-words.js';
import { BrowserSession, ShotsUnavailable, prepareShots } from './shots.js';

/**
 * Export sketch to PDF (US-46, AB-171.1): the print part. From the export plan (board/studio-export.ts) it builds one
 * print document made for clients, and squad-kit's own browser prints it, in memory, to one PDF: nothing is saved on
 * disk and no project file changes.
 *
 * The document is written for a client: it uses their words ("Option B") and none of the Studio's own marks, so no
 * "Draft" and no "In use" anywhere. It goes straight to the screens (US-60: no cover): one page per screen and frame,
 * each with a thin strip naming the screen and the frame, and under it the screen drawn at its frame's real width,
 * sealed: no scripts and no network. Each page is as tall as its screen, so a long screen stays on one page. Names and
 * ideas use dir="auto" and fonts that show Arabic, so a right-to-left sketch reads as it does in the Studio.
 */

/** The size each frame is drawn at, as the Studio draws it: its real width, and the least height of one screen. */
export const FRAME_SIZES: Record<string, { width: number; height: number }> = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 820, height: 1180 },
  mobile: { width: 390, height: 844 },
};

export const frameSize = (frame: string) => FRAME_SIZES[frame] ?? FRAME_SIZES.desktop!;

/** "desktop" → "Desktop". */
export const frameWord = (frame: string) => (frame ? frame[0]!.toUpperCase() + frame.slice(1) : frame);

/** Chromium's tallest PDF page, in CSS pixels (200 inches): a taller screen is made smaller to fit, never cut. */
export const MAX_PAGE_PX = 19_000;
/** The thin strip over a screen: one line, or three with a variant's option and idea. */
const STRIP = 44;
const STRIP_OPTION = 82;

/** The same seal the Studio's frames use: the policy first, so a drawing reaches no network. */
const SEAL = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";

export function sealed(html: string): string {
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${SEAL}">${html.replace(/^\s*<!doctype[^>]*>/i, '')}`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Fonts that show Latin and Arabic letters on each system. */
const FONTS = `system-ui, -apple-system, "Segoe UI", "Noto Sans", "Noto Sans Arabic", "Geeza Pro", "Arial Unicode MS", Tahoma, Arial, sans-serif`;

/** "Option B: Split steps", or "Option B" with no name. */
export const optionTitle = (o: { letter: string; name: string }) => `Option ${o.letter}${o.name ? `: ${o.name}` : ''}`;

export interface PrintOptions {
  /** Stops the print when the person leaves. */
  signal?: AbortSignal;
}

function pageHtml(p: ExportPage, i: number, height: number): { css: string; html: string } {
  const { width } = frameSize(p.frame);
  const strip = p.option ? STRIP_OPTION : STRIP;
  const total = strip + height;
  // A screen taller than a PDF page can be is made smaller, all of it, so nothing is cut.
  const scale = Math.min(1, MAX_PAGE_PX / total);
  const w = Math.floor(width * scale);
  const h = Math.floor(total * scale);
  const name = `s${i}`;
  const option = p.option
    ? `<p class="opt" dir="auto">${esc(optionTitle(p.option))}</p>${p.option.idea ? `<p class="idea" dir="auto">${esc(p.option.idea)}</p>` : ''}`
    : '';
  const html = `<section class="pg" style="page: ${name}; width: ${w}px; height: ${h}px">
<div class="fit" style="width: ${width}px; height: ${total}px; zoom: ${scale}">
<div class="strip" style="height: ${strip}px"><p class="where"><span class="nm" dir="auto">${esc(p.screenName)}</span><span class="fr">${esc(frameWord(p.frame))}</span></p>${option}</div>
<iframe title="${esc(`${p.screenName}, ${frameWord(p.frame)}`)}" sandbox="" scrolling="no" width="${width}" height="${height}" srcdoc="${esc(sealed(p.html))}"></iframe>
</div>
</section>`;
  return { css: `@page ${name} { size: ${w}px ${h}px; margin: 0 }`, html };
}

/**
 * The print document: one page per screen and frame, the first screen on page 1, each page its own size. `heights` is
 * each page's screen at its full height, in the plan's page order.
 */
export function printDocument(plan: ExportPlan, heights: number[]): string {
  const pages = plan.pages.map((p, i) => pageHtml(p, i, Math.max(frameSize(p.frame).height, Math.ceil(heights[i] ?? 0))));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${SEAL}">
<title>${esc(plan.sketch.name)}</title>
<style>
${pages.map((p) => p.css).join('\n')}
* { box-sizing: border-box }
html, body { margin: 0; padding: 0; background: #fff; color: #1b1f1d; font-family: ${FONTS}; -webkit-print-color-adjust: exact; print-color-adjust: exact }
section { break-after: page; overflow: hidden; position: relative }
section:last-child { break-after: auto }
.pg .fit { display: flex; flex-direction: column }
.strip { flex: none; display: flex; flex-direction: column; justify-content: center; gap: 2px; padding: 0 18px; background: #f6f7f6; border-bottom: 1px solid #e3e7e4; overflow: hidden }
.strip p { margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.strip .where { display: flex; gap: 10px; align-items: baseline; font-size: 14px }
.strip .where .nm { font-weight: 650; overflow: hidden; text-overflow: ellipsis }
.strip .where .fr { flex: none; color: #6b746f; font-size: 13px }
.strip .opt { font-size: 13.5px; font-weight: 600; color: #1b1f1d }
.strip .idea { font-size: 12.5px; color: #59625d }
iframe { display: block; border: 0; flex: none }
</style></head>
<body>
${pages.map((p) => p.html).join('\n')}
</body></html>
`;
}

/** What the browser measures for each page of the plan, in the plan's page order. */
export function measureList(plan: ExportPlan): { html: string; width: number; height: number }[] {
  return plan.pages.map((p) => ({ html: sealed(p.html), ...frameSize(p.frame) }));
}

/**
 * Prints the plan to PDF bytes with squad-kit's own browser, in memory. Throws ShotsUnavailable with the person's words
 * when the browser cannot be set up or cannot print. `browser` stands in for squad-kit's browser in tests.
 */
export async function makeSketchPdf(plan: ExportPlan, o: PrintOptions & { browser?: () => Promise<Browser> } = {}): Promise<Buffer> {
  const session = o.browser ? null : new BrowserSession(o.signal ? { signal: o.signal } : {});
  try {
    if (!o.browser) await prepareShots(o.signal ? { signal: o.signal } : {});
    const browser = o.browser ? await o.browser() : await session!.browser();
    if (!browser.print) throw new ShotsUnavailable(NO_BROWSER, 'This browser module cannot print');
    try {
      const pdf = await browser.print({ measure: measureList(plan), document: (heights) => printDocument(plan, heights) });
      return Buffer.from(pdf);
    } catch (err) {
      if (err instanceof ShotsUnavailable) throw err;
      throw new ShotsUnavailable('squad-kit could not make the PDF. Try again.', (err as Error)?.message ?? String(err));
    }
  } finally {
    await session?.close();
  }
}
