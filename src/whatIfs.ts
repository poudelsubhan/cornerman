// The browser's side of the what-ifs: submit, poll, settle. It outlives the screens.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError, type WhatIfRequest, WhatIfView } from '../shared/contracts'

const POLL_MS = 1000

export interface WhatIfItem {
  /** Stable for the life of the card, also across "Try again". */
  key: string
  request: WhatIfRequest
  view: WhatIfView
  /** Order in which results turned out to work; null until one does. */
  workedAt: number | null
}

export const isFinished = (view: WhatIfView) => view.status === 'ready' || view.status === 'failed'

const placeholder = (request: WhatIfRequest): WhatIfView => ({
  id: '',
  status: 'queued',
  attack: request.source.kind === 'attack' ? request.source.attack : null,
  text: request.text,
  seed: request.seed,
  outcome: null,
  reason: null,
  elapsedMs: 0,
  cached: false,
  error: null,
})

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiError['error']['code'] | null,
    message: string,
  ) {
    super(message)
  }
}

export async function failureFrom(res: Response): Promise<ApiFailure> {
  const body = ApiError.safeParse(await res.json().catch(() => null))
  return new ApiFailure(res.status, body.data?.error.code ?? null, body.data?.error.message ?? '')
}

export function createWhatIfStore(http: typeof fetch = (input, init) => fetch(input, init)) {
  let items: WhatIfItem[] = []
  const listeners = new Set<() => void>()
  const tickets = new Map<string, number>()
  const polling = new Set<string>()
  let made = 0
  let asked = 0
  let worked = 0

  const set = (next: WhatIfItem[]) => {
    items = next
    for (const listener of listeners) listener()
  }
  const find = (key: string) => items.find((item) => item.key === key)

  /** An answer counts only if its card still waits for this very request. */
  function apply(key: string, ticket: number, view: WhatIfView) {
    const item = find(key)
    if (!item || tickets.get(key) !== ticket) return
    const workedNow = view.outcome === 'worked' && item.workedAt === null
    const next = { ...item, view, workedAt: workedNow ? ++worked : item.workedAt }
    set(items.map((other) => (other === item ? next : other)))
  }

  const fail = (key: string, ticket: number) => {
    const item = find(key)
    if (item) apply(key, ticket, { ...item.view, status: 'failed', error: 'failed' })
  }

  async function call(path: string, body?: unknown): Promise<WhatIfView> {
    const res = await http(
      path,
      body === undefined
        ? undefined
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    )
    if (!res.ok) throw await failureFrom(res)
    return WhatIfView.parse(await res.json())
  }

  /** Returns the card's key at once; the card fills in as answers arrive. */
  function submit(request: WhatIfRequest, key = `w${++made}`): string {
    const ticket = ++asked
    tickets.set(key, ticket)
    const item: WhatIfItem = { key, request, view: placeholder(request), workedAt: null }
    set(find(key) ? items.map((other) => (other.key === key ? item : other)) : [...items, item])
    call('/api/what-ifs', request).then(
      (view) => apply(key, ticket, view),
      () => fail(key, ticket),
    )
    return key
  }

  async function poll() {
    const waiting = items.filter((item) => item.view.id && !isFinished(item.view) && !polling.has(item.key))
    await Promise.all(
      waiting.map(async ({ key, view }) => {
        const ticket = tickets.get(key) ?? 0
        polling.add(key)
        try {
          apply(key, ticket, await call(`/api/what-ifs/${view.id}`))
        } catch (error) {
          // Anything but "no such clip" may pass: ask again next time.
          if (error instanceof ApiFailure && error.status === 404) fail(key, ticket)
        } finally {
          polling.delete(key)
        }
      }),
    )
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    items: () => items,
    submit,
    retry(key: string) {
      const item = find(key)
      if (item) submit(item.request, key)
    },
    remove(key: string) {
      tickets.delete(key)
      set(items.filter((item) => item.key !== key))
    },
    /** The player settles a result the judge could not. */
    async settle(key: string, outcome: 'worked' | 'failed') {
      const item = find(key)
      if (!item) return
      const ticket = tickets.get(key) ?? 0
      // If this fails the question simply stays on the card.
      await call(`/api/what-ifs/${item.view.id}/call`, { outcome }).then(
        (view) => apply(key, ticket, view),
        () => {},
      )
    },
    async video(id: string): Promise<Blob> {
      const res = await http(`/api/what-ifs/${id}/video`)
      if (!res.ok) throw await failureFrom(res)
      return res.blob()
    },
    poll,
    start() {
      const timer = setInterval(() => void poll(), POLL_MS)
      return () => clearInterval(timer)
    },
  }
}
export type WhatIfStore = ReturnType<typeof createWhatIfStore>

/** Made once, in App, so runs survive screen changes. */
export function useWhatIfs() {
  const [store] = useState(() => createWhatIfStore())
  useEffect(() => store.start(), [store])
  const items = useSyncExternalStore(store.subscribe, store.items)
  return { store, items }
}

/** An object URL for a finished clip, or null while there is none to show. */
export function useClipUrl(store: WhatIfStore, view: WhatIfView | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  const id = view && (view.status === 'judging' || view.status === 'ready') ? view.id : null
  useEffect(() => {
    setUrl(null)
    if (!id) return
    let made: string | null = null
    let gone = false
    store.video(id).then(
      (video) => {
        if (gone) return
        made = URL.createObjectURL(video)
        setUrl(made)
      },
      () => {},
    )
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [id, store])
  return url
}

/**
 * The player's move for a round: the one chosen in the corner, or else the first of that corner's
 * to turn out to work, even if that happens after the round has started.
 */
export function pickMove(
  items: WhatIfItem[],
  chosen: string | null,
  cornerKeys: string[],
): WhatIfItem | undefined {
  const usable = (item: WhatIfItem) => item.view.outcome === 'worked' && item.view.attack !== null
  return (
    items.find((item) => item.key === chosen && usable(item)) ??
    items
      .filter((item) => cornerKeys.includes(item.key) && usable(item))
      .sort((a, b) => (a.workedAt ?? 0) - (b.workedAt ?? 0))[0]
  )
}
