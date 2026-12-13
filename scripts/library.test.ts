import { existsSync, readFileSync, statSync } from 'node:fs'
import { expect, test } from 'vitest'
import { ATTACKS, FighterLibrary, LIBRARY_CLIP_IDS } from '../shared/contracts'

const DIR = 'public/library'
const library = FighterLibrary.parse(JSON.parse(readFileSync(`${DIR}/fighter.json`, 'utf8')))

test('every clip and frame the library names exists, within 60 MB', () => {
  let bytes = 0
  for (const id of LIBRARY_CLIP_IDS) {
    const clip = library.clips[id]
    expect(clip.startAt, id).toBeLessThan(clip.endAt)
    bytes += statSync(`${DIR}/${clip.file}`).size
  }
  expect(bytes).toBeLessThan(60 * 1024 * 1024)
  for (const attack of ATTACKS) expect(existsSync(`${DIR}/${library.attacks[attack].frame}`)).toBe(true)
})

test('each punch gives a fair window to react', () => {
  for (const attack of ATTACKS) {
    const { tellAt, decideAt, tellRate } = library.attacks[attack]
    expect(library.clips[`tell-${attack}`].startAt).toBeLessThan(tellAt)
    expect(tellAt).toBeLessThan(decideAt)
    const window = (decideAt - tellAt) / tellRate
    expect(window, attack).toBeGreaterThanOrEqual(0.8)
    expect(window, attack).toBeLessThanOrEqual(2.2)
  }
})
