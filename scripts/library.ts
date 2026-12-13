// Makes the real fight library.
//   npm run library -- make <clip>... [--seed=N] [--rewrite] [--from=guard]   paid clips, never made twice
//   npm run library -- build                                    chosen takes -> public/library (free)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { ffmpeg } from '../server/ffmpeg'
import { createReactor } from '../server/reactor'
import { ATTACKS, FighterLibrary, LIBRARY_CLIP_IDS, type LibraryClipId } from '../shared/contracts'
import {
  CHOSEN,
  captionFor,
  ENDS,
  LIBRARY_SPEC,
  MARKS,
  REWRITE_PROMPT,
  STARTS,
  type StartingPoint,
  sourceOf,
} from './librarySpec'
import { createTakes } from './takes'

const TAKES = 'probe-out/takes'
const LEDGER = 'probe-out/library-ledger.json'
const OUT = 'public/library'
const CLIP_CAP = 40
const START_AT = 0.083 // skips the first two frames, which can jump

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: { seed: { type: 'string' }, rewrite: { type: 'boolean' }, from: { type: 'string' } },
})
const [stage, ...clips] = positionals

const chosen = (clip: LibraryClipId): string => {
  const seed = CHOSEN[clip]
  if (seed === undefined) throw new Error(`No take chosen for ${clip}`)
  return join(TAKES, clip, String(seed), 'output.mp4')
}

async function frameAt(video: string, seconds: number, output: string): Promise<string> {
  await ffmpeg(['-ss', String(seconds), '-i', video, '-frames:v', '1', output])
  return output
}

function marksFor(attack: keyof typeof MARKS) {
  const marks = MARKS[attack]
  if (!marks) throw new Error(`No marks yet for ${attack}`)
  return marks
}

/** The PNG a clip starts from, cut from the chosen take before it. */
async function startingFrame(from: StartingPoint): Promise<string> {
  if (from === 'guard') return `${OUT}/frames/guard.png`
  const attack = from.replace('dodge-', '') as keyof typeof MARKS
  if (from.startsWith('dodge-')) {
    const still = `probe-out/start-${from}.png`
    return frameAt(chosen(from as LibraryClipId), marksFor(attack).counterAt, still)
  }
  return frameAt(chosen(`tell-${attack}`), marksFor(attack).decideAt, `${OUT}/frames/${attack}.png`)
}

async function make(ids: LibraryClipId[]) {
  const apiKey = process.env.REACTOR_API_KEY
  if (!apiKey) throw new Error('Set REACTOR_API_KEY in .env')
  const reactor = createReactor({
    apiKey,
    baseUrl: process.env.REACTOR_BASE_URL || 'https://api.reactor.inc',
  })
  const take = createTakes({ reactor, dir: TAKES, ledger: LEDGER, cap: CLIP_CAP })
  const seed = Number(flags.seed ?? 1)

  const results = await Promise.allSettled(
    ids.map(async (id) => {
      if (sourceOf(id) !== id) throw new Error(`${id} is mirrored from ${sourceOf(id)}, never generated`)
      const frame = await startingFrame(
        (flags.from as StartingPoint | undefined) ?? LIBRARY_SPEC[id].startsFrom,
      )
      // The rewrite fallback sends the events as a plain sentence.
      const plain = REWRITE_PROMPT[id] ?? LIBRARY_SPEC[id].events.map((e) => e.text).join(' ')
      const prompt = flags.rewrite ? plain : captionFor(id)
      return take(id, seed, {
        prompt,
        promptMode: flags.rewrite ? 'rewrite' : 'raw',
        startingFrame: readFileSync(frame),
      })
    }),
  )
  for (const [i, result] of results.entries()) {
    if (result.status === 'fulfilled') console.log(`${ids[i]}: ${result.value}`)
    else {
      console.error(`${ids[i]}: ${String(result.reason)}`)
      process.exitCode = 1
    }
  }
}

// Result clips stop once he is back in guard; the others play out.
const endAt = (clip: LibraryClipId) => ENDS[clip] ?? (/^(hit|dodge|counter)-/.test(clip) ? 2.5 : 5)

async function build() {
  mkdirSync(`${OUT}/frames`, { recursive: true })
  for (const id of LIBRARY_CLIP_IDS) {
    const source = sourceOf(id)
    const mirror = source === id ? [] : ['-vf', 'hflip']
    await ffmpeg([
      ...['-i', chosen(source), ...mirror],
      ...['-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-g', '12'],
      ...['-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', `${OUT}/${id}.mp4`],
    ])
  }

  for (const attack of ['cross', 'hook'] as const) await startingFrame(attack)
  await ffmpeg(['-i', `${OUT}/frames/cross.png`, '-vf', 'hflip', `${OUT}/frames/jab.png`])

  const library = FighterLibrary.parse({
    name: 'Rex Malone',
    clips: Object.fromEntries(
      LIBRARY_CLIP_IDS.map((id) => [
        id,
        { file: `${id}.mp4`, startAt: STARTS[sourceOf(id)] ?? START_AT, endAt: endAt(sourceOf(id)) },
      ]),
    ),
    attacks: Object.fromEntries(
      ATTACKS.map((attack) => {
        const { tellAt, decideAt, counterAt } = marksFor(attack === 'jab' ? 'cross' : attack)
        const tellRate = Math.round(Math.min(1, Math.max(0.5, (decideAt - tellAt) / 1.1)) * 100) / 100
        return [attack, { tellAt, decideAt, tellRate, counterAt, frame: `frames/${attack}.png` }]
      }),
    ),
  })
  writeFileSync(`${OUT}/fighter.json`, `${JSON.stringify(library, null, 2)}\n`)
  console.log(`${OUT}: ${LIBRARY_CLIP_IDS.length} clips`)
}

if (stage === 'make' && clips.length > 0) await make(clips as LibraryClipId[])
else if (stage === 'build') await build()
else throw new Error('Use: make <clip>... [--seed=N] [--rewrite] | build')
