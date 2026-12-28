import { describe, it, expect } from 'vitest';
import { TICKET_HOME } from '../src/board/store.js';
import { readTicketDocs, ticketDocs } from '../src/board/docs.js';

/**
 * The design's "before" picture (BUG-5) is saved in this computer's proof folder only. What names it stays on this
 * computer too: a teammate, or the new owner after a hand over, gets no Before switch with a broken image under it.
 */
describe('the design\'s "before" picture', () => {
  it('stays on the computer that took it, while the mockup travels with the story', () => {
    expect([TICKET_HOME.mockupBefore, TICKET_HOME.beforeFrom, TICKET_HOME.mockup]).toEqual(['local', 'local', 'project']);
    const shared = readTicketDocs(ticketDocs({ id: 'AP-1', title: 'x', mockup: '<p>New</p>', mockupBefore: 'ap1-before.png', beforeFrom: 'abc123' } as never));
    expect(shared.mockup).toBe('<p>New</p>');
    expect([shared.mockupBefore, shared.beforeFrom]).toEqual([undefined, undefined]);
  });
});
