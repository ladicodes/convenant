import { useState } from 'react'
import { Link } from 'react-router-dom'
import { relTime, useClient } from '../lib/store'
import { fmt, UNIT } from '../lib/units'
import { useNow } from './ui'
import { Icon } from './Icon'

const AMOUNTS = [5, 10, 25, 50]

/** Landing CTA: a small working ticket for the protected market. Buying happens on the market page. */
export function YourMove() {
  const c = useClient()
  const now = useNow()
  const m = c.market('sol-240-c')!
  const g = m.guarantee!
  const [side, setSide] = useState<'YES' | 'NO'>('YES')
  const [units, setUnits] = useState(10)
  const u = BigInt(units)

  return (
    <section className="move">
      <div className="move-inner">
        <div className="move-text">
          <span className="label seal-text">Your move</span>
          <h2>
            Pick a side. <span className="serif">The wait is covered.</span>
          </h2>
          <p className="move-sub">
            Take YES or NO on a protected market. If the result comes late, you’re paid extra from the creator’s reserve,
            whichever side you took.
          </p>
          <div className="ctas move-ctas">
            <Link to="/markets" className="btn btn-seal btn-lg">
              Browse markets <Icon name="arrowRight" className="arr" />
            </Link>
            <Link to="/verify" className="btn btn-lg">
              Verify a reserve
            </Link>
          </div>
        </div>

        <div className="tk">
          <div className="tk-q">
            <span className="mc-asset">S</span>
            <div>
              <b>{m.question}</b>
              <span className="muted">Results due {relTime(m.deadline, now)}</span>
            </div>
          </div>

          <div className="tk-sides" role="group" aria-label="Side">
            {(['YES', 'NO'] as const).map((s) => (
              <button key={s} aria-pressed={side === s} className={s === 'YES' ? 'y' : 'n'} onClick={() => setSide(s)}>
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
              <dt>If {side === 'YES' ? 'Yes' : 'No'} is right</dt>
              <dd className="num">{fmt(u * UNIT)}</dd>
            </div>
            <div className="cov">
              <dt>Extra if the result is late</dt>
              <dd className="num">+{fmt(u * g.ratePerUnit)}</dd>
            </div>
          </dl>

          <Link to={`/markets/${m.id}`} className={`tk-go ${side === 'YES' ? 'y' : 'n'}`}>
            Continue with {side === 'YES' ? 'Yes' : 'No'} · {fmt(u * (UNIT / 2n))}
          </Link>
          <span className="tk-foot muted">
            {fmt(g.reserve)} locked · {(g.cap - g.issued).toString()} covered spots left
          </span>
        </div>
      </div>
    </section>
  )
}
