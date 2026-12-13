import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cropAround,
  frameTimes,
  letterbox,
  reviewRequest,
  sameShot,
  sheetCount,
  startFrame,
} from './filmFrames'

/** A video that takes a moment to seek, and canvases that note which second they were drawn at. */
function fakePage(shade: (at: number, x: number, y: number) => number = () => 0) {
  const drawn: number[] = []
  const video = Object.assign(new EventTarget(), { videoWidth: 640, videoHeight: 360, at: 0 })
  Object.defineProperty(video, 'currentTime', {
    set(time: number) {
      setTimeout(() => {
        video.at = time
        video.dispatchEvent(new Event('seeked'))
      })
    },
  })
  const getImageData = (_x: number, _y: number, width: number, height: number) => ({
    data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) =>
      shade(video.at, Math.floor(i / 4) % width, Math.floor(i / 4 / width)),
    ),
  })
  const context = new Proxy({ getImageData } as Record<string, unknown>, {
    get: (target, key) =>
      key === 'drawImage' ? () => drawn.push(video.at) : (target[key as string] ?? (() => {})),
  })
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => context,
      toDataURL: () => 'data:,x',
      toBlob: (done: (blob: Blob) => void) => done(new Blob()),
    }),
  })
  return { video: video as unknown as HTMLVideoElement, drawn }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('draws the reference picture on the frame the boxer was marked on', async () => {
  const { video, drawn } = fakePage()
  await reviewRequest(video, [2, 2.125], { x: 0.5, y: 0.5, at: 9 }, new AbortController().signal)
  expect(drawn).toEqual([9, 2, 2.125])
})

it('reads one frame at a time from the same video', async () => {
  const { video, drawn } = fakePage()
  await Promise.all([startFrame(video, 1, { x: 0, y: 0 }), startFrame(video, 2, { x: 0, y: 0 })])
  expect(drawn).toEqual([1, 2])
})

describe('camera shots', () => {
  it('end before a cut and begin after one', async () => {
    const { video } = fakePage((at) => (at < 1 ? 0 : 200))
    expect(await sameShot(video, 0.5, 0, 2)).toEqual({ start: 0, end: 0.875 })
    expect(await sameShot(video, 1.5, 0.5, 2)).toEqual({ start: 1, end: 2 })
  })

  it('are not broken by a moving camera', async () => {
    // Stripes that slide a quarter of the picture at every frame: everything moves, no colour changes.
    const { video } = fakePage((at, x) => ((x + Math.round(at * 8) * 16) % 64 < 32 ? 0 : 200))
    expect(await sameShot(video, 0.5, 0, 2)).toEqual({ start: 0, end: 2 })
  })
})

describe('film frames', () => {
  it('takes 8 frames a second, 96 at most, 6 to a sheet', () => {
    expect(frameTimes(2, 3)).toHaveLength(8)
    expect(frameTimes(2, 3).slice(0, 2)).toEqual([2, 2.125])
    expect(sheetCount(8)).toBe(2)
    expect(frameTimes(0, 12)).toHaveLength(96)
    expect(frameTimes(0, 30)).toHaveLength(96)
    expect(sheetCount(96)).toBe(16)
  })

  it('crops a portrait clip around the boxer, inside the picture', () => {
    const crop = cropAround(720, 1280, { x: 0.5, y: 0.5 })
    expect(crop.width).toBe(720)
    expect(crop.height).toBeCloseTo(720 * (704 / 1248))
    expect(crop.y).toBeCloseTo((1280 - crop.height) / 2)
    expect(cropAround(720, 1280, { x: 0, y: 1 }).y).toBeCloseTo(1280 - crop.height)
    expect(cropAround(720, 1280, { x: 0, y: 0 })).toMatchObject({ x: 0, y: 0 })
  })

  it('trims the top and bottom of a 4:3 clip and the sides of a wide one', () => {
    const tall = cropAround(640, 480, { x: 1, y: 0.5 })
    expect(tall.width).toBe(640)
    expect(tall.height).toBeCloseTo(640 * (704 / 1248))
    const wide = cropAround(2400, 1000, { x: 1, y: 0.5 })
    expect(wide.height).toBe(1000)
    expect(wide.x).toBeCloseTo(2400 - wide.width)
  })

  it('fits a frame whole inside a sheet cell', () => {
    expect(letterbox(640, 480, 624, 352)).toMatchObject({ y: 0, height: 352 })
    expect(letterbox(1920, 1080, 624, 352).x).toBeCloseTo(0, 0)
  })
})
