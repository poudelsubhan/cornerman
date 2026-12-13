// Proves FastPAN2 can do this job (assumptions A1 to A6). Run one stage at a time:
//   npm run probe -- p1 [--seed=N] [--soft]
//   npm run probe -- pick --seed=N --at=SECONDS          (the look: public/library/frames/guard.png)
//   npm run probe -- p2 [--only=jab|cross] [--seed=N]
//   npm run probe -- p3 --decide=SECONDS [--from=SEED] [--seed=N]
//   npm run probe -- p4 --decide=SECONDS [--from=SEED] [--seed=N]
//   npm run probe -- p5 --clip=PATH --at=SECONDS --move="..." [--seed=N]
//   npm run probe -- p6 --clip=PATH --start=SECONDS [--box=X,Y,W,H]
//   npm run probe -- report
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import Anthropic from '@anthropic-ai/sdk'
import { ffmpeg, mediaDuration } from '../server/ffmpeg'
import { fightWhatIf, filmWhatIf } from '../server/prompts'
import { createReactor } from '../server/reactor'
import { callReview } from '../server/review'
import { REVIEW_FPS, REVIEW_MAX_SECONDS } from '../shared/config'
import { SUGGESTIONS } from '../src/suggestions'
import { captionFor } from './librarySpec'
import { createTakes, readLedger } from './takes'

const OUT = 'probe-out'
const LEDGER = join(OUT, 'ledger.json')
const LOOK = 'public/library/frames/guard.png'
const CLIP_CAP = 14

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    seed: { type: 'string' },
    soft: { type: 'boolean' },
    at: { type: 'string' },
    only: { type: 'string' },
    decide: { type: 'string' },
    from: { type: 'string' },
    clip: { type: 'string' },
    move: { type: 'string' },
    start: { type: 'string' },
    box: { type: 'string' },
  },
})

function required(name: keyof typeof flags): string {
  const value = flags[name]
  if (typeof value !== 'string') throw new Error(`--${name} is required`)
  return value
}

const seed = Number(flags.seed ?? 1)

function takes() {
  const apiKey = process.env.REACTOR_API_KEY
  if (!apiKey) throw new Error('Set REACTOR_API_KEY in .env')
  const baseUrl = process.env.REACTOR_BASE_URL || 'https://api.reactor.inc'
  const reactor = createReactor({ apiKey, baseUrl })
  return createTakes({ reactor, dir: join(OUT, 'takes'), ledger: LEDGER, cap: CLIP_CAP })
}

async function frameAt(video: string, seconds: string, output: string, filter?: string): Promise<Uint8Array> {
  await ffmpeg(['-ss', seconds, '-i', video, ...(filter ? ['-vf', filter] : []), '-frames:v', '1', output])
  return readFileSync(output)
}

/** The frame just before contact on the chosen tell-jab take. */
function decideFrame(): Promise<Uint8Array> {
  const video = join(OUT, 'takes/tell-jab', flags.from ?? '1', 'output.mp4')
  return frameAt(video, required('decide'), join(OUT, 'decide-jab.png'))
}

const stages: Record<string, () => Promise<void>> = {
  async p1() {
    const take = takes()
    let prompt = captionFor('guard')
    if (flags.soft)
      prompt = prompt.replaceAll('throwing', 'practising').replaceAll('opponent', 'sparring partner')
    const seeds = flags.seed ? [seed] : [1, 2, 3]
    await report(seeds.map((s) => take('look', s, { prompt, promptMode: 'raw' })))
  },

  async pick() {
    mkdirSync('public/library/frames', { recursive: true })
    await frameAt(join(OUT, 'takes/look', required('seed'), 'output.mp4'), required('at'), LOOK)
    console.log(LOOK)
  },

  async p2() {
    const take = takes()
    const startingFrame = readFileSync(LOOK)
    const attacks = flags.only ? [flags.only as 'jab' | 'cross'] : (['jab', 'cross'] as const)
    await report(
      attacks.map((a) =>
        take(`tell-${a}`, seed, { prompt: captionFor(`tell-${a}`), promptMode: 'raw', startingFrame }),
      ),
    )
  },

  async p3() {
    const take = takes()
    const startingFrame = await decideFrame()
    await report([
      take('dodge-jab', seed, { prompt: captionFor('dodge-jab'), promptMode: 'raw', startingFrame }),
    ])
  },

  async p4() {
    const take = takes()
    const startingFrame = await decideFrame()
    await report(
      SUGGESTIONS.jab.map((text, i) =>
        take(`whatif-${i + 1}`, seed, {
          prompt: fightWhatIf('jab', text),
          promptMode: 'rewrite',
          startingFrame,
        }),
      ),
    )
  },

  async p5() {
    const take = takes()
    const cover = 'scale=1248:704:force_original_aspect_ratio=increase,crop=1248:704'
    const startingFrame = await frameAt(required('clip'), required('at'), join(OUT, 'film-frame.png'), cover)
    await report([
      take('film', seed, { prompt: filmWhatIf(required('move')), promptMode: 'rewrite', startingFrame }),
    ])
  },

  async p6() {
    const clip = required('clip')
    const start = required('start')
    const dir = join(OUT, 'review')
    mkdirSync(dir, { recursive: true })
    const reference = join(dir, 'reference.jpg')
    const box = flags.box ? `,drawbox=${boxFilter(flags.box)}:color=white:t=6` : ''
    await frameAt(clip, start, reference, `scale=1248:-2${box}`)
    if (!box) return console.log(`Look at ${reference}, then rerun with --box=X,Y,W,H around the boxer.`)

    const seconds = Math.min(REVIEW_MAX_SECONDS, (await mediaDuration(clip)) - Number(start))
    const fit = 'scale=624:352:force_original_aspect_ratio=decrease,pad=624:352:(ow-iw)/2:(oh-ih)/2'
    const source = ['-ss', start, '-t', String(seconds), '-i', clip]
    const frames = join(dir, 'frame-%03d.jpg')
    const max = REVIEW_FPS * REVIEW_MAX_SECONDS
    await ffmpeg([
      ...source,
      '-vf',
      `fps=${REVIEW_FPS},${fit}`,
      '-frames:v',
      String(max),
      '-q:v',
      '3',
      frames,
    ])
    const frameCount = readdirSync(dir).filter((f) => f.startsWith('frame-')).length
    await ffmpeg([
      '-i',
      frames,
      '-vf',
      'tile=2x3',
      '-q:v',
      '3',
      '-fps_mode',
      'passthrough',
      join(dir, 'grid-%02d.jpg'),
    ])

    const base64 = (path: string) => readFileSync(path).toString('base64')
    const grids = readdirSync(dir)
      .filter((f) => f.startsWith('grid-'))
      .sort()
    const numbering = grids.map(
      (_, i) => `grid ${i + 1} holds frames ${i * 6} to ${Math.min(i * 6 + 5, frameCount - 1)}`,
    )
    const note = `The frames have no printed numbers. Count them from left to right, then top to bottom: ${numbering.join('; ')}.`
    const request = {
      reference: base64(reference),
      sheets: grids.map((g) => base64(join(dir, g))),
      frameCount,
    }
    const answer = await callReview(new Anthropic(), request, note)
    writeFileSync(join(dir, 'answer.json'), JSON.stringify(answer, null, 2))
    console.log(JSON.stringify(answer, null, 2))
  },

  async report() {
    writeReport()
  },
}

function boxFilter(box: string): string {
  const parts = box.split(',').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) throw new Error('--box is X,Y,W,H')
  const [x, y, w, h] = parts
  return `x=${x}:y=${y}:w=${w}:h=${h}`
}

async function report(running: Promise<string>[]) {
  const results = await Promise.allSettled(running)
  writeReport()
  for (const result of results) {
    if (result.status === 'fulfilled') console.log(`${result.value}`)
    else {
      console.error(String(result.reason))
      process.exitCode = 1
    }
  }
}

function writeReport() {
  const ledger = existsSync(LEDGER) ? readLedger(LEDGER) : []
  const times = ledger.flatMap((e) => (e.seconds === null ? [] : [e.seconds])).sort((a, b) => a - b)
  const middle = Math.floor(times.length / 2)
  const median =
    times.length === 0
      ? null
      : times.length % 2
        ? times[middle]
        : ((times[middle - 1] ?? 0) + (times[middle] ?? 0)) / 2
  const rows = ledger.map((e) => `| ${e.take} | ${e.seed} | ${e.status} | ${e.seconds ?? '–'} |`)
  mkdirSync(OUT, { recursive: true })
  writeFileSync(
    join(OUT, 'report.md'),
    [
      '# FastPAN2 probe',
      '',
      `Clips used: ${ledger.length} of ${CLIP_CAP}. Median accepted → downloaded: ${median ?? '–'} s.`,
      '',
      '| Take | Seed | Status | Seconds |',
      '|---|---|---|---|',
      ...rows,
      '',
    ].join('\n'),
  )
}

const stage = stages[positionals[0] ?? '']
if (!stage) throw new Error(`Stage is one of: ${Object.keys(stages).join(', ')}`)
await stage()
