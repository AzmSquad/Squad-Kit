/* The parts of a spec or design a person comments on, and the pins on the design's mockup (BUG-4.1). Kept apart
 * from types.ts, which may only shrink (test/architecture/file-size-caps.json). */

/**
 * A part of a spec or design the person can point at. `index` counts from 0 for criteria and steps. `mockup` is a
 * place on the design's mockup: its comment carries a `pin`.
 */
export interface PlanPart {
  part: 'story' | 'criterion' | 'decision' | 'step' | 'mockup';
  index?: number;
}

/** The element under a pin, as the mockup page saw it (api/mockup.ts, MOCKUP_PINS). */
export interface PinElement {
  /** Its tag, lower case: "span", "button". */
  tag: string;
  /** Its own words (text, label, alt or placeholder), cut short. */
  text?: string;
  /** Its role attribute, when it has one. */
  role?: string;
  /** The part of the screen it sits in: "chat header", "navigation". */
  area?: string;
  /** Ways to find it again on a new mockup: its id, then its words, then its place in the page. */
  id?: string;
  path?: string;
}

/** A numbered pin on the mockup. Places are percents, 0 to 100. */
export interface MockupPin {
  n: number;
  /** Where on the whole page: across and down. */
  x: number;
  y: number;
  /** Where inside the element, so it lands on the same spot when the element moved. */
  dx: number;
  dy: number;
  el: PinElement;
}

export interface PlanComment extends PlanPart {
  text: string;
  pin?: MockupPin;
}
