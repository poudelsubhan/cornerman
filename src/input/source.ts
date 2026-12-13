import type { Action } from '../../shared/contracts'

export interface ActionSource {
  start(on: (action: Action) => void): void
  stop(): void
}
