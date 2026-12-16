import { useBoard } from './data';

declare module '../api/types' {
  interface BoardMeta {
    /** The Studio is on in this project. Left out: off, and the Studio is hidden. */
    studio?: boolean;
  }
}

/**
 * The Studio's off switch, as the board's settings say (`board.studio` in `.squad/config.yaml`, src/board/studio-switch.ts).
 * True: on. False: off, so the sidebar has no Studio and its pages say it is off. Undefined while the board loads.
 */
export function useStudioOn(): boolean | undefined {
  const board = useBoard();
  if (!board.data) return board.isError ? false : undefined;
  return board.data.ready ? board.data.meta.studio === true : false;
}
