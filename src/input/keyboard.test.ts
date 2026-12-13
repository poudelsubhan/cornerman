import { describe, expect, it, vi } from 'vitest'
import { createKeyboard } from './keyboard'

/** A window that hands back its listener, so a test can say where a key was typed. */
function setup() {
  let listener: ((event: unknown) => void) | undefined
  const target = {
    addEventListener: (_: string, fn: (event: unknown) => void) => {
      listener = fn
    },
    removeEventListener: () => {
      listener = undefined
    },
  }
  const on = vi.fn()
  const keyboard = createKeyboard(target as unknown as Window)
  keyboard.start(on)
  const press = (key: string, over: { repeat?: boolean; tagName?: string } = {}) =>
    listener?.({
      key,
      repeat: over.repeat ?? false,
      target: { tagName: over.tagName ?? 'BODY' },
      preventDefault() {},
    })
  return { keyboard, on, press }
}

describe('keyboard', () => {
  it('maps the five keys', () => {
    const { on, press } = setup()
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown', ' ', 'Enter', 'a']) press(key)
    expect(on.mock.calls.flat()).toEqual(['slipLeft', 'slipRight', 'duck', 'counter', 'signature'])
  })

  it('ignores key repeat', () => {
    const { on, press } = setup()
    press('ArrowLeft')
    press('ArrowLeft', { repeat: true })
    expect(on).toHaveBeenCalledOnce()
  })

  it('leaves text fields and focused buttons alone', () => {
    const { on, press } = setup()
    press('ArrowLeft', { tagName: 'INPUT' })
    press(' ', { tagName: 'TEXTAREA' })
    press('Enter', { tagName: 'BUTTON' })
    expect(on).not.toHaveBeenCalled()
  })

  it('stops', () => {
    const { keyboard, on, press } = setup()
    keyboard.stop()
    press('ArrowLeft')
    expect(on).not.toHaveBeenCalled()
  })
})
