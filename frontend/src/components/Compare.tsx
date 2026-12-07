import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Market } from '../lib/types'
import { fmt } from '../lib/units'
import { relTime } from '../lib/store'
import { Icon } from './Icon'

type Outcome = 'late' | 'ontime'

/**
 * Two tickets for the same event. The reader sets a position size and an outcome,
 * and both tickets show what that position is owed under each market's rules.
 */
export function Compare({ bare, covered, now }: { bare: Market; covered: Market; now: number }) {
  const g = covered.guarantee!
  const [units, setUnits] = useState(10)
  const [out, setOut] = useState<Outcome>('late')
  const late = out === 'late'
  const benefit = BigInt(units) * g.ratePerUnit
  const fill = Number((g.issued * 1000n) / g.cap) / 10
  const step = (d: number) => setUnits((u) => Math.min(Number(g.cap - g.issued) || 1, Math.max(1, u + d)))

  const features: { k: string; a: string | null; b: string }[] = [
    { k: 'Reserve on-chain', a: null, b: `${fmt(g.reserve)}` },
    { k: 'Locked from the creator', a: null, b: 'ReserveLocked' },
    { k: 'Eligibility frozen at cutoff', a: null, b: relTime(covered.cutoff, now) },
    { k: 'Claim without the website', a: null, b: 'claim_benefit' },
  ]

  return (
    <div className="cmp-v2">
      <div className="cx-controls">
        <div className="cx-q">
          <span className="label">Same event · {covered.category}</span>
          <b>{covered.question}</b>
        </div>
        <div className="cx-knobs">
          <div className="cx-units" role="group" aria-label="Position size">
            <button onClick={() => step(-5)} aria-label="Fewer units">
              −
            </button>
            <span>{units} units</span>
            <button onClick={() => step(5)} aria-label="More units">
              +
            </button>
          </div>
          <div className="cx-out" role="group" aria-label="Outcome">
            <button className="ok" aria-pressed={!late} onClick={() => setOut('ontime')}>
              Settles on time
            </button>
            <button className="late" aria-pressed={late} onClick={() => setOut('late')}>
              Misses deadline
            </button>
          </div>
        </div>
      </div>

      <div className="cx">
        <article className="cx-card a">
          <div className="cx-top">
            <span className="label">Market A</span>
            <span className="tag">
              <span className="dot" />
              Unfunded
            </span>
          </div>
          <div className="cx-name">Promise only</div>
          <div className="cx-pay">
            <span className="label">{late ? 'Extra if late' : 'Extra'}</span>
            <span className="cx-amt num">
              0.00<small>test units</small>
            </span>
            <span className="cx-why">
              {late ? 'Refund under market rules. Nothing for the wait.' : 'Normal payout. Nothing changes.'}
            </span>
          </div>
          <ul className="cx-list">
            {features.map((f) => (
              <li key={f.k}>
                <i className="n">—</i>
                <span>{f.k}</span>
                <span />
              </li>
            ))}
          </ul>
          <Link to={`/markets/${bare.id}`} className="btn btn-sm cx-go">
            Open market A
          </Link>
        </article>

        <article className="cx-card b">
          <div className="cx-top">
            <span className="label seal-text">Market B</span>
            <span className="tag seal">
              <span className="dot" />
              Guarantee {g.status}
            </span>
          </div>
          <div className="cx-name">Backed by Covenant</div>
          <div className="cx-pay">
            <span className="label">{late ? 'Extra if late' : 'Extra'}</span>
            <span className={`cx-amt num ${late ? 'seal-text' : ''}`}>
              {late ? `+${fmt(benefit)}` : '0.00'}
              <small>test units</small>
            </span>
            <span className="cx-why">
              {late
                ? `${units} units × ${fmt(g.ratePerUnit)}, paid from the reserve on top of your refund. YES or NO.`
                : 'Normal payout. The reserve goes back to the creator.'}
            </span>
          </div>
          <ul className="cx-list">
            {features.map((f) => (
              <li key={f.k}>
                <Icon name="check" size={14} className="y" />
                <span>{f.k}</span>
                <span className="mono">{f.b}</span>
              </li>
            ))}
          </ul>
          <div className="cx-cap">
            <span>Capacity</span>
            <span className="cx-bar">
              <i style={{ width: `${fill}%` }} />
            </span>
            <span>
              {g.issued.toString()}/{g.cap.toString()}
            </span>
          </div>
          <Link to={`/markets/${covered.id}`} className="btn btn-sm btn-seal cx-go">
            Open market B <Icon name="arrowRight" className="arr" />
          </Link>
        </article>
      </div>
    </div>
  )
}
