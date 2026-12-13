// Every sound is made here with Web Audio; no audio files.
import type { SoundName } from '../../shared/contracts'

const CROWD_QUIET = 0.05
const CROWD_LOUD = 0.22

export function createSound() {
  let context: AudioContext | null = null
  let master: GainNode
  let crowdGain: GainNode
  let noise: AudioBuffer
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

  /** A gain that starts at `level` and dies away, feeding the master. */
  function decay(ctx: AudioContext, at: number, level: number, seconds: number): GainNode {
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(level, at)
    gain.gain.exponentialRampToValueAtTime(0.001, at + seconds)
    gain.connect(master)
    return gain
  }

  function tone(ctx: AudioContext, at: number, hz: number, seconds: number, level: number) {
    const osc = ctx.createOscillator()
    osc.frequency.value = hz
    osc.connect(decay(ctx, at, level, seconds))
    osc.start(at)
    osc.stop(at + seconds)
    return osc
  }

  function burst(
    ctx: AudioContext,
    at: number,
    type: BiquadFilterType,
    hz: number,
    seconds: number,
    level: number,
  ) {
    const source = ctx.createBufferSource()
    source.buffer = noise
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.setValueAtTime(hz, at)
    source.connect(filter).connect(decay(ctx, at, level, seconds))
    source.start(at)
    source.stop(at + seconds)
    return filter
  }

  function swell(ctx: AudioContext, level: number) {
    const now = ctx.currentTime
    crowdGain.gain.cancelScheduledValues(now)
    crowdGain.gain.setValueAtTime(crowdGain.gain.value, now)
    crowdGain.gain.linearRampToValueAtTime(level, now + 1.5)
  }

  const sounds: Record<SoundName, (ctx: AudioContext) => void> = {
    bell(ctx) {
      for (const strike of [0, 0.28, 0.56]) {
        for (const hz of [880, 1320, 2217]) tone(ctx, ctx.currentTime + strike, hz, 1.8, 0.12)
      }
    },
    punch_you: (ctx) => punch(ctx, 900),
    punch_him: (ctx) => punch(ctx, 1600),
    whoosh(ctx) {
      const now = ctx.currentTime
      const filter = burst(ctx, now, 'bandpass', 400, 0.18, 0.4)
      filter.frequency.exponentialRampToValueAtTime(1800, now + 0.18)
    },
    crowd_up: (ctx) => swell(ctx, CROWD_LOUD),
    crowd_down: (ctx) => swell(ctx, CROWD_QUIET),
  }

  function punch(ctx: AudioContext, hz: number) {
    const now = ctx.currentTime
    tone(ctx, now, 80, 0.2, 0.9).frequency.exponentialRampToValueAtTime(40, now + 0.15)
    burst(ctx, now, 'lowpass', hz, 0.06, 0.7)
  }

  return {
    /** Browsers block sound until a click: call this from one. */
    async unlock() {
      context ??= setUp()
      await context.resume()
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
