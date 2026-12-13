import { describe, expect, it } from 'vitest'
import { LIBRARY_CLIP_IDS, WhatIfRequest } from './contracts'

describe('contracts', () => {
  it('names the 16 library clips once each', () => {
    expect(new Set(LIBRARY_CLIP_IDS).size).toBe(16)
  })

  it('refuses a frame id that could leave the frames folder', () => {
    const request = { source: { kind: 'film', frameId: '../../.env' }, text: 'duck under it', seed: 1 }
    expect(WhatIfRequest.safeParse(request).success).toBe(false)
  })
})
