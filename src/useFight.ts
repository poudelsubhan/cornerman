// Drives the pure fight rules with time, video marks and the player's moves.
import { useEffect, useRef, useState } from 'react'
import type { Action, FighterLibrary, HitRecord, Signature, SoundName } from '../shared/contracts'
import { type Carry, type Effect, type FightState, newRound, type Round, step } from './engine/fight'
import { DID, PUNCH } from './punches'
import type { ClipStage } from './stage/clipStage'

const INTRO_S = 1.5
const ARROW_S = 0.4
const NOTICE_S = 2.5
const ROUND_END_S = 1.5
const MAX_STEP_S = 0.1

export type FightStage = Pick<ClipStage, 'cut' | 'prepare' | 'onMark' | 'pause' | 'resume' | 'addClip'>

/** Everything the fight screen draws. */
export interface FightView {
  state: FightState
  /** The "Round N" banner is up and nothing has started. */
  intro: boolean
  /** What to say after a hit, until the next punch starts. */
  hitLine: string | null
  /** "New move ready" is showing. */
  newMove: boolean
  arrow: { action: Action; n: number } | null
}

const lineFor = (hit: HitRecord) =>
  hit.answer ? `You ${DID[hit.answer]}. It was a ${PUNCH[hit.attack].word}.` : "You didn't move."

export function createFightDriver(o: {
  round: Round
  carry: Carry
  library: FighterLibrary
  stage: FightStage
  sound: { play(name: SoundName): void }
  show(view: FightView): void
  impact(on: 'you' | 'him'): void
  end(state: FightState): void
}) {
  let state = newRound(o.round, { ...o.carry, signature: null })
  let paused = false
  let intro = INTRO_S
  let outro: number | null = null
  let ended = false
  let hitLine: string | null = null
  let noticeLeft = 0
  let arrow: FightView['arrow'] = null
  let arrowLeft = 0
  let moves = 0
  let shown = ''

  /** React hears about it only when something on screen changes. */
  function publish() {
    const view: FightView = { state, intro: intro > 0, hitLine, newMove: noticeLeft > 0, arrow }
    const key = JSON.stringify([
      state.phase,
      Math.ceil(state.clock),
      state.you,
      state.him,
      state.attack,
      state.windowOpen,
      state.signature?.usesLeft,
      view.intro,
      view.hitLine,
      view.newMove,
      view.arrow?.n,
    ])
    if (key === shown) return
    shown = key
    o.show(view)
  }

  function run(effect: Effect) {
    if (effect.type === 'cut') o.stage.cut(effect.clip, { rate: effect.rate, fadeMs: effect.fadeMs })
    else if (effect.type === 'prepare') o.stage.prepare(effect.clips)
    else if (effect.type === 'sound') o.sound.play(effect.name)
    else if (effect.type === 'impact') o.impact(effect.on)
    else {
      // Shown before the punch is decided, so the player knows the move was read.
      o.sound.play('whoosh')
      arrow = { action: effect.action, n: ++moves }
      arrowLeft = ARROW_S
    }
  }

  function send(event: Parameters<typeof step>[1]) {
    const before = state.phase
    const result = step(state, event)
    state = result.state
    if (state.phase !== before) {
      const hit = state.hits.at(-1)
      if (state.phase === 'hit' && hit) hitLine = lineFor(hit)
      if (state.phase === 'tell') hitLine = null
      if (state.phase === 'roundOver') outro = ROUND_END_S
      if (state.phase === 'boutOver') {
        // A knockout clip plays out before the result screen.
        const clip = state.result === 'win' || state.result === 'lose' ? o.library.clips[state.result] : null
        outro = clip ? clip.endAt - clip.startAt : ROUND_END_S
      }
    }
    for (const effect of result.effects) run(effect)
    publish()
  }

  o.stage.onMark((mark) => send({ type: 'mark', mark }))
  o.stage.cut('intro', { rate: 1, fadeMs: 150 })
  publish()

  return {
    tick(seconds: number) {
      if (paused || ended) return
      const dt = Math.min(seconds, MAX_STEP_S)
      noticeLeft -= dt
      arrowLeft -= dt
      if (arrowLeft <= 0) arrow = null
      if (intro > 0) {
        intro -= dt
        if (intro <= 0) send({ type: 'start' })
        return publish()
      }
      if (outro !== null) {
        outro -= dt
        if (outro <= 0) {
          ended = true
          o.end(state)
        }
      }
      send({ type: 'tick', dt })
    },
    action(action: Action) {
      if (!paused) send({ type: 'action', action })
    },
    /** Adds the player's own move, at the start of a round or in the middle of one. */
    signature(move: Signature) {
      if (state.signature?.whatIfId === move.whatIfId) return
      o.stage.addClip(`whatif:${move.whatIfId}`, move.video)
      noticeLeft = NOTICE_S
      send({ type: 'signature', whatIfId: move.whatIfId, attack: move.attack })
    },
    pause(on: boolean) {
      if (on === paused) return
      paused = on
      if (on) o.stage.pause()
      else o.stage.resume()
    },
  }
}
export type FightDriver = ReturnType<typeof createFightDriver>

/** One driver per mounted fight; the screen is remounted for each round. */
export function useFight(o: Omit<Parameters<typeof createFightDriver>[0], 'show'>) {
  const [view, setView] = useState<FightView | null>(null)
  const driver = useRef<FightDriver | null>(null)
  const latest = useRef(o)
  latest.current = o

  useEffect(() => {
    const current = createFightDriver({
      ...latest.current,
      show: setView,
      impact: (on) => latest.current.impact(on),
      end: (state) => latest.current.end(state),
    })
    driver.current = current
    let last = performance.now()
    let frame = requestAnimationFrame(function loop(now) {
      current.tick((now - last) / 1000)
      last = now
      frame = requestAnimationFrame(loop)
    })
    return () => {
      cancelAnimationFrame(frame)
      driver.current = null
    }
  }, [])

  return { view, driver }
}
