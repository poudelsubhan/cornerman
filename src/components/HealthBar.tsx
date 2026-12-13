import type { ReactNode } from 'react'

export function HealthBar({
  side,
  name,
  value,
  children,
}: {
  side: 'you' | 'him'
  name: string
  value: number
  children?: ReactNode
}) {
  const who = (
    <span className="who display">
      {side === 'you' && <i className="chip chip-you" />}
      {name}
      {side === 'him' && <i className="chip chip-him" />}
    </span>
  )
  const number = <span className="num hp-n">{value}</span>
  return (
    <div className={`hp hp-${side}`}>
      <div className="hp-top">
        {side === 'you' ? who : number}
        {side === 'you' ? number : who}
      </div>
      <div className="meter" aria-hidden="true">
        <i style={{ width: `${value}%` }} />
      </div>
      {children}
    </div>
  )
}
