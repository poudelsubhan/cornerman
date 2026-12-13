import { describe, expect, it } from 'vitest'
import { captionFor, LIBRARY_SPEC } from '../scripts/librarySpec'
import { LIBRARY_CLIP_IDS } from '../shared/contracts'
import { cleanText, filmWhatIf, libraryCaption } from './prompts'

describe('libraryCaption', () => {
  it("writes PAN2's seven keys in order", () => {
    expect(Object.keys(JSON.parse(captionFor('tell-jab')))).toEqual([
      'video_style',
      'lighting',
      'perspective_view',
      'subjects_lifecycle',
      'init_frame_visual_description',
      'events',
      'quality',
    ])
  })

  it('covers every library clip from 0 to 5 seconds with no gap', () => {
    for (const clip of LIBRARY_CLIP_IDS) {
      const ranges: string[] = JSON.parse(captionFor(clip)).events.map(
        (e: { time_range_sec: string }) => e.time_range_sec,
      )
      const ends = ranges.map((r) => r.split(' to ').map(Number))
      expect(ends[0]?.[0], clip).toBe(0)
      expect(ends.at(-1)?.[1], clip).toBe(5)
      for (const [i, [from]] of ends.slice(1).entries()) expect(from, clip).toBe(ends[i]?.[1])
    }
    expect(Object.keys(LIBRARY_SPEC)).toHaveLength(16)
  })

  it('refuses events with a gap before any money is spent', () => {
    const events = [
      { from: 0, to: 1, text: 'a' },
      { from: 2, to: 5, text: 'b' },
    ]
    expect(() => libraryCaption({ initialFrame: 'x', events })).toThrow()
  })
})

describe('cleanText', () => {
  it('drops control characters and angle brackets and collapses space', () => {
    expect(cleanText('  duck\n\tunder <|it|>\u0007  ')).toBe('duck under |it|')
  })

  it('refuses text outside 3 to 140 characters', () => {
    expect(cleanText(' <a> ')).toBeNull()
    expect(cleanText('a'.repeat(141))).toBeNull()
    expect(cleanText('a'.repeat(140))).not.toBeNull()
  })

  it('leaves one full stop after the move', () => {
    expect(filmWhatIf('He lifts his right hand.')).not.toContain('..')
  })
})
