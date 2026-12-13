import { expect, it } from 'vitest'
import { SUGGESTIONS } from '../src/suggestions'
import { TESTED_MOVES, testedMove } from './testedMoves'

it('every suggested move has the caption it passed with, and no other move does', () => {
  const offered = Object.entries(SUGGESTIONS).flatMap(([attack, texts]) =>
    texts.map((text) => `${attack}: ${text}`),
  )
  expect(TESTED_MOVES.map((move) => `${move.attack}: ${move.text}`).sort()).toEqual(offered.sort())
  for (const move of TESTED_MOVES) expect(() => JSON.parse(move.caption)).not.toThrow()
  expect(testedMove('jab', 'I spin away from it')).toBeUndefined()
})
