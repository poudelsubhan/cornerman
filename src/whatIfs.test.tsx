import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { WhatIfError, type WhatIfRequest, type WhatIfView } from '../shared/contracts'
import { ERRORS, WhatIfCard } from './components/WhatIfCard'
import { coachLine } from './screens/Corner'
import { createWhatIfStore, pickMove, type WhatIfItem } from './whatIfs'

const request: WhatIfRequest = { source: { kind: 'attack', attack: 'jab' }, text: 'duck it', seed: 1 }
const view = (change: Partial<WhatIfView> = {}): WhatIfView => ({
  id: 'a',
  status: 'running',
  attack: 'jab',
  text: 'duck it',
  seed: 1,
  outcome: null,
  reason: null,
  elapsedMs: 14_000,
  cached: false,
  error: null,
  ...change,
})
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** A server whose answers are released by the test, in any order. */
function server() {
  const answers: ((res: Response) => void)[] = []
  const http = vi.fn(() => new Promise<Response>((answer) => answers.push(answer)))
  const store = createWhatIfStore(http as unknown as typeof fetch)
  const answer = async (index: number, res: Response) => {
    answers[index]?.(res)
    await new Promise((done) => setTimeout(done))
  }
  return { store, http, answer }
}

describe('what-if store', () => {
  it('ignores a late answer for a card that was submitted again', async () => {
    const { store, answer } = server()
    const key = store.submit(request)
    store.retry(key)
    await answer(1, json(view({ id: 'new' })))
    await answer(0, json(view({ id: 'old' })))
    expect(store.items().map((item) => item.view.id)).toEqual(['new'])
  })

  it('ignores an answer for a card that was removed', async () => {
    const { store, answer } = server()
    store.remove(store.submit(request))
    await answer(0, json(view()))
    expect(store.items()).toEqual([])
  })

  it('polls one request at a time and remembers what worked first', async () => {
    const { store, http, answer } = server()
    store.submit(request)
    store.submit({ ...request, text: 'slip it' })
    await answer(0, json(view({ id: 'a' })))
    await answer(1, json(view({ id: 'b' })))
    void store.poll()
    void store.poll()
    expect(http).toHaveBeenCalledTimes(4)
    await answer(3, json(view({ id: 'b', status: 'ready', outcome: 'worked' })))
    await answer(2, json(view({ id: 'a', status: 'ready', outcome: 'worked' })))
    expect(store.items().map((item) => item.workedAt)).toEqual([2, 1])
  })

  it('shows a failed submit as a failed card', async () => {
    const { store, answer } = server()
    store.submit(request)
    await answer(0, json({ error: { code: 'unavailable', message: 'x' } }, 503))
    expect(store.items()[0]?.view).toMatchObject({ status: 'failed', error: 'failed' })
  })
})

const card = (change: Partial<WhatIfView>) => {
  const item: WhatIfItem = { key: 'k', request, view: view(change), workedAt: null }
  return renderToStaticMarkup(
    <WhatIfCard item={item} store={createWhatIfStore()} round={2} onChoose={() => {}} onEdit={() => {}} />,
  )
}
const escaped = (text: string) => renderToStaticMarkup(<i>{text}</i>).slice(3, -4)

describe('what-if card', () => {
  it.each(WhatIfError.options)('says what went wrong for %s', (error) => {
    expect(card({ status: 'failed', error })).toContain(escaped(ERRORS[error].text))
  })

  it('offers "Use this" only for a move that worked', () => {
    const ready = { status: 'ready' as const }
    expect(card({ ...ready, outcome: 'worked' })).toContain('Use this in round 2')
    for (const outcome of ['failed', 'unclear'] as const)
      expect(card({ ...ready, outcome })).not.toContain('Use this')
    expect(card({ ...ready, outcome: 'unclear' })).toContain('Hard to tell. Did it work?')
  })

  it('says where the clip came from once there is one', () => {
    expect(card({ status: 'running' })).not.toContain('Simulated')
    expect(card({ status: 'ready', outcome: 'worked' })).toContain('Simulated by FastPAN2 in 14 s')
    expect(card({ status: 'ready', outcome: 'worked', cached: true })).toContain('Simulated earlier')
  })
})

it('coaches only from what happened', () => {
  expect(coachLine('jab', 2, true)).toBe(
    'His jab caught you twice. Watch his left shoulder, then slip right.',
  )
  expect(coachLine('hook', 0, true)).toBe('Watch his left elbow, then duck.')
  expect(coachLine('jab', 0, false)).toBe('He never touched you. Invent something new.')
})

it('uses the chosen move, else the first from the corner to work', () => {
  const item = (key: string, workedAt: number | null, change: Partial<WhatIfView> = {}): WhatIfItem => ({
    key,
    request,
    view: view({ status: 'ready', outcome: workedAt ? 'worked' : 'failed', ...change }),
    workedAt,
  })
  const items = [item('a', 2), item('b', 1), item('c', null), item('film', 3, { attack: null })]
  expect(pickMove(items, null, ['a', 'b', 'c'])?.key).toBe('b')
  expect(pickMove(items, 'a', ['a', 'b'])?.key).toBe('a')
  expect(pickMove(items, null, ['c', 'film'])).toBeUndefined()
})
