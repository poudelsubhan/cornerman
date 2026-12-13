import type { AttackId } from '../shared/contracts'

/** Only moves FastPAN2 showed clearly from that punch's frame (docs/library-takes.md). */
export const SUGGESTIONS: Record<AttackId, string[]> = {
  jab: ['I lean back so it falls short, then throw a straight right'],
  cross: [
    'I roll under his arm and come up with a left hook',
    'I step back and jab him as he falls short',
    'I block it with my left glove and fire a right hand',
  ],
  hook: ['I step back out of range and throw a straight right'],
}
