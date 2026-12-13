import type { Arena } from '../arena'
import { HealthBar } from '../components/HealthBar'
import { Host } from '../components/Host'
import { type FightState, mostHit, type Result as Outcome } from '../engine/fight'
import { PUNCH } from '../punches'
import { useFocus } from '../useFocus'

const HEADLINE: Record<Outcome, { text: string; who: 'you' | 'him' | 'none' }> = {
  win: { text: 'Knockout', who: 'you' },
  points_win: { text: 'You won on points', who: 'you' },
  points_lose: { text: 'You lost on points', who: 'him' },
  lose: { text: 'He stopped you', who: 'him' },
  draw: { text: 'Draw', who: 'none' },
}

export function Result({
  state,
  name,
  arena,
  onAgain,
  onFilm,
}: {
  state: FightState
  name: string
  arena: Arena
  onAgain(): void
  onFilm(): void
}) {
  const again = useFocus<HTMLButtonElement>()
  const { text, who } = HEADLINE[state.result ?? 'draw']
  const most = mostHit(state.hits)
  const stats = [
    ['Punches slipped', state.dodged],
    ['Punches landed', state.landed],
    ['The punch that hit you most', most ? PUNCH[most.attack].title : 'None'],
  ] as const

  return (
    <main className="result">
      <div className="media">
        <Host node={arena.host} />
      </div>
      <div className="result-panel">
        <h1 className="display">{text}</h1>
        <div className={`accent ${who}`} aria-hidden="true" />
        <div className="finals">
          <HealthBar side="you" name="You" value={state.you} />
          <HealthBar side="him" name={name} value={state.him} />
        </div>
        <dl className="stats">
          {stats.map(([label, value]) => (
            <div className="stat" key={label}>
              <dt>{label}</dt>
              <dd className="num display">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="row">
          <button type="button" className="btn btn-primary" ref={again} onClick={onAgain}>
            Fight again
          </button>
          <button type="button" className="btn btn-secondary" onClick={onFilm}>
            Film room
          </button>
        </div>
      </div>
    </main>
  )
}
