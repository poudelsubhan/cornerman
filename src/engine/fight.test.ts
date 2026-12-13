import { describe, expect, it } from 'vitest'
import { HEALTH, ROUND_SECONDS } from '../../shared/config'
import { type Action, ATTACKS, type AttackId, CORRECT } from '../../shared/contracts'
import {
  type Effect,
  type FightEvent,
  type FightState,
  type Move,
  newBout,
  newRound,
  type Round,
  step,
  worstAttack,
} from './fight'

/** A fight that records every effect, so tests read as what happens. */
function fight(state: FightState) {
  const effects: Effect[] = []
  const send = (event: FightEvent) => {
    const next = step(f.state, event)
    f.state = next.state
    effects.push(...next.effects)
    return next.effects
  }
  const f = {
    state,
    effects,
    send,
    mark: (mark: 'tell' | 'decide' | 'counterAt' | 'end') => send({ type: 'mark', mark }),
    press: (action: Action) => send({ type: 'action', action }),
    wait(seconds: number) {
      for (let t = 0; t < seconds - 1e-9; t += 0.1) send({ type: 'tick', dt: 0.1 })
    },
    /** Waits for the next punch and returns it. */
    punch(): AttackId {
      while (f.state.phase === 'guard') send({ type: 'tick', dt: 0.1 })
      if (!f.state.attack) throw new Error(`no punch in ${f.state.phase}`)
      return f.state.attack
    },
  }
  send({ type: 'start' })
  return f
}

function begin(round: Round = 1, over: Partial<FightState> = {}, seed = 7) {
  const f = fight(newRound(round, newBout(seed)))
  f.state = { ...f.state, ...over }
  return f
}

/** Answers the next punch and runs it to the end. */
function exchange(f: ReturnType<typeof fight>, answer: Action | null, counter = false) {
  const attack = f.punch()
  f.wait(1.2)
  f.mark('tell')
  if (answer) f.press(answer)
  f.wait(1.1)
  f.mark('decide')
  if (counter) f.press('counter')
  f.wait(1.2)
  f.mark('counterAt')
  f.wait(1.2)
  f.mark('end')
  return attack
}

const cuts = (effects: Effect[]) => effects.flatMap((e) => (e.type === 'cut' ? [e.clip] : []))
const jabMove: Move = { whatIfId: 'w1', attack: 'jab' }
const withSignature = (over: Partial<FightState> = {}) => ({
  signature: { ...jabMove, usesLeft: 2 },
  ...over,
})

describe('one punch', () => {
  it.each(ATTACKS)('%s is dodged by its answer and hits otherwise', (attack) => {
    for (const answer of ['slipLeft', 'slipRight', 'duck', null] as const) {
      const f = begin()
      while (f.punch() !== attack) exchange(f, CORRECT[f.punch()])
      const before = { you: f.state.you, hits: f.state.hits.length }
      f.effects.length = 0
      exchange(f, answer)
      const dodged = answer === CORRECT[attack]
      expect(cuts(f.effects)[0]).toBe(dodged ? `dodge-${attack}` : `hit-${attack}`)
      expect(f.state.you).toBe(dodged ? before.you : before.you - 12)
      expect(f.state.hits.slice(before.hits)).toEqual(dodged ? [] : [{ round: 1, attack, answer }])
    }
  })

  it('opens with jab, cross, hook', () => {
    const f = begin()
    expect([1, 2, 3].map(() => exchange(f, null))).toEqual(['jab', 'cross', 'hook'])
  })

  it('keeps the first answer', () => {
    const f = begin()
    f.punch()
    f.mark('tell')
    expect(f.press('duck')).toEqual([{ type: 'moved', action: 'duck' }])
    expect(f.press('slipRight')).toEqual([])
    f.mark('decide')
    expect(f.state.phase).toBe('hit')
  })

  it('ignores a move made before the tell', () => {
    const f = begin()
    f.punch()
    expect(f.press('slipRight')).toEqual([])
    f.mark('tell')
    f.mark('decide')
    expect(f.state.phase).toBe('hit')
  })

  it('lands a counter pressed in time', () => {
    const f = begin()
    exchange(f, 'slipRight', true)
    expect(cuts(f.effects)).toContain('counter-jab')
    expect(f.state.him).toBe(HEALTH - 6)
    expect(f.state.landed).toBe(1)
  })

  it('ignores a counter pressed too late', () => {
    const f = begin()
    f.punch()
    f.mark('tell')
    f.press('slipRight')
    f.mark('decide')
    f.mark('counterAt')
    expect(f.press('counter')).toEqual([])
    f.mark('end')
    expect(f.state.him).toBe(HEALTH)
    expect(f.state.phase).toBe('guard')
  })
})

describe('signature', () => {
  it('plays its own clip, does 25 and spends a use', () => {
    const f = begin(1, withSignature())
    exchange(f, 'signature')
    expect(cuts(f.effects)).toContain('whatif:w1')
    expect(f.effects).toContainEqual({ type: 'prepare', clips: ['hit-jab', 'dodge-jab', 'whatif:w1'] })
    expect(f.state.him).toBe(HEALTH - 25)
    expect(f.state.signature?.usesLeft).toBe(1)
  })

  it('is ignored on the wrong punch', () => {
    const f = begin(1, withSignature())
    exchange(f, null)
    f.punch() // the cross
    f.mark('tell')
    expect(f.press('signature')).toEqual([])
    expect(f.press('slipLeft')).toHaveLength(1)
  })

  it('runs out of uses', () => {
    const f = begin(1, { signature: { ...jabMove, usesLeft: 0 } })
    exchange(f, 'signature')
    expect(f.state.phase).toBe('guard')
    expect(f.state.him).toBe(HEALTH)
    expect(cuts(f.effects)).toContain('hit-jab')
  })

  it('arrives in the middle of a punch', () => {
    const f = begin()
    f.punch()
    const effects = f.send({ type: 'signature', ...jabMove })
    expect(effects).toEqual([{ type: 'prepare', clips: ['whatif:w1'] }])
    f.mark('tell')
    f.press('signature')
    f.mark('decide')
    expect(f.state.phase).toBe('signature')
  })

  it('keeps the locked move when a new one arrives mid-punch', () => {
    const f = begin(1, withSignature())
    f.punch()
    f.mark('tell')
    f.press('signature')
    f.send({ type: 'signature', whatIfId: 'w2', attack: 'hook' })
    f.effects.length = 0
    f.mark('decide')
    expect(cuts(f.effects)).toEqual(['whatif:w1'])
    expect(f.state.signature).toEqual({ whatIfId: 'w2', attack: 'hook', usesLeft: 2 })
  })

  it('has two uses again each round', () => {
    const carried = { ...newBout(1), signature: jabMove }
    expect(newRound(2, carried).signature?.usesLeft).toBe(2)
  })
})

describe('how a round and a bout end', () => {
  it('finishes a running exchange after the clock ends', () => {
    const f = begin()
    f.punch()
    f.state = { ...f.state, clock: 0.5 }
    f.wait(1)
    expect(f.state.phase).toBe('tell')
    f.mark('tell')
    f.mark('decide')
    f.mark('end')
    expect(f.state.phase).toBe('roundOver')
    expect(f.state.clock).toBe(0)
  })

  it('ends a quiet round on the bell and then stands still', () => {
    const f = begin(1, { clock: 0.2 })
    f.wait(1)
    expect(f.state.phase).toBe('roundOver')
    expect(f.punch).toThrow()
  })

  it.each([
    ['win', { him: 6 }, 'slipRight', true],
    ['win', withSignature({ him: 25 }), 'signature', false],
    ['lose', { you: 12 }, null, false],
  ] as const)('is a knockout: %s', (result, over, answer, counter) => {
    const f = begin(1, over)
    exchange(f, answer, counter)
    expect(f.state.phase).toBe('boutOver')
    expect(f.state.result).toBe(result)
    expect(cuts(f.effects).at(-1)).toBe(result)
  })

  it.each([
    [80, 60, 'points_win'],
    [60, 80, 'points_lose'],
    [70, 70, 'draw'],
  ] as const)('on points, %i against %i is a %s', (you, him, result) => {
    const f = begin(3, { you, him, clock: 0.1 })
    f.wait(0.5)
    expect(f.state.result).toBe(result)
  })
})

describe('whole bouts', () => {
  function bout(seed: number, play: (f: ReturnType<typeof fight>) => void, signature: Move | null = null) {
    let carry = { ...newBout(seed), signature }
    for (const round of [1, 2, 3] as const) {
      const f = fight(newRound(round, carry))
      while (f.state.phase !== 'roundOver' && f.state.phase !== 'boutOver') play(f)
      if (f.state.phase === 'boutOver') return f.state
      const { you, him, hits, landed, dodged, seed: next } = f.state
      carry = { you, him, hits, landed, dodged, seed: next, signature }
    }
    throw new Error('no result')
  }

  /** Only presses what the game would accept, and nothing once the clock is out. */
  const perfect = (f: ReturnType<typeof fight>) => {
    if (f.state.clock === 0) return
    while (f.state.phase === 'guard') f.wait(0.1)
    if (f.state.phase !== 'tell') return
    const attack = f.state.attack as AttackId
    const move = f.state.signature
    exchange(f, move?.attack === attack && move.usesLeft > 0 ? 'signature' : CORRECT[attack], true)
  }
  const still = (f: ReturnType<typeof fight>) => {
    while (f.state.phase === 'guard') f.wait(0.1)
    if (f.state.phase === 'tell') exchange(f, null)
  }

  it('a perfect player with a signature knocks him out', () => {
    for (let seed = 1; seed <= 20; seed++)
      expect(bout(seed, perfect, jabMove).result, `seed ${seed}`).toBe('win')
  })

  it('a player who never moves is knocked out by round 2', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const end = bout(seed, still)
      expect(end.result).toBe('lose')
      expect(end.round).toBeLessThanOrEqual(2)
    }
  })

  it('replays the same bout from the same seed', () => {
    expect(bout(11, still)).toEqual(bout(11, still))
    expect(bout(11, still).hits).not.toEqual(bout(12, still).hits)
  })

  it('starts each round with a full clock', () => {
    expect(newRound(2, newBout(1)).clock).toBe(ROUND_SECONDS)
  })
})

describe('worstAttack', () => {
  const hit = (round: Round, attack: AttackId) => ({ round, attack, answer: null })

  it('is the punch that landed most in that round', () => {
    const hits = [hit(1, 'jab'), hit(1, 'hook'), hit(1, 'jab'), hit(2, 'hook')]
    expect(worstAttack(hits, 1)?.attack).toBe('jab')
  })

  it('takes the latest on a tie, and is null with no hits', () => {
    expect(worstAttack([hit(1, 'jab'), hit(1, 'hook')], 1)?.attack).toBe('hook')
    expect(worstAttack([], 1)).toBeNull()
  })
})
