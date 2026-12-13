// Paid clips made by scripts. A take is never made twice, and a ledger enforces the spend cap.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type GenerateInput, type Reactor, ReactorError } from '../server/reactor'
import { makeSheet } from './sheet'

export interface LedgerEntry {
  take: string
  seed: number
  id: string | null
  status: string // 'pending', 'succeeded' or a WhatIfError
  seconds: number | null // accepted to downloaded
}

export function readLedger(path: string): LedgerEntry[] {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as LedgerEntry[]) : []
}

export function createTakes(o: { reactor: Reactor; dir: string; ledger: string; cap: number }) {
  const entries = readLedger(o.ledger)
  const save = () => writeFileSync(o.ledger, JSON.stringify(entries, null, 2))

  /** Returns the take's folder. Makes the clip only if nothing has been spent on it yet. */
  return async function take(
    name: string,
    seed: number,
    input: Omit<GenerateInput, 'seed'>,
  ): Promise<string> {
    const folder = join(o.dir, name, String(seed))
    const video = join(folder, 'output.mp4')
    if (existsSync(video)) return folder

    let entry = entries.find((e) => e.take === name && e.seed === seed)
    if (entry && !(entry.status === 'pending' && entry.id)) {
      throw new Error(`${name} seed ${seed} was already tried (${entry.status}). Use another seed.`)
    }
    const resumeId = entry?.id
    if (!entry) {
      if (entries.length >= o.cap) throw new Error(`Clip cap of ${o.cap} reached`)
      entry = { take: name, seed, id: null, status: 'pending', seconds: null }
      entries.push(entry)
    }
    mkdirSync(folder, { recursive: true })
    save()

    const current = entry
    let started = Date.now()
    try {
      const output = resumeId
        ? await o.reactor.resume(resumeId, { status: () => {} })
        : await o.reactor.generate(
            { ...input, seed },
            {
              id: (id) => {
                current.id = id
                started = Date.now()
                save()
              },
              status: () => {},
            },
          )
      writeFileSync(video, output.video)
      writeFileSync(join(folder, 'last_frame.png'), output.lastFrame)
      writeFileSync(join(folder, 'result.json'), output.resultJson)
      const meta = {
        prompt: input.prompt,
        mode: input.promptMode,
        caption: output.caption,
        rewriteStatus: output.rewriteStatus,
      }
      writeFileSync(join(folder, 'meta.json'), JSON.stringify(meta, null, 2))
      current.status = 'succeeded'
      current.seconds = resumeId ? null : Math.round((Date.now() - started) / 100) / 10
      await makeSheet(video)
      return folder
    } catch (error) {
      if (error instanceof ReactorError) {
        current.status = error.code
        // Nothing was started, so the seed stays free and does not count against the cap.
        if (!current.id && (error.code === 'busy' || error.code === 'no_credit'))
          entries.splice(entries.indexOf(current), 1)
      }
      throw error
    } finally {
      save()
    }
  }
}
