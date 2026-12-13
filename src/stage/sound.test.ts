import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSound } from './sound'

/** Just enough Web Audio to see what is started, and what the master gain is. */
function stubAudio(decode: (file: ArrayBuffer) => Promise<object>) {
  const started: unknown[] = []
  const gains: { value: number }[] = []
  vi.stubGlobal(
    'AudioContext',
    class {
      sampleRate = 8
      currentTime = 0
      destination = {}
      resume = async () => {}
      decodeAudioData = decode
      createBuffer = () => ({ getChannelData: () => new Float32Array(16) })
      createGain() {
        const gain = { value: 1 }
        gains.push(gain)
        return { gain, connect: () => {} }
      }
      createBufferSource() {
        const source = {
          buffer: null as unknown,
          connect: () => {},
          start: () => started.push(source.buffer),
        }
        return source
      }
    },
  )
  return { started, master: () => gains[0] }
}

/** Each file's content is its name's length, so the decoded buffers can be told apart. */
const served = async (url: string) => new Response(new ArrayBuffer(url.length))
const settle = () => new Promise((done) => setTimeout(done))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('recordings', () => {
  it('are fetched once by load, and play without fetching again', async () => {
    const fetch = vi.fn(served)
    vi.stubGlobal('fetch', fetch)
    const decode = vi.fn(async (file: ArrayBuffer) => ({ bytes: file.byteLength }))
    const audio = stubAudio(decode)
    const sound = createSound()
    await sound.load()
    await sound.unlock()
    expect(decode).toHaveBeenCalledTimes(3) // before anything is played
    sound.play('bell')
    sound.play('bell')
    await settle()
    expect(audio.started).toEqual([{ bytes: 16 }, { bytes: 16 }])
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('that fail to load are silent, and hold nothing up', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('bell')) return new Response(null, { status: 404 })
      if (url.includes('punch_you')) throw new TypeError('network')
      return served(url)
    })
    const audio = stubAudio(async (file) => ({ bytes: file.byteLength }))
    const sound = createSound()
    await expect(sound.load()).resolves.toBeUndefined()
    await sound.unlock()
    for (const name of ['bell', 'punch_you', 'punch_him'] as const) sound.play(name)
    await settle()
    expect(audio.started).toEqual([{ bytes: '/sounds/punch_him.ogg'.length }])
  })

  it('that never answer are given up on, and hold nothing up', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort())
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (!url.includes('bell')) return served(url)
      return new Promise<Response>((_, reject) => {
        if (init?.signal?.aborted) reject(init.signal.reason)
      })
    })
    const audio = stubAudio(async (file) => ({ bytes: file.byteLength }))
    const sound = createSound()
    await sound.load()
    await sound.unlock()
    sound.play('bell')
    sound.play('punch_him')
    await settle()
    expect(audio.started).toEqual([{ bytes: '/sounds/punch_him.ogg'.length }])
  })

  it('that fail to decode are silent', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', served)
    const audio = stubAudio(async () => {
      throw new Error('bad file')
    })
    const sound = createSound()
    await sound.load()
    await sound.unlock()
    sound.play('bell')
    await settle()
    expect(audio.started).toEqual([])
    expect(warn).toHaveBeenCalled()
  })

  it('are silenced by mute', async () => {
    const audio = stubAudio(async () => ({}))
    const sound = createSound()
    await sound.unlock()
    sound.mute(true)
    expect(audio.master()?.value).toBe(0)
  })
})
