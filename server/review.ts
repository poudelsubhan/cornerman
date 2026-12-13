// The film-room review: one Claude call, checked, cached on disk and capped.
import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { MAX_REVIEWS, PROMPT_VERSION, REVIEW_FPS } from '../shared/config'
import { ReviewMoment, type ReviewRequest, ReviewView } from '../shared/contracts'
import { badRequest, HttpError } from './errors'
import { cacheKey, writeAtomic } from './files'
import { cleanText, REVIEW_SYSTEM } from './prompts'

// Looser than ReviewView: one bad moment is dropped below instead of failing the whole review.
const Answer = ReviewView.omit({ cached: true }).extend({
  moments: z.array(ReviewMoment.extend({ frame: z.int(), start: z.int(), whatIf: z.string() })),
})

/** `note` adds facts about the frames after the frame count. null = refused or unreadable. */
export async function callReview(client: Anthropic, request: ReviewRequest, note = '') {
  const image = (data: string) => ({
    type: 'image' as const,
    source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data },
  })
  const count = `There are ${request.frameCount} frames, 8 per second.`
  const response = await client.messages.parse(
    {
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      output_config: { effort: 'medium', format: zodOutputFormat(Answer) },
      system: REVIEW_SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            image(request.reference),
            ...request.sheets.map(image),
            { type: 'text', text: note ? `${count} ${note}` : count },
          ],
        },
      ],
    },
    { timeout: 90_000, maxRetries: 1 },
  )
  return response.stop_reason === 'refusal' ? null : response.parsed_output
}

/** Keeps only moments that point at a real frame and can be simulated. */
function checked(answer: z.infer<typeof Answer>, frameCount: number): ReviewView {
  const moments = answer.moments.flatMap((moment) => {
    const whatIf = cleanText(moment.whatIf)
    // A simulation starts at its mistake or up to a second before it.
    const start = Math.min(moment.frame, Math.max(0, moment.frame - REVIEW_FPS, moment.start))
    return whatIf && moment.frame >= 0 && moment.frame < frameCount ? [{ ...moment, start, whatIf }] : []
  })
  return { ...answer, moments: answer.sure ? moments.slice(0, 3) : [], cached: false }
}

const isJpeg = (base64: string) =>
  Buffer.from(base64.slice(0, 8), 'base64').toString('hex', 0, 3) === 'ffd8ff'

export function createReviews(o: { dir: string; client: Anthropic; max?: number }) {
  mkdirSync(o.dir, { recursive: true })
  let running = false

  return async function review(request: ReviewRequest): Promise<ReviewView> {
    const images = [request.reference, ...request.sheets]
    if (!images.every(isJpeg)) throw badRequest('Frames must be JPEG images.')
    const key = cacheKey(...images, String(request.frameCount), String(PROMPT_VERSION))
    const file = join(o.dir, `${key}.json`)
    const saved = await readFile(file, 'utf8').catch(() => null)
    if (saved) return { ...ReviewView.parse(JSON.parse(saved)), cached: true }

    if (running) throw new HttpError(429, 'limit_reached', 'A review is already running.')
    // Every call is counted, because a failed one can still be billed.
    const calls = readdirSync(o.dir).filter((name) => name.endsWith('.call')).length
    if (calls >= (o.max ?? MAX_REVIEWS))
      throw new HttpError(429, 'limit_reached', 'This session has used all its reviews.')
    running = true
    try {
      writeFileSync(join(o.dir, `${randomUUID()}.call`), '')
      const answer = await callReview(o.client, request).catch((error: unknown) => {
        console.warn(`review failed: ${error instanceof Error ? error.name : 'unknown'}`)
        return null
      })
      if (!answer) throw new HttpError(503, 'unavailable', 'The review is not available right now.')
      const view = checked(answer, request.frameCount)
      writeAtomic(file, JSON.stringify(view))
      return view
    } finally {
      running = false
    }
  }
}
