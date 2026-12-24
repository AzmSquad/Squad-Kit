import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';

/**
 * Two things found trying the Studio for real: a new screen being drawn showed over the tab that was open (Sign in),
 * with no tab of its own; and a link in a drawing, clicked, loaded 127.0.0.1 in the frame ("refused to connect").
 */

const work = await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/src/lib/studio-work.ts', import.meta.url)));
const studio = await import(/* @vite-ignore */ fileURLToPath(new URL('../../console-ui/src/lib/studio.ts', import.meta.url)));

const view = (drafts: object[]) => ({ state: 'working', drafts }) as never;

describe('a new screen being drawn gets a tab of its own', () => {
  it('finds the new screen and its frames, not a screen the sketch has', () => {
    const v = view([
      { key: 'k1', screen: 'sign-in', name: 'Sign in', state: 'done' },
      { key: 'k2', name: 'Create account', letter: 'A', state: 'drawing' },
      { key: 'k3', name: 'Create account', letter: 'B', state: 'waiting' },
    ]);
    const found = work.newScreenDrafts(v, ['sign-in']);
    expect(found.name).toBe('Create account');
    expect(found.drafts.map((d: { key: string }) => d.key)).toEqual(['k2', 'k3']);
    expect(work.newScreenDrafts(view([{ key: 'k1', screen: 'sign-in', name: 'Sign in', state: 'drawing' }]), ['sign-in'])).toBeNull();
    expect(work.newScreenDrafts(null, [])).toBeNull();
  });

  it('moves to the screen that was saved under that name', () => {
    const screens = [
      { id: 'sign-in', name: 'Sign in' },
      { id: 'create-account', name: 'Create account' },
    ];
    expect(work.savedNewScreen(screens, ['sign-in'], 'create account')).toBe('create-account');
    expect(work.savedNewScreen(screens, ['sign-in', 'create-account'], 'Create account')).toBeUndefined();
  });
});

describe('a link in a drawing never leaves it', () => {
  it('sends links to a new window, which the sandboxed frame refuses', () => {
    expect(studio.NO_LEAVING).toBe('<base target="_blank">');
    expect(studio.staysPut('<!DOCTYPE html><a href="/x">x</a>')).toBe('<!doctype html><base target="_blank"><a href="/x">x</a>');
    expect(studio.staysPut(undefined)).toBeUndefined();
    // The thumbnails' seal keeps its policy first, then the same base.
    expect(studio.sealedHtml('<a href="/x">x</a>')).toMatch(/^<!doctype html><meta http-equiv="Content-Security-Policy" [^>]+><base target="_blank"><a/);
  });
});
