import type { Action } from '../../shared/contracts'
import type { ActionSource } from './source'

export const KEYS: Record<string, Action> = {
  ArrowLeft: 'slipLeft',
  ArrowRight: 'slipRight',
  ArrowDown: 'duck',
  ' ': 'counter',
  Enter: 'signature',
}

/** Text fields keep every key; buttons and links keep Space and Enter. */
function belongsToTarget(event: KeyboardEvent): boolean {
  const target = event.target as { tagName?: string; isContentEditable?: boolean } | null
  if (!target) return false
  if (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName ?? '')) return true
  return (event.key === ' ' || event.key === 'Enter') && ['BUTTON', 'A'].includes(target.tagName ?? '')
}

export function createKeyboard(target: Window): ActionSource {
  let listener: ((event: KeyboardEvent) => void) | null = null
  const stop = () => {
    if (listener) target.removeEventListener('keydown', listener)
    listener = null
  }
  return {
    start(on) {
      stop()
      listener = (event) => {
        const action = KEYS[event.key]
        if (!action || event.ctrlKey || event.metaKey || event.altKey || belongsToTarget(event)) return
        event.preventDefault() // arrows and Space would scroll the page
        if (!event.repeat) on(action)
      }
      target.addEventListener('keydown', listener)
    },
    stop,
  }
}
