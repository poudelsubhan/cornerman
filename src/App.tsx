// The flow: title → three rounds with a corner between them → result, plus the film room.
import { Component, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { FighterLibrary, Signature } from '../shared/contracts'
import { createArena } from './arena'
import { type Carry, type FightState, newBout, type Round } from './engine/fight'
import { createPose, type PoseReading, type PoseSource, type PoseStatus } from './input/pose'
import { Corner } from './screens/Corner'
import { Fight } from './screens/Fight'
import { FilmRoom } from './screens/FilmRoom'
import { Result } from './screens/Result'
import { type Loading, Title } from './screens/Title'
import { pickMove, useWhatIfs, type WhatIfStore } from './whatIfs'

const params = new URLSearchParams(location.search)
// ?fixture plays the stand-in clips, ?seed=7 repeats a bout, ?pose=debug shows what the camera measures.
const LIBRARY = params.has('fixture') ? '/library-fixture' : '/library'

interface Bout {
  id: number
  input: 'camera' | 'keyboard'
}

type Screen =
  | { name: 'title' }
  | { name: 'film' }
  | { name: 'fight'; bout: Bout; round: Round; carry: Carry; chosen: string | null; corner: string[] }
  | { name: 'corner'; bout: Bout; round: Round; carry: Carry; chosen: string | null }
  | { name: 'result'; bout: Bout; state: FightState }

export function App() {
  const [arena] = useState(() => createArena(LIBRARY))
  const [library, setLibrary] = useState<FighterLibrary | null>(null)
  const [loading, setLoading] = useState<Loading>({ done: 0, total: 16 })
  const [screen, setScreen] = useState<Screen>({ name: 'title' })
  const { store, items } = useWhatIfs()
  const { camera, startCamera, stopCamera } = useCamera()
  const bouts = useRef(0)

  useEffect(() => {
    arena
      .load((done, total) => setLoading({ done, total }))
      .then(
        (loaded) => {
          setLibrary(loaded)
          setLoading(null)
        },
        () => setLoading('failed'),
      )
  }, [arena])

  const move = screen.name === 'fight' ? pickMove(items, screen.chosen, screen.corner) : undefined
  const signature = useSignature(store, move?.view.id, move?.view.attack ?? null, move?.view.text ?? '')

  const fight = (input: Bout['input']) => {
    if (input === 'keyboard') stopCamera()
    const seed = Number(params.get('seed') ?? Date.now())
    const bout = { id: ++bouts.current, input }
    setScreen({ name: 'fight', bout, round: 1, carry: newBout(seed), chosen: null, corner: [] })
  }
  const toTitle = () => {
    stopCamera()
    setScreen({ name: 'title' })
  }
  const toFilm = () => {
    stopCamera()
    setScreen({ name: 'film' })
  }

  const view = () => {
    if (screen.name === 'film') return <FilmRoom store={store} items={items} onBack={toTitle} />
    if (screen.name === 'title' || !library)
      return (
        <Title
          arena={arena}
          loading={loading}
          camera={camera}
          onCamera={startCamera}
          onCameraStop={stopCamera}
          onFight={fight}
          onFilm={toFilm}
        />
      )
    if (screen.name === 'fight') {
      const { bout, round, carry } = screen
      return (
        <Fight
          key={`${bout.id}-${round}`}
          round={round}
          carry={carry}
          library={library}
          signature={signature}
          input={bout.input}
          arena={arena}
          camera={camera}
          onLeave={toTitle}
          onRoundEnd={(state) => {
            if (state.phase === 'boutOver') return setScreen({ name: 'result', bout, state })
            const { you, him, hits, landed, dodged, seed } = state
            const next = (state.round + 1) as Round
            const kept = { you, him, hits, landed, dodged, seed, signature: null }
            setScreen({ name: 'corner', bout, round: next, carry: kept, chosen: null })
          }}
        />
      )
    }
    if (screen.name === 'corner')
      return (
        <Corner
          key={`${screen.bout.id}-${screen.round}`}
          nextRound={screen.round}
          hits={screen.carry.hits}
          library={library}
          store={store}
          items={items}
          chosenKey={screen.chosen}
          onChoose={(chosen) => setScreen({ ...screen, chosen })}
          onStart={(corner) => setScreen({ ...screen, name: 'fight', corner })}
        />
      )
    return (
      <Result
        state={screen.state}
        name={library.name}
        arena={arena}
        onAgain={() => fight(screen.bout.input)}
        onFilm={toFilm}
      />
    )
  }

  return (
    <Boundary key={screen.name} onReset={toTitle}>
      {view()}
    </Boundary>
  )
}

/** The player's move with its video, once both are there. */
function useSignature(
  store: WhatIfStore,
  id: string | undefined,
  attack: Signature['attack'] | null,
  label: string,
): Signature | null {
  const [signature, setSignature] = useState<Signature | null>(null)
  useEffect(() => {
    if (!id || !attack) return
    let gone = false
    store.video(id).then(
      (video) => {
        if (!gone) setSignature({ whatIfId: id, attack, label, video })
      },
      () => {},
    )
    return () => {
      gone = true
    }
  }, [store, id, attack, label])
  return signature && signature.whatIfId === id ? signature : null
}

let readout: HTMLPreElement | null = null
function showReading({ dx, dy, wrists, moves }: PoseReading) {
  if (!readout) {
    readout = document.createElement('pre')
    readout.className = 'pose-debug'
    document.body.append(readout)
  }
  const n = (value: number) => value.toFixed(2).padStart(5)
  const read = Object.entries(moves).map(([move, count]) => `${move} ${count}`)
  readout.textContent = `dx ${n(dx)}  dy ${n(dy)}  wrists ${n(wrists[0])} ${n(wrists[1])}  |  ${read.join('  ') || 'no moves yet'}`
}

/** One camera, started on the title screen and kept until the player leaves the fight. */
function useCamera() {
  const [device, setDevice] = useState<{ video: HTMLVideoElement; source: PoseSource } | null>(null)
  const [status, setStatus] = useState<PoseStatus | null>(null)
  const current = useRef(device)

  const startCamera = useCallback(() => {
    if (!current.current) {
      const video = document.createElement('video')
      const debug = params.get('pose') === 'debug' ? showReading : undefined
      current.current = { video, source: createPose(video, setStatus, debug) }
      setDevice(current.current)
    }
    current.current.source.start(() => {})
  }, [])
  const stopCamera = useCallback(() => {
    current.current?.source.stop()
    current.current = null
    setDevice(null)
    setStatus(null)
  }, [])

  return { camera: device && { ...device, status }, startCamera, stopCamera }
}

class Boundary extends Component<{ children: ReactNode; onReset(): void }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="gallery">
        <h1 className="display">Something went wrong</h1>
        <div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              this.setState({ failed: false })
              this.props.onReset()
            }}
          >
            Back to title
          </button>
        </div>
      </main>
    )
  }
}
