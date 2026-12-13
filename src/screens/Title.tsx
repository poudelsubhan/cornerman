import { useEffect, useRef, useState } from 'react'
import type { Arena } from '../arena'
import { Host } from '../components/Host'
import { Icon } from '../components/Icon'
import { useFocus } from '../useFocus'
import type { Camera } from './Fight'

const GUIDE = 'M38 34a12 14 0 1 0 24 0a12 14 0 1 0-24 0M12 100c0-22 14-34 30-36h16c16 2 30 14 30 36'

export type Loading = { done: number; total: number } | 'failed' | null

export function Title({
  arena,
  loading,
  camera,
  onCamera,
  onCameraStop,
  onFight,
  onFilm,
}: {
  arena: Arena
  /** null once every clip is ready. */
  loading: Loading
  camera: Camera | null
  /** Starts the camera for set-up. */
  onCamera(): void
  onCameraStop(): void
  onFight(input: 'camera' | 'keyboard'): void
  onFilm(): void
}) {
  const [step, setStep] = useState<'menu' | 'view' | 'guard' | 'ready'>('menu')
  const status = camera?.status ?? null
  const ready = loading === null
  const heading = useFocus<HTMLHeadingElement>()
  const first = useFocus<HTMLButtonElement>(ready && step === 'menu')
  const attempt = useRef(0)
  const go = useRef(onFight)
  go.current = onFight

  useEffect(() => {
    if (ready && step === 'menu') arena.stage.cut('guard', { rate: 1, fadeMs: 150 })
  }, [ready, step, arena])

  // Calibration starts once a person is seen, and starts again if they moved too much.
  const source = camera?.source
  useEffect(() => {
    if (step !== 'view' || status !== 'ready' || !source) return
    setStep('guard')
    const mine = ++attempt.current
    void source.calibrate().then((ok) => {
      if (mine === attempt.current) setStep(ok ? 'ready' : 'view')
    })
  }, [step, status, source])

  useEffect(() => {
    if (step !== 'ready') return
    const timer = setTimeout(() => go.current('camera'), 1000)
    return () => clearTimeout(timer)
  }, [step])

  const fight = (input: 'camera' | 'keyboard') => {
    attempt.current++
    void arena.sound.unlock()
    if (input === 'keyboard') return onFight(input)
    onCamera()
    setStep('view')
  }
  const back = () => {
    attempt.current++
    onCameraStop()
    setStep('menu')
  }

  return (
    <main className="title">
      <div>
        <h1 className="wordmark display" tabIndex={-1} ref={heading}>
          Cornerman
        </h1>
        <p className="lede">Get hit. See what you should have done. Do it.</p>
        {step === 'menu' ? (
          <>
            <div className="menu">
              <button
                type="button"
                className="btn btn-primary"
                ref={first}
                disabled={!ready}
                onClick={() => fight('camera')}
              >
                Fight with camera
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!ready}
                onClick={() => fight('keyboard')}
              >
                Fight with keyboard
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  void arena.sound.unlock()
                  onFilm()
                }}
              >
                Film room
              </button>
            </div>
            <div className="loading" role="status">
              {loading === 'failed' && (
                <p className="error-line">
                  <Icon name="alert" />
                  <span>The fight clips didn't load. Reload the page to try again.</span>
                </p>
              )}
              {loading && loading !== 'failed' && (
                <>
                  Loading {loading.done} of {loading.total}
                  <div className="bar" aria-hidden="true">
                    <i style={{ width: `${(100 * loading.done) / Math.max(1, loading.total)}%` }} />
                  </div>
                </>
              )}
            </div>
          </>
        ) : (
          <Setup step={step} status={status} onKeyboard={() => fight('keyboard')} onBack={back} />
        )}
      </div>
      <div className="title-media">
        {step !== 'menu' && camera ? (
          <div className="media mirrored camera-big">
            <Host node={camera.video} />
            {status !== 'no_camera' && (
              <svg
                className={`guide ${step === 'ready' ? 'ok' : ''}`}
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path d={GUIDE} />
              </svg>
            )}
          </div>
        ) : (
          <div className="media media-video">{ready && <Host node={arena.host} />}</div>
        )}
      </div>
    </main>
  )
}

function Setup({
  step,
  status,
  onKeyboard,
  onBack,
}: {
  step: 'view' | 'guard' | 'ready'
  status: Camera['status']
  onKeyboard(): void
  onBack(): void
}) {
  const keyboard = useFocus<HTMLButtonElement>(status === 'no_camera' ? 'lost' : 'set-up')
  const back = (
    <button type="button" className="btn-quiet" onClick={onBack}>
      Back
    </button>
  )
  if (status === 'no_camera')
    return (
      <div className="setup">
        <p className="error-line" role="alert">
          <Icon name="alert" />
          <span>We can't see a camera. You can fight with the keyboard.</span>
        </p>
        <div className="row">
          <button type="button" className="btn btn-primary" ref={keyboard} onClick={onKeyboard}>
            Fight with keyboard
          </button>
          {back}
        </div>
      </div>
    )

  const done = { view: 0, guard: 1, ready: 2 }[step]
  return (
    <div className="setup">
      <ol className="pips" aria-hidden="true">
        {[0, 1, 2].map((pip) => (
          <li key={pip} className={step === 'ready' ? 'ok' : pip < done ? 'done' : ''} />
        ))}
      </ol>
      <p role="status">
        {step === 'ready' ? (
          <span className="setup-step ready display is-good">
            <Icon name="check" />
            Ready
          </span>
        ) : (
          <span className="setup-step display">
            {step === 'view' ? 'Stand so your head and shoulders are in view.' : 'Hold your guard.'}
          </span>
        )}
      </p>
      {status === 'no_person' && (
        <p className="error-line">
          <Icon name="alert" />
          <span>Step into view.</span>
        </p>
      )}
      <p className="fine">Your camera stays on this computer.</p>
      <div className="row">
        <button type="button" className="btn btn-secondary" ref={keyboard} onClick={onKeyboard}>
          Fight with keyboard
        </button>
        {back}
      </div>
    </div>
  )
}
