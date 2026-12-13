import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { Action, FighterLibrary, Signature } from '../../shared/contracts'
import type { Arena } from '../arena'
import { HealthBar } from '../components/HealthBar'
import { Host } from '../components/Host'
import { Icon } from '../components/Icon'
import type { Carry, FightState, Round } from '../engine/fight'
import { createKeyboard } from '../input/keyboard'
import type { PoseSource, PoseStatus } from '../input/pose'
import { PUNCH } from '../punches'
import { type FightView, useFight } from '../useFight'
import { useFocus } from '../useFocus'

export interface Camera {
  video: HTMLVideoElement
  source: PoseSource
  status: PoseStatus | null
}

const NO_CAMERA = "We can't see a camera. You can fight with the keyboard."
const ARROW: Record<Action, { dir: string; turn: number }> = {
  slipRight: { dir: 'right', turn: 0 },
  duck: { dir: 'down', turn: 90 },
  slipLeft: { dir: 'left', turn: 180 },
  counter: { dir: 'up', turn: -90 },
  signature: { dir: 'sig', turn: 0 },
}
const KEY_GUIDE: [string[], string][] = [
  [['←', '→'], 'Slip left, slip right'],
  [['↓'], 'Duck'],
  [['Space'], 'Counter'],
  [['Enter'], 'Your move'],
]

export const clockText = (seconds: number) => {
  const whole = Math.ceil(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export function Fight({
  round,
  carry,
  library,
  signature,
  input,
  arena,
  camera,
  onRoundEnd,
  onLeave,
}: {
  round: Round
  carry: Carry
  library: FighterLibrary
  signature: Signature | null
  input: 'camera' | 'keyboard'
  arena: Arena
  camera: Camera | null
  onRoundEnd(state: FightState): void
  onLeave(): void
}) {
  const [paused, setPaused] = useState<'plain' | 'camera' | null>(() => (document.hidden ? 'plain' : null))
  const [usingCamera, setUsingCamera] = useState(input === 'camera')
  const stageRef = useFocus<HTMLDivElement>(!paused)
  const lastFlash = useRef(0)

  const { view, driver } = useFight({
    round,
    carry,
    library,
    stage: arena.stage,
    sound: arena.sound,
    end: onRoundEnd,
    impact(on) {
      const stage = stageRef.current
      // At most one flash a second.
      if (on !== 'you' || !stage || performance.now() - lastFlash.current < 1000) return
      lastFlash.current = performance.now()
      stage.classList.remove('hit')
      void stage.offsetWidth // restarts the animation
      stage.classList.add('hit')
    },
  })

  useEffect(() => {
    if (signature) driver.current?.signature(signature)
  }, [signature, driver])

  useEffect(() => {
    driver.current?.pause(paused !== null)
    arena.sound.mute(paused !== null)
  }, [paused, driver, arena])

  useEffect(() => {
    arena.sound.crowd(true)
    return () => {
      arena.sound.crowd(false)
      arena.sound.mute(false)
      arena.stage.resume() // leaving from the pause screen must not leave the video stopped
    }
  }, [arena])

  // The keyboard works in both modes.
  useEffect(() => {
    const keyboard = createKeyboard(window)
    keyboard.start((action) => driver.current?.action(action))
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      setPaused((now) => now ?? 'plain')
    }
    const onHide = () => {
      if (document.hidden) setPaused((now) => now ?? 'plain')
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      keyboard.stop()
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [driver])

  const source = camera?.source
  useEffect(() => {
    if (!usingCamera || !source) return
    source.start((action) => driver.current?.action(action))
    return () => source.start(() => {})
  }, [usingCamera, source, driver])

  useEffect(() => {
    if (usingCamera && camera?.status === 'no_camera') setPaused('camera')
  }, [usingCamera, camera?.status])

  const resume = () => {
    if (paused === 'camera') setUsingCamera(false)
    setPaused(null)
  }
  const state = view?.state
  const low = state !== undefined && state.clock < 10
  const move = state?.signature

  return (
    <main className="fight">
      <section className="stage" ref={stageRef} tabIndex={-1} aria-label={`Fight. Round ${round}.`}>
        <div className="shaker">
          <div className="media">
            <Host node={arena.host} />
          </div>
        </div>
        {state && (
          <div className="hud">
            <HealthBar side="you" name="You" value={state.you}>
              {move && move.usesLeft > 0 && (
                <span className="sig-chip">
                  <Icon name="check" />
                  Your move: {PUNCH[move.attack].word} · {move.usesLeft} left
                </span>
              )}
            </HealthBar>
            <div className={`clockbox ${low ? 'low' : ''}`}>
              <span className="round display">Round {round}</span>
              <span className="clock num">{clockText(state.clock)}</span>
            </div>
            <HealthBar side="him" name={library.name} value={state.him} />
          </div>
        )}
        {state?.phase === 'signature' && <p className="sim-tag">Simulation</p>}
        <Caption view={view} round={round} />
        {view?.arrow && <Arrow key={view.arrow.n} action={view.arrow.action} />}
        {view?.intro && <p className="banner display">Round {round}</p>}
        {usingCamera && camera && (
          <div className="cam">
            <div className="media mirrored" style={{ aspectRatio: '4 / 3' }}>
              <Host node={camera.video} />
            </div>
            {camera.status === 'no_person' && (
              <p className="cam-state is-alert" role="status">
                <Icon name="alert" />
                Step into view.
              </p>
            )}
          </div>
        )}
        {!usingCamera && round === 1 && !paused && (
          <dl className="keys" aria-label="Keys">
            <Key name="←">Slip left</Key>
            <Key name="→">Slip right</Key>
            <Key name="↓">Duck</Key>
            <Key name="Space">Counter</Key>
            <Key name="Enter">Your move</Key>
            <Key name="Esc">Pause</Key>
          </dl>
        )}
        <div className="flash" />
      </section>
      {paused && <Pause lostCamera={paused === 'camera'} onResume={resume} onLeave={onLeave} />}
    </main>
  )
}

function Caption({ view, round }: { view: FightView | null; round: Round }) {
  const { state, newMove, hitLine } = view ?? {}
  let caption: { kind: string; text: string } | null = null
  if (newMove) caption = { kind: 'mine', text: 'New move ready: hands up' }
  else if (state?.phase === 'tell' && state.windowOpen && state.attack) {
    const coming = state.signature?.attack === state.attack && state.signature.usesLeft > 0
    if (coming) caption = { kind: 'mine', text: 'Hands up for your move' }
    else if (round === 1) caption = { kind: 'tell', text: PUNCH[state.attack].tell }
  } else if (hitLine && (state?.phase === 'hit' || state?.phase === 'guard')) {
    caption = { kind: '', text: hitLine }
  }
  return (
    <p className={caption ? `caption ${caption.kind}` : 'sr-only'} role="status">
      {caption?.text}
    </p>
  )
}

function Arrow({ action }: { action: Action }) {
  const { dir, turn } = ARROW[action]
  const path =
    action === 'signature'
      ? 'M50 80V30M30 48l20-20 20 20M18 50a32 32 0 1 0 64 0a32 32 0 1 0-64 0'
      : 'M20 50h60M55 25l25 25-25 25'
  return (
    <svg className="arrow" data-dir={dir} viewBox="0 0 100 100" aria-hidden="true">
      <g transform={`rotate(${turn} 50 50)`}>
        <path className="halo" d={path} />
        <path className="line" d={path} />
      </g>
    </svg>
  )
}

function Key({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt>
        <kbd>{name}</kbd>
      </dt>
      <dd>{children}</dd>
    </>
  )
}

function Pause({
  lostCamera,
  onResume,
  onLeave,
}: {
  lostCamera: boolean
  onResume(): void
  onLeave(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="paused"
      onCancel={(event) => {
        event.preventDefault()
        onResume()
      }}
    >
      <h2 id="paused" className="display">
        Paused
      </h2>
      {lostCamera && (
        <p className="error-line">
          <Icon name="alert" />
          <span>{NO_CAMERA}</span>
        </p>
      )}
      <dl className="keys-list">
        {KEY_GUIDE.map(([keys, meaning]) => (
          <Key key={meaning} name={keys.join(' ')}>
            {meaning}
          </Key>
        ))}
      </dl>
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={onResume}>
          {lostCamera ? 'Fight with keyboard' : 'Resume'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onLeave}>
          Leave fight
        </button>
      </div>
    </dialog>
  )
}
