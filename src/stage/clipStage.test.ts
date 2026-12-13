import { afterEach, expect, it, vi } from 'vitest'
import type { Mark } from '../engine/fight'
import { ClipStage } from './clipStage'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A stage whose videos never load: what a broken file looks like. */
function brokenStage() {
  vi.useFakeTimers()
  vi.stubGlobal('HTMLMediaElement', { HAVE_METADATA: 1 })
  vi.stubGlobal('document', {
    createElement: () =>
      Object.assign(new EventTarget(), {
        style: {} as Record<string, string>,
        readyState: 0,
        currentTime: 0,
        pause() {},
      }),
  })
  const stage = new ClipStage({ append() {} } as unknown as HTMLElement)
  const marks: Mark[] = []
  stage.onMark((mark) => marks.push(mark))
  stage.addClip('whatif:a', new Blob())
  return { stage, marks }
}

it('ends a simulated clip that never gets on screen, so the round goes on', () => {
  const { stage, marks } = brokenStage()
  stage.cut('whatif:a', { rate: 1, fadeMs: 0 })
  vi.advanceTimersByTime(2999)
  expect(marks).toEqual([])
  vi.advanceTimersByTime(1)
  expect(marks).toEqual(['end'])
})

it('waits while paused, and says nothing once another clip is wanted', () => {
  const { stage, marks } = brokenStage()
  stage.cut('whatif:a', { rate: 1, fadeMs: 0 })
  stage.pause()
  vi.advanceTimersByTime(10_000)
  expect(marks).toEqual([])
  stage.addClip('guard', new Blob())
  stage.cut('guard', { rate: 1, fadeMs: 0 })
  vi.advanceTimersByTime(10_000)
  expect(marks).toEqual([])
})
