/**
 * Design systems are put away for now (US-60, AB-185.1): the board's one switch, the twin of the server's
 * (src/board/studio-future.ts). While it is on, every design system place on the board reads it and hides: the Design
 * systems tab is faded with a Future mark and does not open, and no sketch, chip, line or alert names a design system.
 * Nothing saved changes, so a sketch shows its design system again when the switch goes off. A later place that shows a
 * design system reads this same switch, and any Future mark uses the one Future pill (.sk-future). Tests turn it off
 * to check that the places come back.
 */
export const STUDIO_FUTURE = { designSystems: true };

/** True while design systems are Future: their places on the board are hidden. */
export const designSystemsFuture = (): boolean => STUDIO_FUTURE.designSystems;
