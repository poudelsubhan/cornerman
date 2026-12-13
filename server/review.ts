import type Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { type ReviewRequest, ReviewView } from '../shared/contracts'
import { REVIEW_SYSTEM } from './prompts'

const ReviewAnswer = ReviewView.omit({ cached: true })

/** `note` adds facts about the frames after the frame count. */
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
      output_config: { effort: 'medium', format: zodOutputFormat(ReviewAnswer) },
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
  return response.parsed_output
}
