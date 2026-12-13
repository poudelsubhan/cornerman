// A stand-in for Reactor, so no automated test ever makes a paid call.
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import type { WhatIfError } from '../shared/contracts'
import { ffmpeg } from './ffmpeg'

const INPUT_FIELDS = ['prompt', 'seconds', 'seed', 'starting_frame', 'prompt_mode']

let clip: Promise<{ video: Uint8Array<ArrayBuffer>; lastFrame: Uint8Array<ArrayBuffer> }> | undefined

async function makeClip() {
  const dir = await mkdtemp(join(tmpdir(), 'fake-reactor-'))
  try {
    const video = join(dir, 'output.mp4')
    const frame = join(dir, 'last_frame.png')
    const source = 'testsrc2=size=1248x704:rate=24:duration=5'
    await ffmpeg([
      '-f',
      'lavfi',
      '-i',
      source,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      video,
    ])
    await ffmpeg(['-i', video, '-frames:v', '1', frame])
    return { video: new Uint8Array(await readFile(video)), lastFrame: new Uint8Array(await readFile(frame)) }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function startFakeReactor(o: { port: number; delayMs: number; fail?: WhatIfError }) {
  clip ??= makeClip()
  const { video, lastFrame } = await clip
  const files = new Map<string, { size: number; uploaded: boolean }>()
  const generations = new Map<string, { createdAt: number; canceled: boolean; done: boolean }>()
  const stats = { creates: 0, cancels: 0, peakRunning: 0, inputs: [] as Record<string, unknown>[] }
  let baseUrl = ''

  const app = new Hono()
  app.use('*', async (c, next) => {
    const signed = c.req.path.startsWith('/upload/') || c.req.path.startsWith('/download/')
    const authorised = c.req.header('Authorization')?.startsWith('Bearer ') ?? false
    if (signed && authorised) return c.json({ error: 'key_sent_to_signed_url' }, 403)
    if (!signed && !authorised) return c.json({ error: 'unauthorized' }, 401)
    return next()
  })

  app.post('/files', async (c) => {
    const body = await c.req.json<Record<string, unknown>>()
    if (Object.keys(body).sort().join() !== 'mime_type,name,size')
      return c.json({ error: 'invalid_argument' }, 400)
    const id = randomUUID()
    files.set(id, { size: Number(body.size), uploaded: false })
    return c.json({ file_id: id, presigned_url: `${baseUrl}/upload/${id}` }, 201)
  })

  app.put('/upload/:id', async (c) => {
    const file = files.get(c.req.param('id'))
    const bytes = await c.req.arrayBuffer()
    if (!file || bytes.byteLength !== file.size) return c.json({ error: 'bad_upload' }, 403)
    file.uploaded = true
    return c.body(null, 200)
  })

  app.post('/generations', async (c) => {
    if (o.fail === 'busy') return c.json({ error: 'quota_exceeded' }, 429, { 'Retry-After': '1' })
    if (o.fail === 'no_credit') return c.json({ error: 'payment_required' }, 402)
    const body = await c.req.json<{ model: string; input: Record<string, unknown> }>()
    const unknown = [
      ...Object.keys(body).filter((k) => k !== 'model' && k !== 'input'),
      ...Object.keys(body.input).filter((k) => !INPUT_FIELDS.includes(k)),
    ]
    if (unknown.length > 0) return c.json({ error: 'unsupported_field' }, 400)
    const frame = body.input.starting_frame
    if (frame !== undefined && !files.get(String(frame))?.uploaded)
      return c.json({ error: 'missing_file' }, 400)
    const id = randomUUID()
    generations.set(id, { createdAt: Date.now(), canceled: false, done: false })
    stats.creates++
    stats.inputs.push(body.input)
    const running = [...generations.values()].filter((g) => !g.done).length
    stats.peakRunning = Math.max(stats.peakRunning, running)
    return c.json({ id, model: body.model, status: 'queued', files: null, error: null }, 202)
  })

  app.get('/generations/:id', (c) => {
    const id = c.req.param('id')
    const generation = generations.get(id)
    if (!generation) return c.json({ error: 'not_found' }, 404)
    const failed = (code: string) => {
      generation.done = true
      return c.json({ id, status: 'failed', files: null, error: { code, message: code } })
    }
    if (generation.canceled) return failed('canceled')
    const age = Date.now() - generation.createdAt
    if (age < o.delayMs) {
      return c.json(
        { id, status: age < o.delayMs / 2 ? 'queued' : 'running', files: null, error: null },
        200,
        {
          'Retry-After': '1',
        },
      )
    }
    if (o.fail) return failed(o.fail === 'failed' ? 'model_error' : o.fail)
    generation.done = true
    const file = (name: string) => ({ name, url: `${baseUrl}/download/${name}` })
    return c.json({
      id,
      status: 'succeeded',
      error: null,
      files: ['output.mp4', 'last_frame.png', 'result.json'].map(file),
    })
  })

  app.delete('/sessions/:id', (c) => {
    const generation = generations.get(c.req.param('id'))
    if (generation) generation.canceled = true
    stats.cancels++
    return c.body(null, 200)
  })

  app.get('/download/output.mp4', (c) => c.body(video, 200, { 'Content-Type': 'video/mp4' }))
  app.get('/download/last_frame.png', (c) => c.body(lastFrame, 200, { 'Content-Type': 'image/png' }))
  app.get('/download/result.json', (c) =>
    c.json({
      messages: [{ type: 'clip_generated', data: { caption: 'fake caption', rewrite_status: 'rewritten' } }],
    }),
  )

  const server = await new Promise<ReturnType<typeof serve>>((ready) => {
    const started = serve({ fetch: app.fetch, port: o.port, hostname: '127.0.0.1' }, (info) => {
      baseUrl = `http://127.0.0.1:${info.port}`
      ready(started)
    })
  })

  return {
    url: baseUrl,
    stats,
    close: () =>
      new Promise<void>((closed) => {
        if ('closeAllConnections' in server) server.closeAllConnections()
        server.close(() => closed())
      }),
  }
}
