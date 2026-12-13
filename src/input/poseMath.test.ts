import { describe, expect, it } from 'vitest'
import type { Action } from '../../shared/contracts'
import { calibrate, createDetector, type Landmarks } from './poseMath'

const S = 100
const FRAME_MS = 33

interface Body {
  nose?: [number, number] // offset from guard, in S
  left?: [number, number] // wrist, offset from its guard place
  right?: [number, number]
}

function body({ nose = [0, 0], left = [0, 0], right = [0, 0] }: Body = {}): Landmarks {
  const points: Landmarks = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }))
  const set = (i: number, x: number, y: number) => {
    points[i] = { x, y, visibility: 1 }
  }
  set(0, 320 + nose[0] * S, 200 + nose[1] * S)
  set(11, 370, 290)
  set(12, 270, 290)
  set(15, 350 + left[0] * S, 260 + left[1] * S)
  set(16, 290 + right[0] * S, 260 + right[1] * S)
  return points
}

/** Plays poses at camera rate, moving from one to the next over `ms`. */
function play(steps: { to: Body; ms: number; hold?: number }[]): Action[] {
  const calibration = calibrate(Array.from({ length: 30 }, () => body()))
  if (!calibration) throw new Error('not calibrated')
  const detect = createDetector(calibration)
  const fired: Action[] = []
  let time = 0
  let from: Required<Body> = { nose: [0, 0], left: [0, 0], right: [0, 0] }
  const show = (pose: Body) => {
    const action = detect(body(pose), time)
    if (action) fired.push(action)
    time += FRAME_MS
  }
  for (let i = 0; i < 5; i++) show(from)
  for (const step of steps) {
    const to = { nose: [0, 0], left: [0, 0], right: [0, 0], ...step.to } as Required<Body>
    const mix = (a: [number, number], b: [number, number], k: number): [number, number] => [
      a[0] + (b[0] - a[0]) * k,
      a[1] + (b[1] - a[1]) * k,
    ]
    const frames = Math.max(1, Math.round(step.ms / FRAME_MS))
    for (let i = 1; i <= frames; i++) {
      const k = i / frames
      show({
        nose: mix(from.nose, to.nose, k),
        left: mix(from.left, to.left, k),
        right: mix(from.right, to.right, k),
      })
    }
    for (let t = 0; t < (step.hold ?? 300); t += FRAME_MS) show(to)
    from = to
  }
  return fired
}

// Slow enough that a returning fist is not read as a second punch (the game takes one counter per dodge anyway).
const back = { to: {}, ms: 700 }

describe('calibration', () => {
  it('fails if the head moves', () => {
    const moving = Array.from({ length: 30 }, (_, i) => body({ nose: [i % 2 ? 0.2 : -0.2, 0] }))
    expect(calibrate(moving)).toBeNull()
  })

  it('measures the shoulders', () => {
    expect(calibrate([body()])?.shoulderWidth).toBe(S)
  })
})

describe('moves', () => {
  it.each([
    ['slipRight', { nose: [-0.6, 0] }], // the player's right is image-left
    ['slipLeft', { nose: [0.6, 0] }],
    ['duck', { nose: [0, 0.8] }],
    ['signature', { left: [0, -1.5], right: [0, -1.5] }],
    ['counter', { left: [0, -0.3], right: [1.1, -0.2] }],
  ] as [Action, Body][])('%s fires once, even held, and again after coming back', (action, pose) => {
    const punch = action === 'counter' ? { ...pose, left: [0, 0] as [number, number] } : pose
    expect(play([{ to: punch, ms: 150, hold: 800 }])).toEqual([action])
    expect(
      play([{ to: punch, ms: 150 }, back, { to: punch, ms: 150 }]).filter((a) => a === action),
    ).toHaveLength(2)
  })

  it('counts each move it reads, for the camera test', () => {
    const calibration = calibrate([body()])
    if (!calibration) throw new Error('not calibrated')
    const detect = createDetector(calibration)
    for (const [time, nose] of [0, 0.8, 0, 0.8].entries()) {
      // Held long enough for the smoothing to arrive.
      for (let frame = 0; frame < 10; frame++)
        detect(body({ nose: [0, nose] }), (time * 10 + frame) * FRAME_MS)
    }
    expect(detect.reading.moves).toEqual({ duck: 2 })
  })

  it('takes a duck with some sideways drift as a duck', () => {
    expect(play([{ to: { nose: [0.3, 0.8] }, ms: 200 }])).toEqual(['duck'])
  })

  it('does not count raised hands as a punch', () => {
    expect(
      play([
        { to: { left: [0, -1.5], right: [0, -1.5] }, ms: 120, hold: 500 },
        { to: {}, ms: 120 },
      ]),
    ).toEqual(['signature'])
  })

  it('fires nothing for a minute of standing with a little noise', () => {
    let seed = 1
    const noise = () => {
      seed = (seed * 48271) % 2147483647
      return (seed / 2147483647 - 0.5) * 0.1 // ±0.05 S
    }
    const steps = Array.from({ length: 1800 }, () => ({
      to: { nose: [noise(), noise()], left: [noise(), noise()], right: [noise(), noise()] } as Body,
      ms: FRAME_MS,
      hold: 0,
    }))
    expect(play(steps)).toEqual([])
  })
})
