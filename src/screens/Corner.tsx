import { type FormEvent, useEffect, useRef, useState } from 'react'
import { CORNER_SECONDS } from '../../shared/config'
import { ATTACKS, type AttackId, type FighterLibrary, type HitRecord } from '../../shared/contracts'
import { Icon } from '../components/Icon'
import { blocksMore, WhatIfCard } from '../components/WhatIfCard'
import { type Round, worstAttack } from '../engine/fight'
import { PUNCH } from '../punches'
import { SUGGESTIONS } from '../suggestions'
import { useFocus } from '../useFocus'
import type { WhatIfItem, WhatIfStore } from '../whatIfs'
import { clockText } from './Fight'

const SLOTS = 3
const SEED = 1 // fixed, so the same move comes back from disk

export function coachLine(punch: AttackId, times: number, anyHits: boolean): string {
  if (!anyHits) return 'He never touched you. Invent something new.'
  const { word, watch, answer } = PUNCH[punch]
  const advice = `Watch his ${watch}, then ${answer}.`
  if (times === 0) return advice
  const often = times === 1 ? 'once' : times === 2 ? 'twice' : `${times} times`
  return `His ${word} caught you ${often}. ${advice}`
}

export function Corner({
  nextRound,
  hits,
  library,
  store,
  items,
  chosenKey,
  onChoose,
  onStart,
}: {
  nextRound: Round
  hits: HitRecord[]
  library: FighterLibrary
  store: WhatIfStore
  items: WhatIfItem[]
  chosenKey: string | null
  onChoose(key: string | null): void
  /** `keys` are the what-ifs this corner showed; the first that works may still be used. */
  onStart(keys: string[]): void
}) {
  const ended = nextRound - 1
  const roundHits = hits.filter((hit) => hit.round === ended)
  const [punch, setPunch] = useState<AttackId>(() => worstAttack(hits, ended)?.attack ?? 'jab')
  const [mine, setMine] = useState<string[]>([])
  const [typed, setTyped] = useState('')
  const [left, setLeft] = useState(CORNER_SECONDS)
  const [carriedKeys, setCarriedKeys] = useState<string[]>([])
  const input = useRef<HTMLInputElement>(null)
  const start = useFocus<HTMLButtonElement>()

  // A question left over from the last round waits here until it is answered and used, or not.
  const waiting = items.filter(
    ({ key, view }) =>
      !mine.includes(key) &&
      !carriedKeys.includes(key) &&
      view.attack &&
      view.status === 'ready' &&
      view.outcome === 'unclear',
  )
  // Kept once seen, so an answered card does not vanish from under the player.
  if (waiting.length) setCarriedKeys([...carriedKeys, ...waiting.map((item) => item.key)])
  const carried = items.filter((item) => carriedKeys.includes(item.key))
  const cards = mine.flatMap((key) => items.filter((item) => item.key === key))
  const full = cards.length >= SLOTS
  const locked = full || items.some(blocksMore)

  const leave = useRef(() => {})
  leave.current = () => onStart([...mine, ...carriedKeys])
  useEffect(() => {
    const deadline = Date.now() + CORNER_SECONDS * 1000
    const timer = setInterval(() => {
      const seconds = Math.max(0, (deadline - Date.now()) / 1000)
      setLeft(seconds)
      if (seconds === 0) {
        clearInterval(timer)
        leave.current()
      }
    }, 250)
    return () => clearInterval(timer)
  }, [])

  const simulate = (text: string) => {
    if (locked) return
    const key = store.submit({ source: { kind: 'attack', attack: punch }, text, seed: SEED })
    setMine((keys) => [...keys, key])
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    simulate(typed)
    setTyped('')
  }
  const card = (item: WhatIfItem) => (
    <WhatIfCard
      key={item.key}
      item={item}
      store={store}
      poster={item.view.attack ? library.attacks[item.view.attack].frame : undefined}
      round={nextRound}
      chosen={chosenKey === item.key}
      onChoose={() => onChoose(chosenKey === item.key ? null : item.key)}
      onEdit={() => {
        setTyped(item.view.text)
        setMine((keys) => keys.filter((key) => key !== item.key))
        store.remove(item.key)
        input.current?.focus()
      }}
    />
  )

  return (
    <main className="corner">
      <header className="corner-head">
        <h1 className="display">
          Corner <span>· after round {ended}</span>
        </h1>
        <span
          className={`big-clock num ${left < 10 ? 'low' : ''}`}
          role="timer"
          aria-label={`${clockText(left)} left in the corner`}
        >
          {clockText(left)}
        </span>
        <button type="button" className="btn btn-primary" ref={start} onClick={() => leave.current()}>
          Start round {nextRound}
        </button>
      </header>
      <div className="corner-body">
        <section className="corner-left" aria-label="What hit you">
          <fieldset className="picker">
            <legend>His punch</legend>
            {ATTACKS.map((attack) => (
              <label key={attack}>
                <input
                  type="radio"
                  name="punch"
                  checked={attack === punch}
                  onChange={() => setPunch(attack)}
                />
                <span>{PUNCH[attack].title}</span>
              </label>
            ))}
          </fieldset>
          <div className="media media-video frame">
            <img src={library.attacks[punch].frame} alt={`His ${PUNCH[punch].word}, as it lands`} />
          </div>
          <p className="coach">
            {coachLine(punch, roundHits.filter((hit) => hit.attack === punch).length, roundHits.length > 0)}
          </p>
          <div className="sugs">
            {SUGGESTIONS[punch].map((text) => {
              const used = cards.some((item) => item.view.text === text)
              return (
                <button
                  type="button"
                  key={text}
                  className="btn btn-secondary sug"
                  disabled={used || locked}
                  onClick={() => simulate(text)}
                >
                  <Icon name={used ? 'check' : 'plus'} />
                  <span>{text}</span>
                </button>
              )
            })}
          </div>
          <form className="whatif" onSubmit={submit}>
            <div className="whatif-top">
              <label htmlFor="what-if">What if I…</label>
              <span className="fine">
                {cards.length} of {SLOTS} used
              </span>
            </div>
            <div className="whatif-row">
              <input
                id="what-if"
                ref={input}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                minLength={3}
                maxLength={140}
                required
                autoComplete="off"
                disabled={locked}
              />
              <button type="submit" className="btn btn-primary" disabled={locked}>
                Simulate
              </button>
            </div>
            <p className="fine">Short, physical moves work best</p>
          </form>
        </section>
        <section className="corner-right" aria-label="Simulations">
          <div className="cards">
            {carried.length > 0 && (
              <>
                <p className="group-label">From the last corner</p>
                {carried.map(card)}
                <p className="group-label">This corner</p>
              </>
            )}
            {cards.map(card)}
            {Array.from({ length: SLOTS - cards.length }, (_, i) => cards.length + i + 1).map((slot) => (
              <div className="slot" aria-hidden="true" key={slot}>
                {slot}
              </div>
            ))}
          </div>
          <p className="foot-note">A simulation shows one way it could go. It is not a prediction.</p>
        </section>
      </div>
    </main>
  )
}
