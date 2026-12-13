// Live what-ifs. Each is a folder, runs/whatifs/<id>/, holding record.json and then output.mp4.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { MAX_LIVE_CLIPS, PROMPT_VERSION } from '../shared/config'
import { type WhatIfOutcome, type WhatIfRequest, WhatIfView } from '../shared/contracts'
import { badRequest, HttpError, notFound } from './errors'
import { cacheKey, writeAtomic } from './files'
import type { Judge } from './judge'
import { fightWhatIf, filmWhatIf } from './prompts'
import { type Output, type Reactor, ReactorError } from './reactor'
import { testedMove } from './testedMoves'

const Stored = WhatIfView.omit({ elapsedMs: true, cached: true }).extend({
  key: z.string(),
  generationId: z.string().nullable(),
  /** What Reactor was in the end asked to show; kept to explain a result and to repeat a good one. */
  caption: z.string().optional(),
  createdAt: z.number(),
  finishedAt: z.number().nullable(),
})
type Stored = z.infer<typeof Stored>

export function createWhatIfs(o: {
  dir: string
  libraryDir: string
  framesDir: string
  reactor: Reactor | null
  judge: Judge
  maxClips?: number
}) {
  mkdirSync(o.dir, { recursive: true })
  const records = new Map(load(o.dir).map((r) => [r.id, r]))

  const file = (r: Stored, name: string) => join(o.dir, r.id, name)
  const save = (r: Stored) => writeAtomic(file(r, 'record.json'), JSON.stringify(r))
  const finish = (r: Stored, change: Partial<Stored>) => {
    Object.assign(r, change, { finishedAt: Date.now() })
    save(r)
  }
  const view = (r: Stored, cached = false): WhatIfView => ({
    id: r.id,
    status: r.status,
    attack: r.attack,
    text: r.text,
    seed: r.seed,
    outcome: r.outcome,
    reason: r.reason,
    error: r.error,
    cached,
    elapsedMs: Math.max(0, (r.finishedAt ?? Date.now()) - r.createdAt),
  })
  const status = (r: Stored) => (next: 'queued' | 'running') => {
    if (r.status === next) return
    r.status = next
    save(r)
  }

  async function rate(r: Stored) {
    const verdict = await o.judge(file(r, 'output.mp4'), r.text)
    finish(r, { status: 'ready', ...verdict })
  }

  async function deliver(r: Stored, output: Promise<Output>) {
    const { video, caption } = await output
    r.caption = caption
    writeAtomic(file(r, 'output.mp4'), video)
    r.status = 'judging'
    save(r)
    await rate(r)
  }

  function background(r: Stored, work: Promise<void>) {
    work
      .catch((error: unknown) => {
        if (!(error instanceof ReactorError)) console.error(`what-if ${r.id}`, error)
        finish(r, { status: 'failed', error: error instanceof ReactorError ? error.code : 'failed' })
      })
      .catch((error: unknown) => console.error(`what-if ${r.id} could not be saved`, error))
  }

  // A restart picks up what was under way, and never pays for it twice.
  for (const r of records.values()) {
    if (r.status === 'judging') background(r, rate(r))
    else if (r.status === 'queued' || r.status === 'running') {
      if (r.generationId && o.reactor)
        background(r, deliver(r, o.reactor.resume(r.generationId, { status: status(r) })))
      else finish(r, { status: 'failed', error: 'failed' })
    }
  }

  return {
    /** `accepted` is false when an earlier request already covers this one. */
    async start(request: WhatIfRequest, text: string): Promise<{ accepted: boolean; view: WhatIfView }> {
      const { source, seed } = request
      const path =
        source.kind === 'attack'
          ? join(o.libraryDir, 'frames', `${source.attack}.png`)
          : join(o.framesDir, `${source.frameId}.png`)
      const frame = await readFile(path).catch(() => {
        throw notFound()
      })
      const key = cacheKey(frame, text.toLowerCase(), String(seed), String(PROMPT_VERSION))

      // No await from here to the insert, so two identical requests cannot both start a clip.
      const all = [...records.values()]
      const same = all.find((r) => r.key === key && r.status !== 'failed')
      if (same) return { accepted: false, view: view(same, same.status === 'ready') }
      const reactor = o.reactor
      if (!reactor) throw new HttpError(503, 'unavailable', 'Simulation is not set up.')

      // Anything that may have reached Reactor counts, such as a create that lost its connection.
      // Only these errors show that no clip was started.
      const spent = all.filter(
        (r) => r.generationId !== null || !['busy', 'no_credit', 'limit_reached'].includes(r.error ?? ''),
      ).length
      const full = spent >= (o.maxClips ?? MAX_LIVE_CLIPS)
      const record: Stored = {
        id: randomUUID(),
        key,
        attack: source.kind === 'attack' ? source.attack : null,
        text,
        seed,
        status: full ? 'failed' : 'queued',
        outcome: null,
        reason: null,
        error: full ? 'limit_reached' : null,
        generationId: null,
        createdAt: Date.now(),
        finishedAt: full ? Date.now() : null,
      }
      mkdirSync(join(o.dir, record.id))
      save(record)
      records.set(record.id, record)

      if (!full) {
        const tested = source.kind === 'attack' ? testedMove(source.attack, text) : undefined
        const output = reactor.generate(
          {
            ...(tested
              ? { prompt: tested.caption, promptMode: 'raw', seed: tested.seed }
              : {
                  prompt: source.kind === 'attack' ? fightWhatIf(source.attack, text) : filmWhatIf(text),
                  promptMode: 'rewrite',
                  seed,
                }),
            startingFrame: frame,
          },
          {
            id: (id) => {
              record.generationId = id
              save(record)
            },
            status: status(record),
          },
        )
        background(record, deliver(record, output))
      }
      return { accepted: true, view: view(record) }
    },

    get(id: string): WhatIfView {
      const record = records.get(id)
      if (!record) throw notFound()
      return view(record)
    },

    videoPath(id: string): string {
      const record = records.get(id)
      const path = record && file(record, 'output.mp4')
      if (!path || !existsSync(path)) throw notFound()
      return path
    },

    /** The player settles a result the judge could not. */
    call(id: string, outcome: Exclude<WhatIfOutcome, 'unclear'>): WhatIfView {
      const record = records.get(id)
      if (!record) throw notFound()
      if (record.outcome !== 'unclear') throw badRequest('That result is already decided.')
      record.outcome = outcome
      save(record)
      return view(record)
    },
  }
}

function load(dir: string): Stored[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) return []
    try {
      return [Stored.parse(JSON.parse(readFileSync(join(dir, entry.name, 'record.json'), 'utf8')))]
    } catch {
      console.warn(`what-if ${entry.name}: unreadable record`)
      return []
    }
  })
}
