import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WhatIfError } from '../shared/contracts'
import { startFakeReactor } from './fakeReactor'
import { createReactor } from './reactor'

type Fake = Awaited<ReturnType<typeof startFakeReactor>>

const fakes: Fake[] = []
const logs: string[] = []

async function fake(o: { delayMs?: number; fail?: WhatIfError } = {}) {
  const started = await startFakeReactor({
    port: 0,
    delayMs: o.delayMs ?? 0,
    ...(o.fail && { fail: o.fail }),
  })
  fakes.push(started)
  return started
}

const quick = () => new Promise<void>((done) => setTimeout(done, 5))

function client(url: string, extra: Partial<Parameters<typeof createReactor>[0]> = {}) {
  return createReactor({ apiKey: 'rk_test_secret', baseUrl: url, sleep: quick, ...extra })
}

const input = { prompt: 'duck', promptMode: 'raw' as const, seed: 1 }
const on = () => ({ id: vi.fn(), status: vi.fn() })

/** Fetch that answers creates itself, for failures the fake cannot script. */
function onCreate(answer: (call: number) => Response | 'network' | null) {
  let calls = 0
  const wrapped: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/generations') && init?.method === 'POST') {
      const result = answer(++calls)
      if (result === 'network') throw new TypeError('fetch failed')
      if (result) return result
    }
    return fetch(url, init)
  }
  return { fetch: wrapped, calls: () => calls }
}

const tooMany = () =>
  new Response('{"error":"quota_exceeded"}', { status: 429, headers: { 'Retry-After': '1' } })

beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logs.push(args.join(' ')))
  }
})

afterEach(async () => {
  vi.restoreAllMocks()
  logs.length = 0
  await Promise.all(fakes.splice(0).map((f) => f.close()))
})

describe('reactor client', () => {
  it('uploads the frame, creates, polls and downloads', async () => {
    const server = await fake({ delayMs: 40 })
    const events = on()
    const output = await client(server.url).generate(
      { ...input, startingFrame: new Uint8Array([1, 2, 3]) },
      events,
    )
    expect(output.video.byteLength).toBeGreaterThan(1000)
    expect(output.caption).toBe('fake caption')
    expect(output.rewriteStatus).toBe('rewritten')
    expect(events.id).toHaveBeenCalledOnce()
    expect(events.status).toHaveBeenCalledWith('queued')
    expect(server.stats.inputs[0]).toMatchObject({
      seconds: 5,
      prompt_mode: 'raw',
      starting_frame: expect.any(String),
    })
  })

  it('waits out a 429 and then succeeds', async () => {
    const server = await fake()
    const create = onCreate((call) => (call === 1 ? tooMany() : null))
    await client(server.url, { fetch: create.fetch }).generate(input, on())
    expect(create.calls()).toBe(2)
    expect(server.stats.creates).toBe(1)
  })

  it('gives up as busy after five 429s', async () => {
    const server = await fake()
    const create = onCreate(tooMany)
    await expect(client(server.url, { fetch: create.fetch }).generate(input, on())).rejects.toMatchObject({
      code: 'busy',
    })
    expect(create.calls()).toBe(5)
  })

  it('never resends a create that lost its connection', async () => {
    const server = await fake()
    const create = onCreate(() => 'network')
    await expect(client(server.url, { fetch: create.fetch }).generate(input, on())).rejects.toMatchObject({
      code: 'failed',
    })
    expect(create.calls()).toBe(1)
  })

  it('cancels a generation that passes the deadline', async () => {
    const server = await fake({ delayMs: Number.POSITIVE_INFINITY })
    let time = 0
    const reactor = client(server.url, {
      now: () => time,
      sleep: async () => {
        time += 100_000
      },
    })
    await expect(reactor.generate(input, on())).rejects.toMatchObject({ code: 'timed_out' })
    expect(server.stats.cancels).toBe(1)
  })

  it.each(['moderated', 'no_credit', 'timed_out', 'failed'] as const)('reports %s', async (fail) => {
    const server = await fake({ fail })
    await expect(client(server.url).generate(input, on())).rejects.toMatchObject({ code: fail })
  })

  it('runs at most three at once', async () => {
    const server = await fake({ delayMs: 60 })
    const reactor = client(server.url)
    await Promise.all(Array.from({ length: 5 }, () => reactor.generate(input, on())))
    expect(server.stats.creates).toBe(5)
    expect(server.stats.peakRunning).toBe(3)
  })

  it('resumes without creating anything', async () => {
    const server = await fake({ delayMs: 40 })
    const reactor = client(server.url)
    let id = ''
    await reactor.generate(input, { id: (value) => (id = value), status: () => {} })
    await reactor.resume(id, { status: () => {} })
    expect(server.stats.creates).toBe(1)
  })

  it('logs no key and no URL', async () => {
    const server = await fake({ fail: 'moderated' })
    await client(server.url)
      .generate(input, on())
      .catch(() => {})
    const create = onCreate(() => 'network')
    await client(server.url, { fetch: create.fetch })
      .generate(input, on())
      .catch(() => {})
    expect(logs.length).toBeGreaterThan(0)
    expect(logs.join('\n')).not.toMatch(/rk_|https?:/)
  })
})
