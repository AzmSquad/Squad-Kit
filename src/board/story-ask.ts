import { readTicket, type BoardPaths } from './store.js';
import type { Breakdown, BreakdownStory } from './requirements-types.js';
import { placeWords, refWords, type StoryPlace } from './requirements.js';
import { breakdownDir } from './requirements-paths.js';
import { readCopy, sectionOf } from './epic-text.js';
import { trackerFor } from '../modules/registry.js';

/**
 * The ask of a story's ticket when it starts: its story, and where it comes from. A story of a run from the tracker
 * takes its item's own words from the run's copy, and says the epic and feature it sits under there (ADR-013).
 */
export function storyAsk(bp: BoardPaths, b: Breakdown, place: StoryPlace): string {
  const { story } = place;
  const from = b.source.tracker;
  if (b.source.kind !== 'tracker' || !from || !story.tracker) {
    return [story.story || story.title, `From ${b.id} › ${placeWords(place)}.`, `In the BRD: ${[refWords(story.ref), b.source.name].filter(Boolean).join(', in ')}.`].join('\n\n');
  }
  const own = sectionOf(readCopy(breakdownDir(bp, b.id)), story.tracker.ref) || story.story || story.title;
  const feature = place.feature && place.feature.tracker?.id !== from.id ? place.feature.title : '';
  const where = [`${from.ref} ${b.title}`, feature, story.tracker.ref].filter(Boolean).join(' › ');
  return `${own}\n\nFrom ${where}, on ${from.label}, built with ${b.id}.`;
}

/**
 * The name of a story's ticket in a run from the tracker: the tracker's own, as Start on the Backlog gives it (ADR-001),
 * such as GH-4 or AB-2014. None (the board's next number) for a breakdown squad-kit wrote, or when that name is taken.
 */
export function runTicketName(bp: BoardPaths, b: Pick<Breakdown, 'source'>, story: Pick<BreakdownStory, 'tracker'>): { id?: string } {
  const link = story.tracker;
  if (b.source.kind !== 'tracker' || !link) return {};
  let tracker: ReturnType<typeof trackerFor> = null;
  try {
    tracker = trackerFor(bp);
  } catch {
    tracker = null;
  }
  const own = tracker?.name === link.module ? tracker.ticketName?.(link.id) : undefined;
  const id = own ?? link.ref.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toUpperCase();
  return id && !readTicket(bp, id) ? { id } : {};
}

