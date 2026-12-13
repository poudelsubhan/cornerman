// The bell and the punches are recordings; the crowd and the whoosh are made here with Web Audio.
import type { SoundName } from '../../shared/contracts'

const CROWD_QUIET = 0.05
const CROWD_LOUD = 0.22

const SAMPLES = ['bell', 'punch_you', 'punch_him'] as const
type Sample = (typeof SAMPLES)[number]

export function createSound() {
  let context: AudioContext | null = null
  let master: GainNode
  let crowdGain: GainNode
  let noise: AudioBuffer
  // The recordings, from public/sounds (see CREDITS.md there): fetched with the clips, decoded once.
  const files: Partial<Record<Sample, ArrayBuffer>> = {}
  const decoded: Partial<Record<Sample, Promise<AudioBuffer | null>>> = {}
  let crowdSource: AudioBufferSourceNode | null = null
  let muted = false

  function setUp(): AudioContext {
    const ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 1
    master.connect(ctx.destination)
    crowdGain = ctx.createGain()
    crowdGain.gain.value = CROWD_QUIET
    crowdGain.connect(master)
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const samples = noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    return ctx
  }

  /** Decodes a recording once. Nothing if it did not load, null if it cannot be decoded. */
  function decode(ctx: AudioContext, name: Sample) {
    const file = files[name]
    if (!file) return undefined
    decoded[name] ??= ctx.decodeAudioData(file).catch((error) => {
      console.warn(`sound ${name} did not decode`, error)
      return null
    })
    return decoded[name]
  }

  function playSample(ctx: AudioContext, name: Sample) {
    void decode(ctx, name)?.then((buffer) => {
      if (!buffer) return
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(master)
      source.start()
    })
  }

  function swell(ctx: AudioContext, level: number) {
    const now = ctx.currentTime
    crowdGain.gain.cancelScheduledValues(now)
    crowdGain.gain.setValueAtTime(crowdGain.gain.value, now)
    crowdGain.gain.linearRampToValueAtTime(level, now + 1.5)
  }

  const sounds: Record<SoundName, (ctx: AudioContext) => void> = {
    bell: (ctx) => playSample(ctx, 'bell'),
    punch_you: (ctx) => playSample(ctx, 'punch_you'),
    punch_him: (ctx) => playSample(ctx, 'punch_him'),
    whoosh(ctx) {
      const now = ctx.currentTime
      const source = ctx.createBufferSource()
      source.buffer = noise
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(400, now)
      filter.frequency.exponentialRampToValueAtTime(1800, now + 0.18)
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.4, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
      source.connect(filter).connect(gain).connect(master)
      source.start(now)
      source.stop(now + 0.18)
    },
    crowd_up: (ctx) => swell(ctx, CROWD_LOUD),
    crowd_down: (ctx) => swell(ctx, CROWD_QUIET),
  }

  return {
    /** Fetches the recordings. One that fails is silent: it never holds up a fight. */
    async load() {
      await Promise.all(
        SAMPLES.map(async (name) => {
          try {
            const res = await fetch(`/sounds/${name}.ogg`, { signal: AbortSignal.timeout(5000) })
            if (!res.ok) throw new Error(`returned ${res.status}`)
            files[name] = await res.arrayBuffer()
          } catch (error) {
            console.warn(`sound ${name} did not load`, error)
          }
        }),
      )
    },
    /** Browsers block sound until a click: call this from one. */
    async unlock() {
      context ??= setUp()
      const ctx = context
      // So the first bell is on time. One still loading is decoded when it is first played.
      for (const name of SAMPLES) void decode(ctx, name)
      await ctx.resume()
    },
    play(name: SoundName) {
      if (context) sounds[name](context)
    },
    crowd(on: boolean) {
      if (!context) return
      if (!on) {
        crowdSource?.stop()
        crowdSource = null
      } else if (!crowdSource) {
        crowdSource = context.createBufferSource()
        crowdSource.buffer = noise
        crowdSource.loop = true
        const filter = context.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = 500
        crowdSource.connect(filter).connect(crowdGain)
        crowdSource.start()
      }
    },
    mute(on: boolean) {
      muted = on
      if (context) master.gain.value = on ? 0 : 1
    },
  }
}
