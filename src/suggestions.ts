import type { AttackId } from '../shared/contracts'

/**
 * Only moves that came back "worked" from that punch's frame (docs/library-takes.md). Each has its
 * passing caption in server/testedMoves.json.
 */
export const SUGGESTIONS: Record<AttackId, string[]> = {
  jab: ['I throw a right hand over his jab'],
  cross: [
    'I roll under his arm and come up with a left hook',
    'I block it with my left glove and fire a right hand',
  ],
  hook: ['I step back out of range and throw a straight right'],
}
