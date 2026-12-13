import { z } from 'zod'

export const ATTACKS = ['jab', 'cross', 'hook'] as const
export const AttackId = z.enum(ATTACKS)
export type AttackId = z.infer<typeof AttackId>

export const DEFENCES = ['slipLeft', 'slipRight', 'duck'] as const
export const Defence = z.enum(DEFENCES)
export type Defence = z.infer<typeof Defence>

export const Action = z.enum([...DEFENCES, 'counter', 'signature'])
export type Action = z.infer<typeof Action>

/** The one right answer to each punch from an orthodox opponent facing the player. */
export const CORRECT: Record<AttackId, Defence> = { jab: 'slipRight', cross: 'slipLeft', hook: 'duck' }

type PerAttack = `${'tell' | 'hit' | 'dodge' | 'counter'}-${AttackId}`
export type LibraryClipId = 'intro' | 'guard' | 'win' | 'lose' | PerAttack
export const LIBRARY_CLIP_IDS: readonly LibraryClipId[] = [
  'intro',
  'guard',
  'win',
  'lose',
  ...ATTACKS.flatMap((a): PerAttack[] => [`tell-${a}`, `hit-${a}`, `dodge-${a}`, `counter-${a}`]),
]
export type ClipId = LibraryClipId | `whatif:${string}`

export type SoundName = 'bell' | 'whoosh' | 'punch_you' | 'punch_him' | 'crowd_up' | 'crowd_down'

/** Times are seconds of media time. */
export const ClipEntry = z.object({ file: z.string(), startAt: z.number(), endAt: z.number() })
export type ClipEntry = z.infer<typeof ClipEntry>

export const AttackTiming = z.object({
  tellAt: z.number(), // on the tell clip
  decideAt: z.number(), // on the tell clip
  tellRate: z.number(), // playback rate from tellAt to decideAt in round 1
  counterAt: z.number(), // on the dodge clip
  frame: z.string(), // PNG at decideAt, 1248x704
})
export type AttackTiming = z.infer<typeof AttackTiming>

/** public/library/fighter.json */
export const FighterLibrary = z.object({
  name: z.string(),
  clips: z.record(z.enum(LIBRARY_CLIP_IDS), ClipEntry),
  attacks: z.record(AttackId, AttackTiming),
})
export type FighterLibrary = z.infer<typeof FighterLibrary>

export interface HitRecord {
  round: 1 | 2 | 3
  attack: AttackId
  answer: Defence | null // null = did not move in time
}

export interface Signature {
  whatIfId: string
  attack: AttackId
  label: string
  video: Blob
}

export const WhatIfStatus = z.enum(['queued', 'running', 'judging', 'ready', 'failed'])
export type WhatIfStatus = z.infer<typeof WhatIfStatus>

export const WhatIfOutcome = z.enum(['worked', 'failed', 'unclear'])
export type WhatIfOutcome = z.infer<typeof WhatIfOutcome>

export const WhatIfError = z.enum(['moderated', 'busy', 'no_credit', 'limit_reached', 'timed_out', 'failed'])
export type WhatIfError = z.infer<typeof WhatIfError>

/** sha256 of an uploaded frame. The pattern also keeps it safe to use in a file path. */
export const FrameId = z.string().regex(/^[0-9a-f]{64}$/)

export const WhatIfRequest = z.object({
  source: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('attack'), attack: AttackId }),
    z.object({ kind: z.literal('film'), frameId: FrameId }),
  ]),
  text: z.string().min(3).max(140),
  seed: z.int().nonnegative(),
})
export type WhatIfRequest = z.infer<typeof WhatIfRequest>

export const WhatIfView = z.object({
  id: z.string(),
  status: WhatIfStatus,
  attack: AttackId.nullable(),
  text: z.string(),
  seed: z.int().nonnegative(),
  outcome: WhatIfOutcome.nullable(),
  reason: z.string().nullable(),
  elapsedMs: z.number().nonnegative(),
  cached: z.boolean(),
  error: WhatIfError.nullable(),
})
export type WhatIfView = z.infer<typeof WhatIfView>

export const MomentKind = z.enum([
  'guard_down',
  'chin_up',
  'off_balance',
  'square_stance',
  'reaching',
  'missed_counter',
  'other',
])
export type MomentKind = z.infer<typeof MomentKind>

export const ReviewRequest = z.object({
  reference: z.base64(), // JPEG with the boxer ringed
  sheets: z.array(z.base64()).min(1).max(16), // JPEG frame grids
  frameCount: z.int().min(1).max(96),
})
export type ReviewRequest = z.infer<typeof ReviewRequest>

export const ReviewMoment = z.object({
  frame: z.int().nonnegative(), // where the mistake shows
  start: z.int().nonnegative(), // where its simulation begins, at or before `frame`
  kind: MomentKind,
  observation: z.string(),
  fix: z.string(),
  whatIf: z.string().max(140),
})
export type ReviewMoment = z.infer<typeof ReviewMoment>

export const ReviewView = z.object({
  boxer: z.string(),
  sure: z.boolean(),
  summary: z.string(),
  moments: z.array(ReviewMoment).max(3),
  cached: z.boolean(),
})
export type ReviewView = z.infer<typeof ReviewView>

export const ApiError = z.object({
  error: z.object({
    code: z.enum(['bad_request', 'not_found', 'too_large', 'limit_reached', 'unavailable']),
    message: z.string(),
  }),
})
export type ApiError = z.infer<typeof ApiError>
