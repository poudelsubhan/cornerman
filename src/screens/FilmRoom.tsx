// The player's own footage: review a boxer, then simulate the fix from just before the mistake.
import {
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { REVIEW_FPS, REVIEW_MAX_SECONDS } from '../../shared/config'
import { type ReviewMoment, ReviewView } from '../../shared/contracts'
import { Icon } from '../components/Icon'
import { WhatIfCard } from '../components/WhatIfCard'
import {
  frameTimes,
  type Marked,
  type Point,
  reviewRequest,
  sameShot,
  startFrame,
  thumbnail,
} from '../filmFrames'
import { useFocus } from '../useFocus'
import { failureFrom, useClipUrl, type WhatIfItem, type WhatIfStore } from '../whatIfs'

const FAILED = "The review didn't finish. Try again, or pick a frame and describe a move yourself."
const SIMULATION_FAILED = "That simulation didn't finish. Try again."
const SEED = 1
const REPLAY_S = 5

const stamp = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`

type Review =
  | { state: 'none' }
  | { state: 'reading'; frames: number }
  | { state: 'failed'; message: string; again: boolean }
  | { state: 'done'; start: number; view: ReviewView; thumbs: string[] }

interface Comparison {
  /** Seconds into the clip the simulation starts from. */
  from: number
  end: number | null // where the replay beside it holds; null until the camera shot is known
  /** Which moment was opened; null for the player's own move. */
  moment: number | null
  /** null while the start frame is on its way; 'lost' if it never got there. */
  key: string | null | 'lost'
}

interface Clip {
  url: string
  /** A second, unseen player on the same file, so reading frames never disturbs the picture. */
  reader: HTMLVideoElement
  duration: number
  width: number
  height: number
}

function openClip(file: File): Promise<Clip> {
  const url = URL.createObjectURL(file)
  const reader = document.createElement('video')
  reader.muted = true
  reader.preload = 'auto'
  return new Promise((done, failed) => {
    reader.onloadeddata = () => {
      const { duration, videoWidth: width, videoHeight: height } = reader
      if (width && Number.isFinite(duration)) done({ url, reader, duration, width, height })
      else failed(new Error('not playable'))
    }
    reader.onerror = () => failed(new Error('not playable'))
    reader.src = url
  }).catch((error: unknown) => {
    URL.revokeObjectURL(url)
    throw error
  }) as Promise<Clip>
}

export function FilmRoom({
  store,
  items,
  onBack,
}: {
  store: WhatIfStore
  items: WhatIfItem[]
  onBack(): void
}) {
  const [clip, setClip] = useState<Clip | null>(null)
  const [badFile, setBadFile] = useState(false)
  const [range, setRange] = useState({ start: 0, end: REVIEW_MAX_SECONDS })
  const [ring, setRing] = useState<Marked | null>(null)
  const [review, setReview] = useState<Review>({ state: 'none' })
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [time, setTime] = useState(0)
  const [typed, setTyped] = useState('')
  const player = useRef<HTMLVideoElement>(null)
  const playUntil = useRef<number | null>(null)
  const asked = useRef(0) // counts comparisons: an older one's late answers are dropped
  const running = useRef<AbortController | null>(null)
  const heading = useFocus<HTMLHeadingElement>()

  useEffect(
    () => () => {
      running.current?.abort()
      if (clip) URL.revokeObjectURL(clip.url)
    },
    [clip],
  )

  /** Drops a review and its answers: they were about another section or boxer. */
  const forget = () => {
    running.current?.abort()
    running.current = null
    asked.current++
    setReview({ state: 'none' })
    setComparison(null)
  }

  const load = async (file: File | undefined) => {
    if (!file) return
    forget()
    setRing(null)
    setBadFile(false)
    try {
      const next = await openClip(file)
      setRange({ start: 0, end: Math.min(next.duration, REVIEW_MAX_SECONDS) })
      setTime(0)
      setClip(next)
    } catch {
      setClip(null)
      setBadFile(true)
    }
  }

  const show = (seconds: number) => {
    playUntil.current = null
    const video = player.current
    if (!video) return
    video.pause()
    video.currentTime = seconds
  }

  /** The other end moves along when the section would be longer than the limit. */
  const changeRange = (end: 'start' | 'end', value: number) => {
    if (!clip) return
    forget()
    const next =
      end === 'start'
        ? { start: value, end: Math.min(Math.max(range.end, value + 0.5), value + REVIEW_MAX_SECONDS) }
        : { start: Math.max(Math.min(range.start, value - 0.5), value - REVIEW_MAX_SECONDS), end: value }
    setRange({ start: Math.max(0, next.start), end: Math.min(clip.duration, next.end) })
    show(end === 'start' ? value : Math.max(0, next.start))
  }

  const place = (point: Point) => {
    forget()
    // The picture holds still, so the ring stays on the boxer it was put on.
    playUntil.current = null
    player.current?.pause()
    const at = player.current?.currentTime ?? range.start
    setRing({ x: Math.min(1, Math.max(0, point.x)), y: Math.min(1, Math.max(0, point.y)), at })
  }
  const click = (event: MouseEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    place({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height })
  }
  const nudge = (event: KeyboardEvent) => {
    const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[
      event.key
    ] as [number, number] | undefined
    if (!step) return
    event.preventDefault()
    // The first press puts the ring in the middle.
    place(ring ? { x: ring.x + step[0], y: ring.y + step[1] } : { x: 0.5, y: 0.5 })
  }

  const runReview = async () => {
    if (!clip || !ring) return
    forget()
    const controller = new AbortController()
    running.current = controller
    const { signal } = controller
    const times = frameTimes(range.start, range.end)
    setReview({ state: 'reading', frames: times.length })
    try {
      const request = await reviewRequest(clip.reader, times, ring, signal)
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal,
      })
      if (!res.ok) throw await failureFrom(res)
      const view = ReviewView.parse(await res.json())
      const thumbs: string[] = []
      for (const moment of view.moments)
        thumbs.push(await thumbnail(clip.reader, range.start + moment.frame / REVIEW_FPS))
      if (!signal.aborted) setReview({ state: 'done', start: range.start, view, thumbs })
    } catch (error) {
      if (signal.aborted) return
      const limit = error instanceof Error && 'code' in error && error.code === 'limit_reached'
      setReview({ state: 'failed', message: limit ? error.message : FAILED, again: !limit })
    }
  }

  /**
   * Asks what `text` would have looked like from `lead` seconds before the second `at`.
   * A camera cut inside that lead shortens it, and the replay beside the answer stops before the next one.
   */
  const simulate = async (at: number, lead: number, text: string, moment: number | null) => {
    if (!clip) return
    player.current?.pause()
    const mine = ++asked.current
    const replaced = () => mine !== asked.current
    const first = Math.max(0, at - lead)
    setComparison({ from: first, end: null, moment, key: null })
    const settle = (change: Partial<Comparison>) => {
      if (!replaced()) setComparison((now) => now && { ...now, ...change })
    }
    try {
      const last = Math.min(clip.duration - 0.05, first + REPLAY_S)
      const shot = await sameShot(clip.reader, at, first, Math.max(first, last))
      const from = shot.start
      settle({ from, end: shot.end })
      const frame = await startFrame(clip.reader, from, ring ?? { x: 0.5, y: 0.5 })
      const res = await fetch('/api/frames', {
        method: 'POST',
        headers: { 'Content-Type': 'image/png' },
        body: frame,
      })
      if (!res.ok) throw await failureFrom(res)
      const { frameId } = (await res.json()) as { frameId: string }
      if (replaced()) return // nobody would see it, so nothing is spent on it
      settle({ key: store.submit({ source: { kind: 'film', frameId }, text, seed: SEED }) })
    } catch {
      settle({ key: 'lost' })
    }
  }

  const momentTime = (moment: ReviewMoment) =>
    review.state === 'done' ? review.start + moment.frame / REVIEW_FPS : 0
  const open = (index: number) => {
    const moment = review.state === 'done' ? review.view.moments[index] : undefined
    if (!moment) return
    void simulate(momentTime(moment), (moment.frame - moment.start) / REVIEW_FPS, moment.whatIf, index)
  }
  const item = items.find((candidate) => candidate.key === comparison?.key)
  const from = comparison?.from ?? time
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void simulate(from, 0, typed, null)
  }

  return (
    <main className={comparison ? 'film comparing' : 'film'}>
      <header className="film-head">
        <button type="button" className="btn-quiet" onClick={onBack}>
          Back to title
        </button>
        <h1 className="display" tabIndex={-1} ref={heading}>
          Film room
        </h1>
      </header>
      <p className="ai-note">
        <Icon name="info" />
        AI feedback from still frames. It can be wrong. Check it with a coach.
      </p>
      {!clip ? (
        <Load badFile={badFile} onFile={load} />
      ) : (
        <div className="film-body">
          <section className="film-main" aria-label="Clip">
            {comparison ? (
              <Compare
                clip={clip}
                from={comparison.from}
                end={comparison.end}
                store={store}
                item={item}
                lost={comparison.key === 'lost'}
                onBack={() => {
                  asked.current++
                  setComparison(null)
                }}
              />
            ) : (
              <>
                <div
                  className="media film-video"
                  style={{
                    aspectRatio: `${clip.width} / ${clip.height}`,
                    width: `min(100%, calc((100vh - 450px) * ${clip.width / clip.height}))`,
                  }}
                  role="application"
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: it takes arrow keys to move the ring
                  tabIndex={0}
                  aria-label={`Clip at ${stamp(time)}. Click the boxer, or move the ring with the arrow keys.`}
                  onClick={click}
                  onKeyDown={nudge}
                >
                  <video
                    ref={player}
                    src={clip.url}
                    muted
                    playsInline
                    preload="auto"
                    onLoadedData={(event) => {
                      event.currentTarget.currentTime = range.start
                    }}
                    onTimeUpdate={(event) => {
                      const video = event.currentTarget
                      setTime(video.currentTime)
                      if (playUntil.current !== null && video.currentTime >= playUntil.current)
                        show(playUntil.current)
                    }}
                  />
                  {ring && (
                    <div className="ring" style={{ left: `${ring.x * 100}%`, top: `${ring.y * 100}%` }} />
                  )}
                </div>
                <Timeline
                  duration={clip.duration}
                  range={range}
                  time={time}
                  locked={review.state === 'reading'}
                  markers={
                    review.state === 'done'
                      ? review.view.moments.map((m) => ({ id: `${m.frame}-${m.kind}`, at: momentTime(m) }))
                      : []
                  }
                  onRange={changeRange}
                  onMoment={open}
                  onPlay={() => {
                    show(range.start)
                    playUntil.current = range.end
                    void player.current?.play()
                  }}
                />
              </>
            )}
            {review.state !== 'reading' && (
              <form className="whatif" onSubmit={submit}>
                <div className="whatif-top">
                  <label htmlFor="film-what-if">What if I…</label>
                  <span className="fine">From the frame at {stamp(from)}</span>
                </div>
                <div className="whatif-row">
                  <input
                    id="film-what-if"
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                    minLength={3}
                    maxLength={140}
                    required
                    autoComplete="off"
                  />
                  <button type="submit" className="btn btn-primary">
                    Simulate
                  </button>
                </div>
              </form>
            )}
          </section>
          <section className="film-side" aria-label="Review">
            {review.state === 'none' && (
              <div className="side-block">
                <p>Pick up to {REVIEW_MAX_SECONDS} seconds, then click the boxer to review.</p>
                <div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!ring}
                    onClick={() => void runReview()}
                  >
                    Review this boxer
                  </button>
                </div>
              </div>
            )}
            {review.state === 'reading' && (
              <div className="side-block" role="status">
                <p className="display" style={{ fontSize: 'var(--text-lg)' }}>
                  Reading {review.frames} frames
                </p>
                <div className="indet" aria-hidden="true">
                  <i />
                </div>
                <div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={forget}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {review.state === 'failed' && (
              <div className="side-block">
                <p className="error-line" role="alert">
                  <Icon name="alert" />
                  <span>{review.message}</span>
                </p>
                {review.again && (
                  <div>
                    <button type="button" className="btn btn-primary" onClick={() => void runReview()}>
                      Try again
                    </button>
                  </div>
                )}
              </div>
            )}
            {review.state === 'done' &&
              (review.view.sure ? (
                <div className="side-block">
                  <p className="watching">
                    <b>Watching: {review.view.boxer}</b>
                    {review.view.cached && <span className="tag-earlier">Reviewed earlier</span>}
                    <button
                      type="button"
                      className="btn-quiet"
                      onClick={() => {
                        forget()
                        setRing(null)
                      }}
                    >
                      Wrong boxer?
                    </button>
                  </p>
                  {review.view.moments.length === 0 ? (
                    <p role="status">Nothing clear to fix in this section. Try another few seconds.</p>
                  ) : (
                    <>
                      <p>{review.view.summary}</p>
                      <ol className="moments">
                        {review.view.moments.map((moment, index) => (
                          <li
                            className={`moment ${comparison?.moment === index ? 'open' : ''}`}
                            key={`${moment.frame}-${moment.kind}`}
                          >
                            <div className="media">
                              <img src={review.thumbs[index]} alt={`Frame ${moment.frame}`} />
                            </div>
                            <div className="moment-body">
                              <p>
                                <span className="moment-num" aria-hidden="true">
                                  {index + 1}
                                </span>{' '}
                                <span className="muted">{stamp(momentTime(moment))}</span>
                              </p>
                              <p>{moment.observation}</p>
                              <p>
                                <b>Fix:</b> {moment.fix}
                              </p>
                              {comparison?.moment !== index && (
                                <div>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    aria-label={`Show me moment ${index + 1}`}
                                    onClick={() => open(index)}
                                  >
                                    Show me
                                  </button>
                                </div>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    </>
                  )}
                </div>
              ) : (
                <div className="side-block">
                  <p className="error-line" role="alert">
                    <Icon name="alert" />
                    <span>We lost track of this boxer. Pick a clearer section.</span>
                  </p>
                </div>
              ))}
          </section>
        </div>
      )}
    </main>
  )
}

function Load({ badFile, onFile }: { badFile: boolean; onFile(file: File | undefined): void }) {
  const picker = useRef<HTMLInputElement>(null)
  const drop = (event: DragEvent) => {
    event.preventDefault()
    onFile(event.dataTransfer.files[0])
  }
  return (
    <div className="film-load">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is extra; the button does the same */}
      <div className="drop" onDragOver={(event) => event.preventDefault()} onDrop={drop}>
        <button type="button" className="btn btn-primary" onClick={() => picker.current?.click()}>
          Load a boxing clip
        </button>
        <input
          ref={picker}
          type="file"
          accept="video/*"
          hidden
          aria-label="Boxing clip"
          onChange={(event: ChangeEvent<HTMLInputElement>) => onFile(event.target.files?.[0])}
        />
        <p>
          The video stays on this computer. Still frames go to Anthropic for feedback and to Reactor for
          simulation. Use footage you have the right to share.
        </p>
        {badFile ? (
          <p className="error-line" role="alert">
            <Icon name="alert" />
            <span>This video format won't play here. Try an MP4.</span>
          </p>
        ) : (
          <p className="fine">Or drop a video file here.</p>
        )}
      </div>
    </div>
  )
}

function Timeline({
  duration,
  range,
  time,
  locked,
  markers,
  onRange,
  onMoment,
  onPlay,
}: {
  duration: number
  range: { start: number; end: number }
  time: number
  locked: boolean
  markers: { id: string; at: number }[]
  onRange(end: 'start' | 'end', value: number): void
  onMoment(index: number): void
  onPlay(): void
}) {
  const at = (seconds: number) => `${(100 * seconds) / duration}%`
  const slider = (end: 'start' | 'end', label: string) => (
    <>
      <label htmlFor={`range-${end}`}>
        {label} <output>{stamp(range[end])}</output>
      </label>
      <input
        id={`range-${end}`}
        type="range"
        min={0}
        max={duration}
        step={0.1}
        value={range[end]}
        disabled={locked}
        onChange={(event) => onRange(end, Number(event.target.value))}
      />
    </>
  )
  return (
    <div className="timeline">
      <div className="track">
        <div className="sel" style={{ left: at(range.start), width: at(range.end - range.start) }} />
        <div className="playhead" style={{ left: at(time) }} />
        {markers.map(({ id, at: seconds }, index) => (
          <button
            type="button"
            className="marker"
            key={id}
            style={{ left: at(seconds) }}
            aria-label={`Moment ${index + 1} at ${stamp(seconds)}`}
            onClick={() => onMoment(index)}
          >
            {index + 1}
          </button>
        ))}
      </div>
      <div className="ends" aria-hidden="true">
        <span>0:00.0</span>
        <span>{stamp(duration)}</span>
      </div>
      <div className="ranges">
        {slider('start', 'Start')}
        {slider('end', 'End')}
        <span className="fine">
          {(range.end - range.start).toFixed(1)} s of {REVIEW_MAX_SECONDS} s
        </span>
        <button type="button" className="btn btn-secondary btn-sm" disabled={locked} onClick={onPlay}>
          Play section
        </button>
      </div>
    </div>
  )
}

function Compare({
  clip,
  from,
  end,
  store,
  item,
  lost,
  onBack,
}: {
  clip: Clip
  from: number
  end: number | null // where the replay holds; null until the camera shot is known
  store: WhatIfStore
  item: WhatIfItem | undefined
  lost: boolean
  onBack(): void
}) {
  const simulated = useClipUrl(store, item?.view)
  const both = useRef<HTMLDivElement>(null)
  const before = useRef<HTMLVideoElement>(null)
  const after = useRef<HTMLVideoElement>(null)

  /** Starts the two together from the same moment. */
  const replay = useCallback(() => {
    for (const [video, at] of [
      [before.current, from],
      [after.current, 0],
    ] as const) {
      if (!video) continue
      video.currentTime = at
      void video.play().catch(() => {}) // taken off the page before it began
    }
  }, [from])

  // The replay holds its last frame at the end of its shot. The simulation, once there, restarts both.
  useEffect(() => {
    if (end === null) return
    both.current?.scrollIntoView({ block: 'nearest' })
    replay()
    let frame = requestAnimationFrame(function watch() {
      const video = before.current
      if (video && !video.paused && video.currentTime >= end) {
        video.pause()
        video.currentTime = end // the pause can land past the cut
        if (!after.current && end > from) replay()
      }
      frame = requestAnimationFrame(watch)
    })
    return () => cancelAnimationFrame(frame)
  }, [end, from, replay])

  return (
    <>
      <div className="compare" ref={both}>
        <figure>
          <figcaption className="display">What happened</figcaption>
          <div className="media media-video">
            <video
              ref={before}
              src={clip.url}
              muted
              playsInline
              preload="auto"
              aria-label={`Your clip from ${stamp(from)}`}
              onLoadedData={(event) => {
                event.currentTarget.currentTime = from
              }}
            />
          </div>
        </figure>
        <figure>
          <figcaption className="display">What it could look like</figcaption>
          <div className={`media media-video ${simulated ? '' : 'dim'}`}>
            {simulated && (
              <video
                ref={after}
                src={simulated}
                muted
                playsInline
                aria-label="Simulated clip"
                onLoadedData={replay}
                onEnded={replay}
              />
            )}
          </div>
        </figure>
      </div>
      {item && <WhatIfCard item={item} store={store} compact />}
      {lost && (
        <p className="error-line" role="alert">
          <Icon name="alert" />
          <span>{SIMULATION_FAILED}</span>
        </p>
      )}
      <div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
          Back to clip
        </button>
      </div>
    </>
  )
}
