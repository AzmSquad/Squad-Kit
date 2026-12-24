import { buildLauncher } from './fake-tool.js';

/** Once per run, before any test file: on Windows, the launcher for made-up programs. */
export default function setup(): () => void {
  return buildLauncher();
}
