import { readMeta, type BoardPaths } from './store.js';

/**
 * The Studio's off switch. It is off unless the project turned it on (`board.studio: true` in `.squad/config.yaml`), so
 * a project that never chose sees no Studio: no page in the sidebar, no `/api/v1/studio` routes, no `squad studio`,
 * and no design question on a new story. Designs a ticket already picked stay readable either way.
 */

export const STUDIO_OFF = 'The Studio is off in this project. Turn it on in Settings, or run: squad config set studio on';

/** True when the project turned the Studio on. A board that cannot be read counts as off. */
export function studioOn(bp: BoardPaths): boolean {
  try {
    return readMeta(bp).studio === true;
  } catch {
    return false;
  }
}
