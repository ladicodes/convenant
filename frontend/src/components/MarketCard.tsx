import { Link } from 'react-router-dom'
import type { Market } from '../lib/types'
import { fmt } from '../lib/units'
import { relTime } from '../lib/store'

const STATUS: Record<Market['status'], { t: string; c: string }> = {
  OPEN: { t: 'Open', c: 'ok' },
  LOCKED: { t: 'Closed to entry', c: '' },
  FINALIZED: { t: 'Settled', c: '' },
  EXPIRED: { t: 'Expired', c: 'late' },
}

/** Market card: question, deadline in words, what backs it, then the action. Details live on the market page. */
export function MarketCard({ m, now }: { m: Market; now: number }) {
  const g = m.guarantee
  const asset = m.question.split(' ')[0]
  const past = now >= m.deadline
  const st = STATUS[m.status]
  const missed = g?.status === 'TRIGGERED' || (g?.status === 'ACTIVE' && past && m.status !== 'FINALIZED')
  const spotsLeft = g ? g.cap - g.issued : 0n

  return (
    <Link to={`/markets/${m.id}`} className="mc">
      <div className="mc-head">
        <span className="mc-asset">{asset.slice(0, 1)}</span>
        <span className="mc-cat">{m.category}</span>
        <span className={`mc-st ${st.c}`}>{st.t}</span>
      </div>

      <h3 className="mc-q">{m.question}</h3>

      <p className="mc-when">
        {m.status === 'FINALIZED'
          ? `Settled ${m.outcome ? `· ${m.outcome}` : ''}`
          : past
            ? `Deadline passed ${relTime(m.deadline, now)}`
            : `Results due ${relTime(m.deadline, now)}`}
      </p>

      <div className={`mc-cover ${g ? (missed ? 'missed' : 'on') : 'off'}`}>
        {g ? (
          missed ? (
            <span>
              Deadline missed · holders get <b>{fmt(g.ratePerUnit)}</b> per unit
            </span>
          ) : (
            <span>
              <b>+{fmt(g.ratePerUnit)}</b> per unit if late · {fmt(g.reserve)} locked
            </span>
          )
        ) : (
          <span>No cover. Nothing is paid if results are late.</span>
        )}
        {g && m.status === 'OPEN' && (
          <span className="mc-spots">{spotsLeft > 0n ? `${spotsLeft} covered spots left` : 'Cover full'}</span>
        )}
      </div>

      {m.status === 'OPEN' && !past ? (
        <div className="mc-actions">
          <span className="mc-y">Yes 0.50</span>
          <span className="mc-n">No 0.50</span>
        </div>
      ) : (
        <div className="mc-actions one">
          <span>{missed ? 'Claim or trigger' : 'View market'}</span>
        </div>
      )}
    </Link>
  )
}
