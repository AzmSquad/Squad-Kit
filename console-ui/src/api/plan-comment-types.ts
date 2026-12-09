/* The parts of a spec or design a person comments on, and the pins on the design's mockup. Kept apart from
 * types.ts, which may only shrink (test/architecture/file-size-caps.json). */

export interface PlanPart {
  part: 'story' | 'criterion' | 'decision' | 'step' | 'mockup';
  index?: number;
}

/** The element under a pin, as the mockup page saw it (server: api/mockup.ts). */
export interface PinElement {
  tag: string;
  text?: string;
  role?: string;
  area?: string;
  id?: string;
  path?: string;
}

/** A numbered pin on the mockup. Places are percents, 0 to 100. */
export interface MockupPin {
  n: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  el: PinElement;
}

export interface PlanComment extends PlanPart {
  text: string;
  pin?: MockupPin;
}
