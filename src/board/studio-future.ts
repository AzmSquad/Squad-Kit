/**
 * Design systems are put away for now (US-60, AB-185.1): one switch on the server, and its twin on the board
 * (console-ui/src/lib/studio-future.ts). While it is on, the AI Designer is told of no design system, so it draws from
 * the brief and the project's own look, and it never stops a drawing to ask for one. Nothing saved changes: a sketch
 * keeps the design system it follows, so it follows it again when the switch goes off. Every brief and every variant
 * step asks `designSystemToFollow` for "the design system to follow", so no place can be missed; the story that brings
 * design systems back turns this one switch off. Tests turn it off to check that they do come back.
 */
export const STUDIO_FUTURE = { designSystems: true };

/** The design system a drawing of `sketch` follows: the one it saved, or none while design systems are Future. */
export function designSystemToFollow<T extends { id: string; version: number }>(sketch: { designSystem: T | null } | null | undefined): T | null {
  if (STUDIO_FUTURE.designSystems) return null;
  return sketch?.designSystem ?? null;
}

/**
 * Whether variants of `sketch` stop first to ask for a design system (US-17): only while design systems are in use,
 * when the sketch follows none and the person did not skip it this once.
 */
export function asksForDesignSystem(sketch: { designSystem: unknown }, plainStyles: boolean | undefined): boolean {
  return !STUDIO_FUTURE.designSystems && !sketch.designSystem && plainStyles !== true;
}
