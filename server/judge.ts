// Asks Claude whether a simulated move worked. It never blocks a clip: any trouble means 'unclear'.
import { readFile } from 'node:fs/promises'
import type Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { WhatIfOutcome } from '../shared/contracts'
import { ffmpeg } from './ffmpeg'
import { JUDGE_SYSTEM } from './prompts'

const Answer = z.object({ outcome: WhatIfOutcome, reason: z.string() })

export interface Verdict {
  outcome: WhatIfOutcome
  reason: string | null
}
export type Judge = (video: string, text: string) => Promise<Verdict>

const UNCLEAR: Verdict = { outcome: 'unclear', reason: null }

/** `client` null means judging is switched off. */
export function createJudge(client: Anthropic | null): Judge {
  return async (video, text) => {
    if (!client) return UNCLEAR
    try {
      const sheet = `${video}.sheet.jpg`
      await ffmpeg(['-i', video, '-vf', 'fps=2,scale=624:-1,tile=2x5', '-frames:v', '1', sheet])
      const data = (await readFile(sheet)).toString('base64')
      const response = await client.messages.parse(
        {
          model: 'claude-opus-5-5',
          max_tokens: 2000,
          output_config: { effort: 'low', format: zodOutputFormat(Answer) },
          system: JUDGE_SYSTEM,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
                { type: 'text', text: `The move: ${JSON.stringify(text)}` },
              ],
            },
          ],
        },
        { timeout: 20_000, maxRetries: 1 },
      )
      const answer = response.stop_reason === 'refusal' ? null : response.parsed_output
      return answer ? { outcome: answer.outcome, reason: answer.reason.slice(0, 120) } : UNCLEAR
    } catch (error) {
      console.warn(`judge failed: ${error instanceof Error ? error.name : 'unknown'}`)
      return UNCLEAR
    }
  }
}
