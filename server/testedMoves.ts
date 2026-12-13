// Reactor's rewriter writes a new caption on every call, so a move that showed well once may not the
// next time. A suggested move is therefore sent with the caption and seed it passed with, still
// generated live. Typed moves are rewritten as usual.
import { readFileSync } from 'node:fs'
import type { AttackId } from '../shared/contracts'

interface TestedMove {
  attack: AttackId
  text: string
  seed: number
  caption: string
}

export const TESTED_MOVES: TestedMove[] = JSON.parse(
  readFileSync(new URL('./testedMoves.json', import.meta.url), 'utf8'),
)

export const testedMove = (attack: AttackId, text: string) =>
  TESTED_MOVES.find((move) => move.attack === attack && move.text === text)
