// The whole game as pure functions: no video, clock or DOM.
import {
  COUNTER_DAMAGE,
  HEALTH,
  HIT_DAMAGE,
  IDLE_SECONDS,
  ROUND_SECONDS,
  ROUND_SPEED,
  ROUNDS,
  SIGNATURE_DAMAGE,
  SIGNATURE_USES_PER_ROUND,
} from '../../shared/config'
import {
  type Action,
  ATTACKS,
  type AttackId,
  type ClipId,
  CORRECT,
  type Defence,
  type HitRecord,
  type SoundName,
} from '../../shared/contracts'

export type Round = HitRecord['round']
export type Phase = 'guard' | 'tell' | 'dodge' | 'counter' | 'hit' | 'signature' | 'roundOver' | 'boutOver'
export type Result = 'win' | 'lose' | 'points_win' | 'points_lose' | 'draw'
export type Mark = 'tell' | 'decide' | 'counterAt' | 'end'

export interface Move {
  whatIfId: string
  attack: AttackId
}

/** What passes from one round to the next. */
export interface Carry {
  you: number
  him: number
  hits: HitRecord[]
  landed: number
  dodged: number
  seed: number
  signature: Move | null
}

export interface FightState extends Omit<Carry, 'signature'> {
  round: Round
  phase: Phase
  clock: number
  attack: AttackId | null
  /** An answer (during a tell) or a counter (during a dodge) is being accepted. */
  windowOpen: boolean
  answer: Defence | 'signature' | null
  /** The what-if locked in as this punch's answer, so a late replacement cannot change it mid-punch. */
  lockedMove: string | null
  counterPressed: boolean
  idleLeft: number
  thrown: number
  signature: (Move & { usesLeft: number }) | null
  result: Result | null
}

export type FightEvent =
  | { type: 'start' }
  | { type: 'tick'; dt: number }
  | { type: 'mark'; mark: Mark }
  | { type: 'action'; action: Action }
  | { type: 'signature'; whatIfId: string; attack: AttackId }

export type Effect =
  | { type: 'cut'; clip: ClipId; rate: number; fadeMs: number }
  | { type: 'prepare'; clips: ClipId[] }
  | { type: 'sound'; name: SoundName }
  | { type: 'impact'; on: 'you' | 'him' }
  | { type: 'moved'; action: Action }

const RESULT_FADE_MS = 60
const GUARD_FADE_MS = 150

export function newBout(seed: number): Carry {
  return { you: HEALTH, him: HEALTH, hits: [], landed: 0, dodged: 0, seed, signature: null }
}

export function newRound(round: Round, carry: Carry): FightState {
  return {
    ...carry,
    signature: carry.signature && { ...carry.signature, usesLeft: SIGNATURE_USES_PER_ROUND },
    round,
    phase: 'guard',
    clock: ROUND_SECONDS,
    attack: null,
    windowOpen: false,
    answer: null,
    lockedMove: null,
    counterPressed: false,
    idleLeft: Number.POSITIVE_INFINITY, // nothing is thrown before `start`
    thrown: 0,
    result: null,
  }
}

export function step(state: FightState, event: FightEvent): { state: FightState; effects: Effect[] } {
  const s = { ...state }
  const effects: Effect[] = []
  switch (event.type) {
    case 'start':
      effects.push({ type: 'sound', name: 'bell' })
      toGuard(s, effects)
      break
    case 'tick':
      tick(s, event.dt, effects)
      break
    case 'mark':
      mark(s, event.mark, effects)
      break
    case 'action':
      action(s, event.action, effects)
      break
    case 'signature':
      s.signature = { whatIfId: event.whatIfId, attack: event.attack, usesLeft: SIGNATURE_USES_PER_ROUND }
      if (s.phase === 'tell' && s.attack === event.attack) {
        effects.push({ type: 'prepare', clips: [`whatif:${event.whatIfId}`] })
      }
      break
  }
  return { state: s, effects }
}

/** The punch that hit the player most in a round; a tie goes to the latest. */
export function worstAttack(hits: HitRecord[], round: number): HitRecord | null {
  return mostHit(hits.filter((h) => h.round === round))
}

/** The punch that landed most often; a tie goes to the latest. */
export function mostHit(hits: HitRecord[]): HitRecord | null {
  const counts = new Map<AttackId, number>()
  for (const hit of hits) counts.set(hit.attack, (counts.get(hit.attack) ?? 0) + 1)
  const most = Math.max(0, ...counts.values())
  return hits.findLast((h) => counts.get(h.attack) === most) ?? null
}

/** mulberry32, with its seed carried in the state so a bout can be replayed. */
function random(s: FightState): number {
  s.seed = (s.seed + 0x6d2b79f5) | 0
  let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const perRound = (s: FightState) => (s.round - 1) as 0 | 1 | 2

function toGuard(s: FightState, effects: Effect[]) {
  const [min, max] = IDLE_SECONDS[perRound(s)]
  s.phase = 'guard'
  s.attack = null
  s.idleLeft = min + random(s) * (max - min)
  effects.push({ type: 'cut', clip: 'guard', rate: 1, fadeMs: GUARD_FADE_MS })
}

function pickAttack(s: FightState): AttackId {
  const opening = s.round === 1 ? ATTACKS[s.thrown] : undefined
  if (opening) return opening
  // From round 2 he leans on whatever has been working.
  const favourite = s.round === 1 ? undefined : mostHit(s.hits)?.attack
  const weights = ATTACKS.map((attack) => (attack === favourite ? 3 : 1))
  let left = random(s) * weights.reduce((a, b) => a + b, 0)
  const index = weights.findIndex((weight) => {
    left -= weight
    return left < 0
  })
  return ATTACKS[index] ?? 'jab'
}

function tick(s: FightState, dt: number, effects: Effect[]) {
  if (s.phase === 'roundOver' || s.phase === 'boutOver') return
  s.clock = Math.max(0, s.clock - dt)
  if (s.phase !== 'guard') return // a running exchange always finishes
  if (s.clock === 0) return endRound(s, effects)
  s.idleLeft -= dt
  if (s.idleLeft > 0) return

  const attack = pickAttack(s)
  s.thrown += 1
  s.phase = 'tell'
  s.attack = attack
  s.windowOpen = false
  s.answer = null
  s.lockedMove = null
  s.counterPressed = false
  const next: ClipId[] = [`hit-${attack}`, `dodge-${attack}`]
  if (s.signature?.attack === attack && s.signature.usesLeft > 0) next.push(`whatif:${s.signature.whatIfId}`)
  effects.push(
    { type: 'cut', clip: `tell-${attack}`, rate: ROUND_SPEED[perRound(s)], fadeMs: GUARD_FADE_MS },
    { type: 'prepare', clips: next },
  )
}

function action(s: FightState, action: Action, effects: Effect[]) {
  if (!s.windowOpen) return
  if (s.phase === 'dodge') {
    if (action !== 'counter' || s.counterPressed) return
    s.counterPressed = true
  } else if (s.phase === 'tell') {
    // The first defence, or usable signature, is the answer.
    if (s.answer !== null || action === 'counter') return
    if (action === 'signature') {
      const move = s.signature
      if (!move || move.attack !== s.attack || move.usesLeft === 0) return
      s.lockedMove = move.whatIfId
    }
    s.answer = action
  } else {
    return
  }
  effects.push({ type: 'moved', action })
}

function mark(s: FightState, mark: Mark, effects: Effect[]) {
  if (mark === 'tell' && s.phase === 'tell') s.windowOpen = true
  else if (mark === 'decide' && s.phase === 'tell') decide(s, effects)
  else if (mark === 'counterAt' && s.phase === 'dodge') counter(s, effects)
  else if (mark === 'end' && ['hit', 'dodge', 'counter', 'signature'].includes(s.phase)) finish(s, effects)
}

function decide(s: FightState, effects: Effect[]) {
  const attack = s.attack
  if (!attack) return
  s.windowOpen = false
  const cut = (clip: ClipId) => effects.push({ type: 'cut', clip, rate: 1, fadeMs: RESULT_FADE_MS })

  if (s.lockedMove) {
    s.phase = 'signature'
    cut(`whatif:${s.lockedMove}`)
    s.him = Math.max(0, s.him - SIGNATURE_DAMAGE)
    s.landed += 1
    if (s.signature?.whatIfId === s.lockedMove) {
      s.signature = { ...s.signature, usesLeft: s.signature.usesLeft - 1 }
    }
    landedPunch(effects)
  } else if (s.answer === CORRECT[attack]) {
    s.phase = 'dodge'
    s.windowOpen = true // for the counter
    s.dodged += 1
    cut(`dodge-${attack}`)
    effects.push({ type: 'prepare', clips: [`counter-${attack}`] })
  } else {
    s.phase = 'hit'
    cut(`hit-${attack}`)
    s.you = Math.max(0, s.you - HIT_DAMAGE[perRound(s)])
    const answer = s.answer === 'signature' ? null : s.answer
    s.hits = [...s.hits, { round: s.round, attack, answer }]
    effects.push({ type: 'impact', on: 'you' }, { type: 'sound', name: 'punch_you' })
  }
}

function counter(s: FightState, effects: Effect[]) {
  s.windowOpen = false
  if (!s.counterPressed || !s.attack) return
  s.phase = 'counter'
  s.him = Math.max(0, s.him - COUNTER_DAMAGE)
  s.landed += 1
  effects.push({ type: 'cut', clip: `counter-${s.attack}`, rate: 1, fadeMs: RESULT_FADE_MS })
  landedPunch(effects)
}

function landedPunch(effects: Effect[]) {
  effects.push(
    { type: 'impact', on: 'him' },
    { type: 'sound', name: 'punch_him' },
    { type: 'sound', name: 'crowd_up' },
  )
}

function finish(s: FightState, effects: Effect[]) {
  s.windowOpen = false
  if (s.him === 0 || s.you === 0) {
    s.phase = 'boutOver'
    s.result = s.him === 0 ? 'win' : 'lose'
    effects.push(
      { type: 'cut', clip: s.result === 'win' ? 'win' : 'lose', rate: 1, fadeMs: RESULT_FADE_MS },
      { type: 'sound', name: 'bell' },
    )
  } else if (s.clock === 0) {
    endRound(s, effects)
  } else {
    effects.push({ type: 'sound', name: 'crowd_down' })
    toGuard(s, effects)
  }
}

function endRound(s: FightState, effects: Effect[]) {
  if (s.round < ROUNDS) {
    s.phase = 'roundOver'
  } else {
    s.phase = 'boutOver'
    s.result = s.you > s.him ? 'points_win' : s.you < s.him ? 'points_lose' : 'draw'
  }
  s.attack = null
  effects.push(
    { type: 'sound', name: 'bell' },
    { type: 'cut', clip: 'guard', rate: 1, fadeMs: GUARD_FADE_MS },
  )
}
