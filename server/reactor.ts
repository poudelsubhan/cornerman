// The only code that talks to Reactor.
import { z } from 'zod'
import { CLIP_SECONDS, GENERATION_DEADLINE_MS, MAX_RUNNING } from '../shared/config'
import type { WhatIfError } from '../shared/contracts'

const MODEL = 'reactor/fast-pan2'
const REQUEST_TIMEOUT_MS = 120_000
const CREATE_ATTEMPTS = 5
const BUSY_WAIT_S = 10
const POLL_WAIT_S = 5

export interface GenerateInput {
  prompt: string
  promptMode: 'raw' | 'rewrite'
  seed: number
  startingFrame?: Uint8Array
}

export interface Output {
  video: Uint8Array
  lastFrame: Uint8Array
  resultJson: string
  caption: string
  rewriteStatus: string
}

type Pending = 'queued' | 'running'

export class ReactorError extends Error {
  /** `detail` is logged, so it must never hold a key or a signed URL. */
  constructor(
    readonly code: WhatIfError,
    detail: string,
  ) {
    super(`reactor ${code}: ${detail}`)
  }
}

const FileSlot = z.object({ file_id: z.string(), presigned_url: z.string() })
const Generation = z.object({
  id: z.string(),
  status: z.enum(['queued', 'running', 'succeeded', 'failed']),
  files: z.array(z.object({ name: z.string(), url: z.string() })).nullish(),
  error: z.object({ code: z.string() }).nullish(),
})
type Files = NonNullable<z.infer<typeof Generation>['files']>

export function createReactor(o: {
  apiKey: string
  baseUrl: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}) {
  const http = o.fetch ?? fetch
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  const now = o.now ?? Date.now
  const limit = createLimiter(MAX_RUNNING)
  const timeout = () => AbortSignal.timeout(REQUEST_TIMEOUT_MS)

  function api(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = { Authorization: `Bearer ${o.apiKey}` }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    return http(`${o.baseUrl}${path}`, {
      method,
      headers,
      signal: timeout(),
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
  }

  async function upload(frame: Uint8Array): Promise<string> {
    const res = await api('POST', '/files', {
      name: 'frame.png',
      size: frame.byteLength,
      mime_type: 'image/png',
    })
    if (!res.ok) throw await httpError('upload', res)
    const slot = FileSlot.parse(await res.json())
    const put = await http(slot.presigned_url, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: new Uint8Array(frame),
      signal: timeout(),
    })
    if (!put.ok) throw new ReactorError('failed', `upload PUT returned ${put.status}`)
    return slot.file_id
  }

  async function create(input: Record<string, unknown>): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      let res: Response
      try {
        res = await api('POST', '/generations', { model: MODEL, input })
      } catch {
        // The request may have arrived and started a paid clip: never send it again.
        throw new ReactorError('failed', 'create lost its connection')
      }
      // A 429 has started nothing, so it is safe to send again.
      if (res.status === 429 && attempt < CREATE_ATTEMPTS) {
        await sleep(retryAfterMs(res, BUSY_WAIT_S))
        continue
      }
      if (!res.ok) throw await httpError('create', res)
      return Generation.parse(await res.json()).id
    }
  }

  /** null means a connection or signed URL failed; polling again gets fresh URLs. */
  async function download(files: Files): Promise<Output | null> {
    const get = async (name: string) => {
      const file = files.find((f) => f.name === name)
      if (!file) throw new ReactorError('failed', `no ${name} in the result`)
      const res = await http(file.url, { signal: timeout() }) // signed URL: no API key
      if (!res.ok) throw new Error(`download returned ${res.status}`)
      return new Uint8Array(await res.arrayBuffer())
    }
    try {
      const [video, lastFrame, result] = await Promise.all([
        get('output.mp4'),
        get('last_frame.png'),
        get('result.json'),
      ])
      const resultJson = new TextDecoder().decode(result)
      return { video, lastFrame, resultJson, ...readCaption(resultJson) }
    } catch (error) {
      if (error instanceof ReactorError) throw error
      return null
    }
  }

  async function follow(id: string, status: (s: Pending) => void): Promise<Output> {
    const started = now()
    for (;;) {
      let waitMs = POLL_WAIT_S * 1000
      // A lost connection, 429 or 5xx only means "ask again".
      const res = await api('GET', `/generations/${id}`).catch(() => null)
      if (res) {
        waitMs = retryAfterMs(res, POLL_WAIT_S)
        if (res.ok) {
          const body: unknown = await res.json().catch(() => null)
          const generation = body === null ? null : Generation.parse(body)
          if (generation?.status === 'succeeded') {
            const output = await download(generation.files ?? [])
            if (output) {
              console.log(`reactor ${id} succeeded ${now() - started}ms`)
              return output
            }
          } else if (generation?.status === 'failed') {
            const code = generation.error?.code ?? 'no_code'
            throw new ReactorError(generationError(code), code)
          } else if (generation) {
            status(generation.status)
          }
        } else if (res.status !== 429 && res.status < 500) {
          throw await httpError('poll', res)
        }
      }
      if (now() - started >= GENERATION_DEADLINE_MS) {
        await api('DELETE', `/sessions/${id}`).catch(() => console.warn(`reactor ${id} cancel failed`))
        throw new ReactorError('timed_out', 'deadline passed')
      }
      await sleep(waitMs)
    }
  }

  /** Every failure leaves here as a ReactorError with a code the game can show. */
  async function settle(label: () => string, work: () => Promise<Output>): Promise<Output> {
    try {
      return await work()
    } catch (error) {
      const known =
        error instanceof ReactorError
          ? error
          : new ReactorError('failed', 'unexpected response or connection error')
      console.error(`reactor ${label()} ${known.message}`)
      throw known
    }
  }

  return {
    generate(input: GenerateInput, on: { id(id: string): void; status(s: Pending): void }): Promise<Output> {
      let label = 'new'
      return limit(() =>
        settle(
          () => label,
          async () => {
            const fileId = input.startingFrame && (await upload(input.startingFrame))
            const id = await create({
              prompt: input.prompt,
              prompt_mode: input.promptMode,
              seed: input.seed,
              seconds: CLIP_SECONDS,
              ...(fileId && { starting_frame: fileId }),
            })
            label = id
            console.log(`reactor ${id} created`)
            on.id(id)
            return follow(id, on.status)
          },
        ),
      )
    },

    /** Picks up a generation started earlier. It takes no slot: nothing new starts. */
    resume(id: string, on: { status(s: Pending): void }): Promise<Output> {
      return settle(
        () => id,
        () => follow(id, on.status),
      )
    },
  }
}

export type Reactor = ReturnType<typeof createReactor>

function createLimiter(max: number) {
  let active = 0
  const waiting: (() => void)[] = []
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active < max) active++
    else await new Promise<void>((start) => waiting.push(start))
    try {
      return await task()
    } finally {
      const next = waiting.shift() // hands this slot straight to the next task
      if (next) next()
      else active--
    }
  }
}

function retryAfterMs(res: Response, fallbackSeconds: number): number {
  const seconds = Number(res.headers.get('Retry-After'))
  return (seconds > 0 ? seconds : fallbackSeconds) * 1000
}

async function httpError(step: string, res: Response): Promise<ReactorError> {
  const body = z.object({ error: z.string() }).safeParse(await res.json().catch(() => null))
  const code: WhatIfError =
    res.status === 402 ? 'no_credit' : res.status === 429 || res.status === 503 ? 'busy' : 'failed'
  return new ReactorError(code, `${step} returned ${res.status} ${body.data?.error ?? ''}`.trim())
}

function generationError(code: string): WhatIfError {
  if (code === 'moderated' || code === 'timed_out') return code
  return code === 'credits_exhausted' ? 'no_credit' : 'failed'
}

/** Finds the `clip_generated` message wherever result.json puts it. */
function readCaption(resultJson: string): { caption: string; rewriteStatus: string } {
  const find = (node: unknown, match: (o: Record<string, unknown>) => boolean): unknown => {
    if (typeof node !== 'object' || node === null) return undefined
    if (!Array.isArray(node) && match(node as Record<string, unknown>)) return node
    for (const child of Object.values(node)) {
      const found = find(child, match)
      if (found !== undefined) return found
    }
    return undefined
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(resultJson)
  } catch {
    parsed = null
  }
  const message = find(parsed, (o) => o.type === 'clip_generated')
  const field = (key: string) => {
    const holder = find(message, (o) => typeof o[key] === 'string') as Record<string, string> | undefined
    return holder?.[key] ?? ''
  }
  return { caption: field('caption'), rewriteStatus: field('rewrite_status') }
}
