export const ROUNDS = 3
export const ROUND_SECONDS = 45
export const CORNER_SECONDS = 60

export const HEALTH = 100
export const HIT_DAMAGE = [12, 14, 16] as const // per round
export const COUNTER_DAMAGE = 6
export const SIGNATURE_DAMAGE = 25
export const SIGNATURE_USES_PER_ROUND = 2

export const ROUND_SPEED = [1, 1.15, 1.3] as const // playback rate of the load-up, per round
export const IDLE_SECONDS = [
  [1.2, 2.0],
  [0.9, 1.6],
  [0.6, 1.3],
] as const // [min, max] wait before a punch, per round

export const CLIP_SECONDS = 5
export const MAX_RUNNING = 3
export const GENERATION_DEADLINE_MS = 300_000

// Spend limits, counted from files in runs/, so a restart does not reset them.
export const MAX_LIVE_CLIPS = 60
export const MAX_REVIEWS = 30

export const REVIEW_FPS = 8
export const REVIEW_MAX_SECONDS = 12
export const PROMPT_VERSION = 3
