import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Anthropic from '@anthropic-ai/sdk'
import { serve } from '@hono/node-server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WhatIfError, WhatIfView } from '../shared/contracts'
import { createApp } from './app'
import { startFakeReactor } from './fakeReactor'
import { ffmpeg } from './ffmpeg'
import { createReactor, ReactorError } from './reactor'
import { TESTED_MOVES } from './testedMoves'

const root = mkdtempSync(join(tmpdir(), 'cornerman-app-'))
const library = join(root, 'library')
let png: Uint8Array<ArrayBuffer>
let smallPng: Uint8Array<ArrayBuffer>
const closers: (() => unknown)[] = []
const bodies: string[] = []
let runs = 0

async function still(size: string): Promise<Uint8Array<ArrayBuffer>> {
  const path = join(root, `${size}.png`)
  await ffmpeg(['-f', 'lavfi', '-i', `testsrc2=size=${size}`, '-frames:v', '1', path])
  return new Uint8Array(readFileSync(path))
}

beforeAll(async () => {
  mkdirSync(join(library, 'frames'), { recursive: true })
  png = await still('1248x704')
  smallPng = await still('640x360')
  await ffmpeg(['-i', join(root, '1248x704.png'), join(library, 'frames', 'jab.png')])
})
beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockReturnValue()
})
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()))
  // Nothing the browser receives may hold a key, a signed URL or a stack trace.
  for (const body of bodies.splice(0))
    expect(body).not.toMatch(/rk_test|sk-ant|\/upload\/|\/download\/|\n\s+at /)
  vi.restoreAllMocks()
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const verdict = { outcome: 'worked', reason: 'The right hand lands.' }
const reviewAnswer = {
  boxer: 'red trunks',
  sure: true,
  summary: 'Drops the left hand.',
  moments: [
    {
      frame: 3,
      start: 1,
      kind: 'guard_down',
      observation: 'a',
      fix: 'b',
      whatIf: 'The boxer lifts his left glove',
    },
    {
      frame: 40,
      start: 39,
      kind: 'chin_up',
      observation: 'a',
      fix: 'b',
      whatIf: 'The boxer tucks his chin',
    },
  ],
}

function stubClaude(answer: (effort: string) => unknown, stop = 'end_turn') {
  const parse = vi.fn(async (body: { output_config: { effort: string } }) => ({
    stop_reason: stop,
    parsed_output: answer(body.output_config.effort),
  }))
  return { parse, client: { messages: { parse } } as unknown as Anthropic }
}

async function fakeReactor(o: { delayMs?: number; fail?: WhatIfError } = {}) {
  const fake = await startFakeReactor({
    port: 0,
    delayMs: o.delayMs ?? 0,
    ...(o.fail && { fail: o.fail }),
  })
  closers.push(fake.close)
  return fake
}

const client = (url: string, sleep = () => new Promise<void>((done) => setTimeout(done, 5))) =>
  createReactor({ apiKey: 'rk_test_secret', baseUrl: url, sleep })

async function start(o: Partial<Parameters<typeof createApp>[0]> = {}) {
  const runsDir = o.runsDir ?? join(root, `runs-${runs++}`)
  const app = createApp({
    runsDir,
    libraryDir: library,
    reactor: null,
    claude: stubClaude((effort) => (effort === 'low' ? verdict : reviewAnswer)).client,
    judge: true,
    origins: ['http://127.0.0.1:8787'],
    ...o,
  })
  const server = await new Promise<{ server: ReturnType<typeof serve>; url: string }>((ready) => {
    const started = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info) =>
      ready({ server: started, url: `http://127.0.0.1:${info.port}` }),
    )
  })
  closers.push(() => server.server.close())

  const request = async (path: string, init?: RequestInit) => {
    const res = await fetch(`${server.url}${path}`, init)
    const text = res.headers.get('Content-Type')?.includes('json') ? await res.text() : ''
    bodies.push(text)
    return { status: res.status, body: text ? JSON.parse(text) : null }
  }
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  const settled = async (id: string): Promise<WhatIfView> =>
    vi.waitFor(async () => {
      const { body } = await request(`/api/what-ifs/${id}`)
      expect(['ready', 'failed']).toContain(body.status)
      return body as WhatIfView
    }, 10_000)
  return { url: server.url, runsDir, request, post, settled }
}

const ask = { source: { kind: 'attack', attack: 'jab' }, text: 'I slip and counter', seed: 1 }

describe('what-ifs', () => {
  it('makes a clip, judges it, then serves it again from disk', async () => {
    const fake = await fakeReactor()
    const claude = stubClaude(() => verdict)
    const app = await start({ reactor: client(fake.url), claude: claude.client })

    const first = await app.post('/api/what-ifs', ask)
    expect(first.status).toBe(202)
    expect(await app.settled(first.body.id)).toMatchObject({ status: 'ready', ...verdict })
    expect((await fetch(`${app.url}/api/what-ifs/${first.body.id}/video`)).headers.get('Content-Type')).toBe(
      'video/mp4',
    )
    expect(claude.parse).toHaveBeenCalledTimes(1)
    expect(fake.stats.inputs[0]).toMatchObject({ prompt_mode: 'rewrite', seed: 1 })

    // Reactor is gone; the same words in another case are still answered.
    const offline = await start({ runsDir: app.runsDir })
    const again = await offline.post('/api/what-ifs', { ...ask, text: 'i slip and COUNTER' })
    expect(again).toMatchObject({ status: 200, body: { cached: true, status: 'ready' } })
    expect((await offline.post('/api/what-ifs', { ...ask, seed: 2 })).status).toBe(503)
  })

  it('sends a suggested move with the caption it passed with, still as a new clip', async () => {
    const fake = await fakeReactor()
    const app = await start({ reactor: client(fake.url) })
    const move = TESTED_MOVES[0]
    if (!move) throw new Error('no tested moves')

    await app.settled(
      (
        await app.post('/api/what-ifs', {
          ...ask,
          source: { kind: 'attack', attack: move.attack },
          text: move.text,
        })
      ).body.id,
    )
    expect(fake.stats.inputs[0]).toMatchObject({
      prompt: move.caption,
      prompt_mode: 'raw',
      seed: move.seed,
    })
  })

  it('counts a create that lost its connection against the limit', async () => {
    const generate = vi.fn(async () => {
      throw new ReactorError('failed', 'create lost its connection')
    })
    const app = await start({ reactor: { generate, resume: generate }, maxClips: 1 })

    await app.settled((await app.post('/api/what-ifs', ask)).body.id)
    const second = await app.post('/api/what-ifs', { ...ask, text: 'I spin away' })

    expect(second.body).toMatchObject({ status: 'failed', error: 'limit_reached' })
    expect(generate).toHaveBeenCalledTimes(1)
  })

  it('makes one clip for a double submit, and none past the limit', async () => {
    const fake = await fakeReactor({ delayMs: 200 })
    const app = await start({ reactor: client(fake.url), maxClips: 1 })
    const [a, b] = await Promise.all([app.post('/api/what-ifs', ask), app.post('/api/what-ifs', ask)])
    expect(a.body.id).toBe(b.body.id)
    expect([a.status, b.status].sort()).toEqual([200, 202])

    const over = await app.post('/api/what-ifs', { ...ask, seed: 2 })
    expect(over.body).toMatchObject({ status: 'failed', error: 'limit_reached' })
    await app.settled(a.body.id)
    expect(fake.stats.creates).toBe(1)
  })

  it.each(['moderated', 'busy', 'no_credit', 'timed_out', 'failed'] as const)('reports %s', async (fail) => {
    const fake = await fakeReactor({ fail })
    const app = await start({ reactor: client(fake.url) })
    const { body } = await app.post('/api/what-ifs', ask)
    expect(await app.settled(body.id)).toMatchObject({ status: 'failed', error: fail })
  })

  it('resumes the same generation after a restart', async () => {
    const fake = await fakeReactor({ delayMs: 100 })
    // The first server never gets past its first wait, as if it had been killed.
    const dead = await start({ reactor: client(fake.url, () => new Promise(() => {})) })
    const { body } = await dead.post('/api/what-ifs', ask)
    await vi.waitFor(async () =>
      expect((await dead.request(`/api/what-ifs/${body.id}`)).body.status).toBe('queued'),
    )
    await vi.waitFor(() =>
      expect(readFileSync(join(dead.runsDir, 'whatifs', body.id, 'record.json'), 'utf8')).not.toContain(
        '"generationId":null',
      ),
    )

    const next = await start({ runsDir: dead.runsDir, reactor: client(fake.url) })
    expect(await next.settled(body.id)).toMatchObject({ status: 'ready' })
    expect(fake.stats.creates).toBe(1)
  })

  it('leaves the call to the player when judging is off', async () => {
    const fake = await fakeReactor()
    const claude = stubClaude(() => verdict)
    const app = await start({ reactor: client(fake.url), judge: false, claude: claude.client })
    const { body } = await app.post('/api/what-ifs', ask)
    expect(await app.settled(body.id)).toMatchObject({ outcome: 'unclear', reason: null })
    expect(claude.parse).not.toHaveBeenCalled()
    const call = `/api/what-ifs/${body.id}/call`
    expect((await app.post(call, { outcome: 'worked' })).body.outcome).toBe('worked')
    expect((await app.post(call, { outcome: 'failed' })).status).toBe(400)
  })

  it('refuses what it should', async () => {
    const app = await start()
    const film = { source: { kind: 'film', frameId: '../../.env' }, text: 'duck under it', seed: 1 }
    expect((await app.post('/api/what-ifs', film)).status).toBe(400)
    expect((await app.post('/api/what-ifs', { ...ask, text: '<<a>>' })).status).toBe(400)
    expect((await app.post('/api/what-ifs', ask, { Origin: 'http://evil.example' })).status).toBe(400)
    expect((await app.post('/api/what-ifs', ask, { 'Content-Type': 'text/plain' })).status).toBe(400)
    expect((await app.post('/api/what-ifs', { ...ask, text: 'x'.repeat(5000) })).status).toBe(413)
    expect((await app.request('/api/what-ifs/nope')).status).toBe(404)
    expect((await app.request('/api/what-ifs/nope/video')).status).toBe(404)
    expect((await app.request('/api/nothing')).body.error.code).toBe('not_found')
  })
})

describe('frames and reviews', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64')
  const review = { reference: jpeg, sheets: [jpeg], frameCount: 8 }

  it('stores a 1248x704 PNG and simulates from it', async () => {
    const fake = await fakeReactor()
    const app = await start({ reactor: client(fake.url) })
    const upload = (body: Uint8Array<ArrayBuffer>) =>
      app.request('/api/frames', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body })
    expect((await upload(smallPng)).status).toBe(400)
    const stored = await upload(png)
    expect(stored.status).toBe(201)
    const source = { kind: 'film', frameId: stored.body.frameId }
    const { body } = await app.post('/api/what-ifs', { ...ask, source })
    expect(await app.settled(body.id)).toMatchObject({ status: 'ready', attack: null })
  })

  it('drops a moment outside the frames and caches the review', async () => {
    const claude = stubClaude(() => reviewAnswer)
    const app = await start({ claude: claude.client, maxReviews: 1 })
    const first = await app.post('/api/reviews', review)
    expect(first.body.moments).toHaveLength(1)
    expect((await app.post('/api/reviews', review)).body.cached).toBe(true)
    const second = await app.post('/api/reviews', { ...review, frameCount: 9 })
    expect(second).toMatchObject({ status: 429, body: { error: { code: 'limit_reached' } } })
    expect(claude.parse).toHaveBeenCalledTimes(1)
  })

  it.each([
    [5, 9, 5], // after its mistake: starts on it
    [20, 2, 12], // more than a second early
    [3, -4, 0], // before the first frame
  ])('starts the simulation of frame %i asked from %i at %i', async (frame, asked, used) => {
    const moment = { ...reviewAnswer.moments[0], frame, start: asked }
    const claude = stubClaude(() => ({ ...reviewAnswer, moments: [moment] }))
    const app = await start({ claude: claude.client })
    const { body } = await app.post('/api/reviews', { ...review, frameCount: 32 })
    expect(body.moments[0].start).toBe(used)
  })

  it('gives no moments when unsure', async () => {
    const app = await start({ claude: stubClaude(() => ({ ...reviewAnswer, sure: false })).client })
    expect((await app.post('/api/reviews', review)).body.moments).toEqual([])
  })

  it('answers 503 and caches nothing when Claude gives no answer', async () => {
    const claude = stubClaude(() => null)
    const app = await start({ claude: claude.client })
    expect((await app.post('/api/reviews', review)).status).toBe(503)
    expect((await app.post('/api/reviews', review)).status).toBe(503)
    expect(claude.parse).toHaveBeenCalledTimes(2)

    const refused = await start({ claude: stubClaude(() => reviewAnswer, 'refusal').client })
    expect((await refused.post('/api/reviews', review)).status).toBe(503)
  })

  it('refuses a frame that is not a JPEG', async () => {
    const app = await start()
    const bad = { ...review, sheets: [Buffer.from('hello').toString('base64')] }
    expect((await app.post('/api/reviews', bad)).status).toBe(400)
  })
})
