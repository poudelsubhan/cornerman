import { describe, expect, it } from 'vitest'
import { cropAround, frameTimes, letterbox, sheetCount } from './filmFrames'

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
