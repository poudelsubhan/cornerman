// Turns pose landmarks into moves. Pure: all points are pixels in the raw, unmirrored camera image,
// so the player's right is image-left.
import type { Action } from '../../shared/contracts'

/** Every threshold, in one place so it can be tuned. Distances are in shoulder widths (S). */
export const POSE = {
  smoothing: 0.6, // weight of the newest point
  minVisibility: 0.6,
  calibrationFrames: 30,
  maxCalibrationDrift: 0.15, // S
  raiseAbove: 0.5, // S above the nose
  raiseMs: 100,
  duckAt: 0.45,
  duckReset: 0.2,
  slipAt: 0.35,
  slipReset: 0.2,
  punchSpeed: 3, // S per second
  otherWristSpeed: 1.5, // above this both hands are moving, which is not a punch
  punchWindowMs: 80,
  punchRearmMs: 250,
  staleMs: 500, // after a gap this long, old points are forgotten
}

export interface Point {
  x: number
  y: number
  visibility: number
}
/** MediaPipe's pose indices. */
export type Landmarks = Point[]
const NOSE = 0
const SHOULDERS = [11, 12] as const
const WRISTS = [15, 16] as const

export interface Calibration {
  x: number // nose
  y: number
  shoulderWidth: number
}

export function isGoodFrame(points: Landmarks): boolean {
  return [NOSE, ...SHOULDERS].every((i) => (points[i]?.visibility ?? 0) > POSE.minVisibility)
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y)

/** null if the head moved too much to trust the average. */
export function calibrate(frames: Landmarks[]): Calibration | null {
  const good = frames.filter(isGoodFrame)
  if (good.length === 0) return null
  const mean = (value: (points: Landmarks) => number) =>
    good.reduce((sum, points) => sum + value(points), 0) / good.length
  const at = (points: Landmarks, i: number) => points[i] as Point
  const calibration = {
    x: mean((p) => at(p, NOSE).x),
    y: mean((p) => at(p, NOSE).y),
    shoulderWidth: mean((p) => distance(at(p, SHOULDERS[0]), at(p, SHOULDERS[1]))),
  }
  const drift = Math.max(...good.map((p) => distance(at(p, NOSE), calibration)))
  return drift > POSE.maxCalibrationDrift * calibration.shoulderWidth ? null : calibration
}

type HeadMove = 'duck' | 'slipLeft' | 'slipRight'

export function createDetector(calibration: Calibration) {
  const S = calibration.shoulderWidth
  const smoothed = new Map<number, { x: number; y: number }>()
  const history = new Map<number, { t: number; x: number; y: number }[]>()
  let lastTime = Number.NEGATIVE_INFINITY
  let head: HeadMove | null = null
  let raisedSince: number | null = null
  let raised = false // the signature has fired and the hands are not down yet
  let punchReadyAt = 0
  /** For ?pose=debug: the last measurements, and every move read, so false ones can be counted. */
  const reading = {
    dx: 0,
    dy: 0,
    wrists: [0, 0] as [number, number],
    moves: {} as Partial<Record<Action, number>>,
  }

  function point(points: Landmarks, i: number): { x: number; y: number } | null {
    const raw = points[i]
    if (!raw || raw.visibility <= POSE.minVisibility) return null
    const old = smoothed.get(i) ?? raw
    const next = {
      x: POSE.smoothing * raw.x + (1 - POSE.smoothing) * old.x,
      y: POSE.smoothing * raw.y + (1 - POSE.smoothing) * old.y,
    }
    smoothed.set(i, next)
    return next
  }

  /** Speed of a wrist against its own shoulder over the punch window, in S per second. */
  function wristSpeed(
    side: 0 | 1,
    t: number,
    wrist: { x: number; y: number },
    shoulder: { x: number; y: number },
  ) {
    const now = { t, x: wrist.x - shoulder.x, y: wrist.y - shoulder.y }
    const past = history.get(side) ?? []
    const from = past.findLast((p) => t - p.t >= POSE.punchWindowMs)
    history.set(side, [...past.filter((p) => t - p.t < POSE.staleMs), now])
    return from ? distance(now, from) / S / ((t - from.t) / 1000) : 0
  }

  function read(points: Landmarks, timeMs: number): Action | null {
    if (timeMs - lastTime > POSE.staleMs) {
      smoothed.clear()
      history.clear()
      raisedSince = null
    }
    lastTime = timeMs

    const nose = point(points, NOSE)
    const shoulders = SHOULDERS.map((i) => point(points, i))
    const wrists = WRISTS.map((i) => point(points, i))
    if (!nose || !shoulders[0] || !shoulders[1]) return null

    const speeds = ([0, 1] as const).map((side) => {
      const wrist = wrists[side]
      return wrist ? wristSpeed(side, timeMs, wrist, shoulders[side] as { x: number; y: number }) : 0
    }) as [number, number]

    // Hands up.
    const [left, right] = wrists
    const above = !!left && !!right && [left, right].every((w) => w.y < nose.y - POSE.raiseAbove * S)
    const below = !!left && !!right && [left, right].every((w) => w.y > nose.y)
    if (below) raised = false
    if (!above) raisedSince = null
    else raisedSince ??= timeMs
    let signature = false
    if (!raised && raisedSince !== null && timeMs - raisedSince >= POSE.raiseMs) {
      raised = true
      signature = true
    }

    // Head moves: once one fires, no other fires until it has come back.
    const dx = (nose.x - calibration.x) / S
    const dy = (nose.y - calibration.y) / S
    Object.assign(reading, { dx, dy, wrists: speeds })
    if (head === 'duck' && dy < POSE.duckReset) head = null
    else if (head && head !== 'duck' && Math.abs(dx) < POSE.slipReset) head = null
    let moved: HeadMove | null = null
    if (!head) {
      if (dy > POSE.duckAt) moved = 'duck'
      else if (dx < -POSE.slipAt) moved = 'slipRight'
      else if (dx > POSE.slipAt) moved = 'slipLeft'
    }

    if (signature) return 'signature'
    if (moved) {
      head = moved
      return moved
    }

    // A punch is one wrist moving fast while the other stays put; raising both hands is not one.
    const [fast, slow] = speeds[0] > speeds[1] ? [0, 1] : [1, 0]
    const puncher = wrists[fast]
    if (
      !raised &&
      puncher &&
      puncher.y > nose.y - POSE.raiseAbove * S &&
      speeds[fast as 0 | 1] > POSE.punchSpeed &&
      speeds[slow as 0 | 1] < POSE.otherWristSpeed &&
      timeMs >= punchReadyAt
    ) {
      punchReadyAt = timeMs + POSE.punchRearmMs
      return 'counter'
    }
    return null
  }

  function detect(points: Landmarks, timeMs: number): Action | null {
    const action = read(points, timeMs)
    if (action) reading.moves[action] = (reading.moves[action] ?? 0) + 1
    return action
  }

  return Object.assign(detect, { reading })
}
