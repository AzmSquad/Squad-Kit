import fs from 'node:fs';

/** Reads are cached by the files' change times, so a board with thousands of tickets stays fast. */
const cache = new Map<string, { stamp: string; value: unknown }>();

/**
 * What tells one save of a file from the next. Two quick saves can get the same time (Windows' clock moves in steps)
 * and the same size, but each save is a new file put in place of the old one, so its number on the disk (ino) differs.
 * As whole numbers: a Windows file number does not fit in a plain one.
 */
export function fileStamp(file: string): string {
  const st = fs.statSync(file, { bigint: true });
  return `${st.mtimeNs}:${st.size}:${st.ino}`;
}

function stampOf(files: string[]): string {
  return files.map((f) => (fs.existsSync(f) ? fileStamp(f) : '-')).join('|');
}

/** The value `read` gave for these files, read again only when one of them changed. Each caller gets its own copy. */
export function cached<T>(key: string, files: string[], read: () => T): T {
  const stamp = stampOf(files);
  const hit = cache.get(key);
  if (hit && hit.stamp === stamp) return structuredClone(hit.value) as T;
  const value = read();
  cache.set(key, { stamp, value });
  return structuredClone(value);
}
