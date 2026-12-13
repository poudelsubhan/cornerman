import { describe, expect, it, vi } from 'vitest'
import type { FighterLibrary } from '../shared/contracts'
import { newBout } from './engine/fight'
import { createFightDriver, type FightView } from './useFight'

const clip = { file: 'x.mp4', startAt: 0.083, endAt: 2.5 }
const library = { clips: { win: clip, lose: clip } } as unknown as FighterLibrary

function start(round: 1 | 2 = 1) {
  const calls: string[] = []
  let mark: (m: 'tell' | 'decide' | 'counterAt' | 'end') => void = () => {}
  let view = {} as FightView // the driver publishes as soon as it is made
  const end = vi.fn()
  const driver = createFightDriver({
    round,
    carry: newBout(1),
    library,
    stage: {
      cut: (id) => void calls.push(`cut ${id}`),
      prepare: (ids) => void calls.push(`prepare ${ids.join()}`),
      onMark: (callback) => {
        mark = callback
      },
      pause: () => void calls.push('pause'),
      resume: () => void calls.push('resume'),
      addClip: (id) => void calls.push(`add ${id}`),
    },
    sound: { play: (name) => void calls.push(`sound ${name}`) },
    show: (next) => {
      view = next
    },
    impact: (on) => void calls.push(`impact ${on}`),
    end,
  })
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.05) driver.tick(0.05)
  }
  return { driver, calls, run, end, mark: (m: Parameters<typeof mark>[0]) => mark(m), view: () => view }
}

describe('fight driver', () => {
  it('holds the round banner, then runs a punch and its effects in order', () => {
    const fight = start()
    expect(fight.view().intro).toBe(true)
    fight.run(1.6)
    expect(fight.calls).toEqual(['cut intro', 'sound bell', 'cut guard'])
    fight.calls.length = 0
    fight.run(2.1)
    expect(fight.calls).toEqual(['cut tell-jab', 'prepare hit-jab,dodge-jab'])
    fight.calls.length = 0
    fight.mark('tell')
    fight.mark('decide')
    expect(fight.calls).toEqual(['cut hit-jab', 'impact you', 'sound punch_you'])
    expect(fight.view().hitLine).toBe("You didn't move.")
  })

  it('shows a read move at once', () => {
    const fight = start()
    fight.run(3.7)
    fight.mark('tell')
    fight.driver.action('duck')
    expect(fight.view().arrow).toMatchObject({ action: 'duck' })
    expect(fight.calls).toContain('sound whoosh')
    fight.mark('decide')
    expect(fight.view().hitLine).toBe('You ducked. It was a jab.')
    fight.run(0.5)
    expect(fight.view().arrow).toBeNull()
  })

  it('stops the clock and the input while paused', () => {
    const fight = start()
    fight.run(2)
    const clock = fight.view().state.clock
    fight.driver.pause(true)
    fight.run(10)
    fight.driver.action('duck')
    expect(fight.view().state.clock).toBe(clock)
    expect(fight.view().arrow).toBeNull()
    fight.driver.pause(false)
    expect(fight.calls.slice(-2)).toEqual(['pause', 'resume'])
  })

  it('accepts a move that arrives mid-punch, once', () => {
    const fight = start()
    fight.run(3.7)
    const move = { whatIfId: 'a', attack: 'jab' as const, label: 'duck', video: new Blob() }
    fight.driver.signature(move)
    fight.driver.signature(move)
    expect(fight.calls.filter((c) => c === 'add whatif:a')).toHaveLength(1)
    expect(fight.view().newMove).toBe(true)
    fight.mark('tell')
    fight.driver.action('signature')
    fight.mark('decide')
    expect(fight.calls).toContain('cut whatif:a')
    expect(fight.view().state.signature?.usesLeft).toBe(1)
  })

  it('reports the end of the round once', () => {
    const fight = start()
    for (let i = 0; i < 1000 && fight.end.mock.calls.length === 0; i++) {
      fight.run(1)
      fight.mark('tell')
      fight.driver.action(
        ['slipRight', 'slipLeft', 'duck'][
          ['jab', 'cross', 'hook'].indexOf(fight.view().state.attack ?? 'jab')
        ] as 'duck',
      )
      fight.mark('decide')
      fight.mark('end')
    }
    fight.run(5)
    expect(fight.end).toHaveBeenCalledTimes(1)
    expect(fight.end.mock.calls[0]?.[0]).toMatchObject({ phase: 'roundOver' })
  })
})
