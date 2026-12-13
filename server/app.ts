// The HTTP API. The server has no accounts and holds API keys, so it only answers this app.
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type Anthropic from '@anthropic-ai/sdk'
import { serveStatic } from '@hono/node-server/serve-static'
import { type Context, Hono, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { every } from 'hono/combine'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'
import { ReviewRequest, WhatIfRequest } from '../shared/contracts'
import { badRequest, HttpError, notFound } from './errors'
import { writeAtomic } from './files'
import { createJudge } from './judge'
import { cleanText } from './prompts'
import type { Reactor } from './reactor'
import { createReviews } from './review'
import { createWhatIfs } from './whatIfs'

const MB = 1024 * 1024
const Call = z.object({ outcome: z.enum(['worked', 'failed']) })

/** Only this content type, and no more than this many bytes. */
function accept(type: string, maxSize: number): MiddlewareHandler {
  const rightType = createMiddleware(async (c, next) => {
    if (c.req.header('Content-Type')?.split(';')[0]?.trim() !== type) throw badRequest()
    await next()
  })
  const smallEnough = bodyLimit({
    maxSize,
    onError: () => {
      throw new HttpError(413, 'too_large', 'That is too large.')
    },
  })
  return every(rightType, smallEnough)
}

async function json<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) throw badRequest()
  return parsed.data
}

function isFramePng(bytes: Buffer): boolean {
  return (
    bytes.length > 24 &&
    bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
    bytes.toString('ascii', 12, 16) === 'IHDR' &&
    bytes.readUInt32BE(16) === 1248 &&
    bytes.readUInt32BE(20) === 704
  )
}

export function createApp(o: {
  runsDir: string
  libraryDir: string
  reactor: Reactor | null
  claude: Anthropic
  judge: boolean
  origins: string[]
  maxClips?: number
  maxReviews?: number
}) {
  const framesDir = join(o.runsDir, 'frames')
  mkdirSync(framesDir, { recursive: true })
  const whatIfs = createWhatIfs({
    dir: join(o.runsDir, 'whatifs'),
    libraryDir: o.libraryDir,
    framesDir,
    reactor: o.reactor,
    judge: createJudge(o.judge ? o.claude : null),
    ...(o.maxClips !== undefined && { maxClips: o.maxClips }),
  })
  const review = createReviews({
    dir: join(o.runsDir, 'reviews'),
    client: o.claude,
    ...(o.maxReviews !== undefined && { max: o.maxReviews }),
  })

  const app = new Hono()
  app.onError((error, c) => {
    const known = error instanceof HttpError
    if (!known) console.error(`${c.req.method} ${c.req.path}`, error)
    const body = known
      ? { code: error.code, message: error.message }
      : { code: 'unavailable' as const, message: 'Something went wrong.' }
    return c.json({ error: body }, known ? error.status : 500)
  })

  // Another site open in the same browser must not be able to spend money here.
  app.use('/api/*', async (c, next) => {
    const origin = c.req.header('Origin')
    if (c.req.method === 'POST' && origin !== undefined && !o.origins.includes(origin)) throw badRequest()
    await next()
  })

  app.get('/api/health', (c) => c.json({ ok: true }))

  app.post('/api/what-ifs', accept('application/json', 4096), async (c) => {
    const request = await json(c, WhatIfRequest)
    const text = cleanText(request.text)
    if (!text) throw badRequest('Write 3 to 140 characters.')
    const { accepted, view } = await whatIfs.start(request, text)
    return c.json(view, accepted ? 202 : 200)
  })
  app.get('/api/what-ifs/:id', (c) => c.json(whatIfs.get(c.req.param('id'))))
  app.get('/api/what-ifs/:id/video', async (c) => {
    const video = await readFile(whatIfs.videoPath(c.req.param('id')))
    return c.body(new Uint8Array(video), 200, { 'Content-Type': 'video/mp4' })
  })
  app.post('/api/what-ifs/:id/call', accept('application/json', 1024), async (c) => {
    const { outcome } = await json(c, Call)
    return c.json(whatIfs.call(c.req.param('id'), outcome))
  })

  app.post('/api/frames', accept('image/png', 8 * MB), async (c) => {
    const bytes = Buffer.from(await c.req.arrayBuffer())
    if (!isFramePng(bytes)) throw badRequest('Frames must be PNG images, 1248 by 704.')
    const frameId = createHash('sha256').update(bytes).digest('hex')
    writeAtomic(join(framesDir, `${frameId}.png`), bytes)
    return c.json({ frameId }, 201)
  })

  app.post('/api/reviews', accept('application/json', 16 * MB), async (c) =>
    c.json(await review(await json(c, ReviewRequest))),
  )

  app.all('/api/*', () => {
    throw notFound()
  })
  app.use('*', serveStatic({ root: './dist' }))
  return app
}
