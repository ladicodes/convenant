import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { clock } from '../lib/store'
import { fmtTest } from '../lib/wallet'
import { useChainMarkets } from './hooks'
import { useNow } from '../components/ui'

/** Countdown; past a day it reads 6d 03:04 so the figure stays short. */
const until = (s: number) =>
  s >= 86400 ? `${Math.floor(s / 86400)}d ${clock(s % 86400).slice(0, 5)}` : clock(s)

/** Landing hero card for the next open market on devnet, read from the program. Shows `fallback`
 *  (the simulated card) while loading or when no devnet market is open. */
export default function LivePromise({ fallback }: { fallback: ReactNode }) {
  const s = useChainMarkets()
  const tick = useNow()
  if (s.state !== 'ok') return <>{fallback}</>
  const open = s.markets.filter((m) => m.phase === 'OPEN').sort((a, b) => a.deadline - b.deadline)
  const m = open[0]
  if (!m) return <>{fallback}</>
  const now = Math.max(s.now, tick) // cluster time at the last read, then the local clock ticks it on
  const entry = Math.max(600, m.deadline - m.cutoff)
  const start = m.cutoff - entry
  const span = m.deadline - start
  const done = Math.min(1, Math.max(0, (now - start) / span))
  const cut = (m.cutoff - start) / span
  const left = m.maxSets - m.issuedSets
  return (
    <Link to={`/devnet/${m.address}`} className="hx-card milk reveal d2">
      <span className="hx-live mono">
        <i className="live-dot" /> Live on devnet
      </span>
      <span className="hx-q">{m.question}</span>
      <span className="hx-k">Results due in</span>
      <b className="hx-clock num">{until(Math.max(0, m.deadline - now))}</b>
      <span className="hx-track" aria-hidden>
        <i style={{ width: `${done * 100}%` }} />
        <em style={{ left: `${cut * 100}%` }} />
      </span>
      <span className="hx-ticks muted">
        <span>Entry open</span>
        <span style={{ left: `${cut * 100}%` }}>Entry closes</span>
        <span>Deadline</span>
      </span>
      <dl className="hx-rows">
        <div>
          <dt>Locked by the creator</dt>
          <dd className="num">{fmtTest(m.fundedReserve)}</dd>
        </div>
        <div>
          <dt>Paid per set if late</dt>
          <dd className="num seal-text">+{fmtTest(2n * m.benefitPerUnit)}</dd>
        </div>
        <div>
          <dt>Covered sets left</dt>
          <dd className="num">
            {left.toString()} <span className="muted">of {m.maxSets.toString()}</span>
          </dd>
        </div>
      </dl>
      <span className="hx-sides">
        <span className="y hx-one">Buy a set · {fmtTest(m.costPerSet)} TEST</span>
      </span>
      <span className="hx-foot muted">No result when the clock hits zero? Anyone can trigger the payout.</span>
    </Link>
  )
}
