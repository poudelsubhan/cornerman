import { describe, expect, it } from 'vitest'
import { createMarkTracker } from './marks'

describe('mark tracker', () => {
  it('fires every mark once, in order, when frames are skipped', () => {
    const track = createMarkTracker([
      ['end', 5],
      ['tell', 1.2],
      ['decide', 2.3],
    ])
    expect(track(1)).toEqual([])
    expect(track(3)).toEqual(['tell', 'decide'])
    expect(track(3)).toEqual([])
    expect(track(Number.POSITIVE_INFINITY)).toEqual(['end'])
  })

  it('starts again on a new cut', () => {
    const marks: ['end', number][] = [['end', 1]]
    expect(createMarkTracker(marks)(2)).toEqual(['end'])
    expect(createMarkTracker(marks)(2)).toEqual(['end'])
  })
})
