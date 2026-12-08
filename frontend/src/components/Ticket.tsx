import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Market } from '../lib/types'
import { fmt, UNIT } from '../lib/units'

const AMOUNTS = [5, 10, 25, 50]

/** Trade ticket for one market: side, size, what you pay, what you get, extra if late. */
export function Ticket({
  m,
  side,
  setSide,
  units: cu,
  setUnits: csu,
  onPlace,
  milk,
}: {
  m: Market
  side?: 'YES' | 'NO'
  setSide?: (s: 'YES' | 'NO') => void
  units?: number
  setUnits?: (n: number) => void
  /** When given, the main button places the position here instead of linking to the market page. */
  onPlace?: (side: 'YES' | 'NO', units: number) => void
  /** Draw on the milk surface: used where the ticket is the page's commit point. */
  milk?: boolean
}) {
  const g = m.guarantee
  const [ownSide, setOwn] = useState<'YES' | 'NO'>('YES')
  const sd = side ?? ownSide
  const pick = setSide ?? setOwn
  const [own, setOwnUnits] = useState(10)
  const units = cu ?? own
  const setUnits = csu ?? setOwnUnits
  const u = BigInt(units)
  return (
    <div className={`tk ${milk ? 'milk' : ''}`}>
      <div className="tk-sides" role="group" aria-label="Side">
        {(['YES', 'NO'] as const).map((s) => (
          <button key={s} aria-pressed={sd === s} className={s === 'YES' ? 'y' : 'n'} onClick={() => pick(s)}>
            {s === 'YES' ? 'Yes' : 'No'}
            <span className="mono">0.50</span>
          </button>
        ))}
      </div>
      <div className="tk-amt" role="group" aria-label="Units">
        {AMOUNTS.map((a) => (
          <button key={a} aria-pressed={units === a} onClick={() => setUnits(a)}>
            {a} units
          </button>
        ))}
      </div>
      <dl className="tk-sum">
        <div>
          <dt>You pay</dt>
          <dd className="num">{fmt(u * (UNIT / 2n))}</dd>
        </div>
        <div>
          <dt>If {sd === 'YES' ? 'Yes' : 'No'} is right</dt>
          <dd className="num">{fmt(u * UNIT)}</dd>
        </div>
        <div className="cov">
          <dt>Extra if the result is late</dt>
          <dd className="num">{g ? `+${fmt(u * g.ratePerUnit)}` : 'none'}</dd>
        </div>
      </dl>
      {onPlace ? (
        <button className={`tk-go ${sd === 'YES' ? 'y' : 'n'}`} onClick={() => onPlace(sd, units)}>
          Take {sd === 'YES' ? 'Yes' : 'No'} · {fmt(u * (UNIT / 2n))}
        </button>
      ) : (
        <Link to={`/markets/${m.id}`} className={`tk-go ${sd === 'YES' ? 'y' : 'n'}`}>
          Continue with {sd === 'YES' ? 'Yes' : 'No'} · {fmt(u * (UNIT / 2n))}
        </Link>
      )}
      {g && (
        <span className="tk-foot muted">
          {fmt(g.reserve)} locked · {(g.cap - g.issued).toString()} covered spots left
        </span>
      )}
    </div>
  )
}
