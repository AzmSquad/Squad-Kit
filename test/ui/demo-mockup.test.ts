import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardPaths, readTicket } from '../../src/board/store.js';
import { seedDemoBoard } from '../../src/board/demo.js';

/**
 * The sample board's design with a picture (SK-157, BUG-5): its mockup is the whole page of that picture, nothing
 * missing, with only the new filter added and marked. The lists below are read off templates/demo/proof/sk139-before.png.
 */

/** The parts of a page this test reads: the root type check has no browser types. */
interface El {
  textContent: string;
  className: string;
  tagName: string;
  hidden: boolean;
  cells: Iterable<El>;
  parentElement: El;
  previousElementSibling: El;
  nextElementSibling: El;
  click(): void;
  querySelectorAll(css: string): Iterable<El>;
}
interface Page {
  querySelector(css: string): El | null;
  querySelectorAll(css: string): Iterable<El>;
}
interface Dom {
  window: { document: Page; close(): void };
}

const jsdom = fileURLToPath(new URL('../../console-ui/node_modules/jsdom/lib/api.js', import.meta.url));
const { JSDOM } = (await import(/* @vite-ignore */ jsdom)) as { JSDOM: new (html: string, opts?: object) => Dom };

const HEADER = ['Case portal', 'Cases', 'Hearings', 'Documents', 'Reports', 'Dark mode', 'SA', 'Sara Al-Harbi'];
const TILES = ['Open cases1,284', 'Hearings today36', 'Waiting for documents112', 'Closed this week214'];
const COLUMNS = ['Case number', 'Title', 'Court', 'Next hearing', 'Status'];
const ROWS = [
  '1446/2375 | Contract dispute, Al-Noor Trading | Riyadh Commercial | 03/11/2026 | Open',
  '1446/2376 | Lease termination, Building 14 | Jeddah General | 04/11/2026 | Open',
  '1446/2377 | Labor claim, unpaid wages | Riyadh Labor | 04/11/2026 | Waiting',
  '1446/2378 | Inheritance division | Dammam Personal | 05/11/2026 | Open',
  '1446/2379 | Vehicle damage claim | Riyadh General | 06/11/2026 | Open',
  '1446/2380 | Partnership exit | Jeddah Commercial | 06/11/2026 | Waiting',
  '1446/2381 | Unpaid invoice, Gulf Supplies | Riyadh Commercial | 07/11/2026 | Open',
  '1446/2382 | Custody arrangement | Makkah Personal | 09/11/2026 | Open',
];

let tmp: string;
let dom: Dom;
let page: Page;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-demo-mockup-'));
  const bp = boardPaths(path.join(tmp, '.squad'));
  seedDemoBoard(bp, { speed: 50 });
  const t = readTicket(bp, 'SK-157')!;
  expect(t.mockupBefore).toBe('sk139-before.png');
  dom = new JSDOM(fs.readFileSync(t.mockup!, 'utf8'), { runScripts: 'dangerously' });
  page = dom.window.document;
});

afterEach(() => {
  dom.window.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const texts = (css: string) => [...page.querySelectorAll(css)].map((el) => el.textContent.trim());
const rows = () =>
  [...page.querySelectorAll('tbody tr')].filter((r) => !r.hidden).map((r) => [...r.cells].map((c) => c.textContent.trim()).join(' | '));
const pick = (name: string) => [...page.querySelectorAll('.new button')].find((b) => b.textContent === name)!.click();

describe('the sample mockup drawn on a picture', () => {
  it('keeps everything the picture shows: the header, the numbers and every case', () => {
    const header = page.querySelector('header')!.textContent;
    for (const words of HEADER) expect(header).toContain(words);
    expect(page.querySelector('header .switch')).not.toBeNull();
    expect(texts('header .badge')).toEqual(['SA']);
    expect(texts('h1')).toEqual(['Cases']);
    expect(texts('.btn')).toEqual(['New case']);
    expect(texts('.tile')).toEqual(TILES);
    expect(texts('th')).toEqual(COLUMNS);
    expect(rows()).toEqual(ROWS);
  });

  it('marks the new filter, and only that, between the numbers and the list', () => {
    expect(texts('.tag')).toEqual(['New']);
    const filter = page.querySelector('.tag')!.parentElement;
    expect([...filter.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['All', 'Open', 'Waiting', 'Closed']);
    expect(filter.previousElementSibling.className).toBe('tiles');
    expect(filter.nextElementSibling.tagName).toBe('TABLE');
  });

  it('Open lists every open case of the picture, and All brings the rest back', () => {
    pick('Open');
    expect(rows()).toEqual(ROWS.filter((r) => r.endsWith('| Open')));
    expect(rows()).toHaveLength(6);
    pick('Closed');
    expect(rows()).toEqual(['No cases with this status.']);
    pick('All');
    expect(rows()).toEqual(ROWS);
  });
});
