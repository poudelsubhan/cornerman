import type { WhatIfError } from '../../shared/contracts'
import { PUNCH } from '../punches'
import { useClipUrl, type WhatIfItem, type WhatIfStore } from '../whatIfs'
import { Icon } from './Icon'

export const ERRORS: Record<WhatIfError, { text: string; action: 'retry' | 'edit' | null }> = {
  moderated: { text: "FastPAN2 wouldn't simulate that. Describe the move differently.", action: 'edit' },
  busy: { text: 'FastPAN2 is busy. Try again in a moment.', action: 'retry' },
  no_credit: { text: 'The simulation account is out of credit.', action: null },
  limit_reached: { text: 'This session has used all its simulations.', action: null },
  timed_out: { text: 'That took too long. Try again.', action: 'retry' },
  failed: { text: "That simulation didn't finish. Try again.", action: 'retry' },
}

/** No further clip can be made this session. */
export const blocksMore = (item: WhatIfItem) =>
  item.view.error === 'no_credit' || item.view.error === 'limit_reached'

export function WhatIfCard({
  item,
  store,
  poster,
  compact = false,
  chosen = false,
  round,
  onChoose,
  onEdit,
}: {
  item: WhatIfItem
  store: WhatIfStore
  /** The frame the simulation starts from, shown until there is a clip. */
  poster?: string | undefined
  /** No picture or move text: the film room shows those itself. */
  compact?: boolean
  chosen?: boolean
  round?: number
  onChoose?(): void
  onEdit?(): void
}) {
  const { view } = item
  const clip = useClipUrl(store, compact ? undefined : view)
  const simulated = view.status === 'judging' || view.status === 'ready'
  return (
    <article className={`card ${chosen ? 'chosen' : ''} ${compact ? 'compact' : ''}`}>
      {!compact && (
        <div className="card-media-wrap">
          <div className={`media media-video card-media ${simulated ? '' : 'dim'}`}>
            {clip ? (
              <video src={clip} autoPlay loop muted playsInline aria-label="Simulated clip" />
            ) : (
              poster && <img src={poster} alt="" />
            )}
          </div>
          {view.attack && <span className="tag-him">{PUNCH[view.attack].title}</span>}
        </div>
      )}
      <div className="card-body">
        {!compact && <p className="card-text">“{view.text}”</p>}
        <div role="status">
          <Status item={item} />
        </div>
        {view.reason && <p className="card-reason">{view.reason}</p>}
        <div className="row">
          {view.outcome === 'worked' && view.attack && onChoose && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-pressed={chosen}
              onClick={onChoose}
            >
              <span className="when-on">
                <Icon name="check" />
              </span>
              Use this in round {round}
            </button>
          )}
          {view.status === 'ready' && view.outcome === 'unclear' && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void store.settle(item.key, 'worked')}
              >
                Yes
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void store.settle(item.key, 'failed')}
              >
                No
              </button>
            </>
          )}
          {view.error && ERRORS[view.error].action === 'retry' && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => store.retry(item.key)}>
              Try again
            </button>
          )}
          {view.error && ERRORS[view.error].action === 'edit' && onEdit && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onEdit}>
              Edit
            </button>
          )}
          {simulated && (
            <p className="card-foot">
              {view.cached
                ? 'Simulated earlier'
                : `Simulated by FastPAN2 in ${Math.round(view.elapsedMs / 1000)} s`}
            </p>
          )}
        </div>
      </div>
    </article>
  )
}

function Status({ item: { view } }: { item: WhatIfItem }) {
  if (view.error)
    return (
      <p className="card-status status-line is-alert">
        <Icon name="alert" />
        <span>{ERRORS[view.error].text}</span>
      </p>
    )
  if (view.status === 'queued')
    return (
      <p className="card-status status-line muted">
        <Icon name="clock" />
        Waiting to start
      </p>
    )
  if (view.status === 'running' || view.status === 'judging')
    return (
      <p className="card-status status-line">
        <i className="pulse" aria-hidden="true" />
        {view.status === 'running'
          ? `Simulating · ${Math.round(view.elapsedMs / 1000)} s`
          : 'Checking the result'}
      </p>
    )
  if (view.outcome === 'worked')
    return (
      <p className="card-status status-line is-good">
        <Icon name="check" />
        It worked
      </p>
    )
  if (view.outcome === 'failed')
    return (
      <p className="card-status status-line">
        <Icon name="cross" />
        It didn't work
      </p>
    )
  return (
    <p className="card-status status-line is-alert">
      <Icon name="ask" />
      Hard to tell. Did it work?
    </p>
  )
}
