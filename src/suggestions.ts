import type { AttackId } from '../shared/contracts'

export const SUGGESTIONS: Record<AttackId, [string, string, string]> = {
  jab: [
    'I knock his glove down and step in with a right uppercut',
    'I lean back so it falls short, then throw a straight right',
    'I step in close and hook to his body',
  ],
  cross: [
    'I roll under his arm and come up with a left hook',
    'I step back and jab him as he falls short',
    'I block it with my left glove and fire a right hand',
  ],
  hook: [
    'I step inside it and drive an uppercut up the middle',
    'I step back out of range and throw a straight right',
    'I block it with my right glove and throw a left hook',
  ],
}
