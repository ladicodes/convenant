import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { clock } from '../lib/store'
import { fmtTest } from '../lib/wallet'
import { useChainMarkets } from './hooks'
import { useAmmMarkets } from './ammHooks'
import { marketName } from './AmmMarket'
import { useNow } from '../components/ui'

/** Countdown; past a day it reads 6d 03:04 so the figure stays short. */
const until = (s: number) =>
  s >= 86400 ? `${Math.floor(s / 86400)}d ${clock(s % 86400).slice(0, 5)}` : clock(s)

const cents = (p: number | null) => (p === null ? '—' : `${Math.round(p * 100)}¢`)

/** Landing hero card for the next open market on devnet, read from the program: a pm-AMM market
 *  if one is trading, else a complete-set market. Shows `fallback` (the simulated card) while
 *  loading or when nothing is open. */
export default function LivePromise({ fallback }: { fallback: ReactNode }) {
  const s = useChainMarkets()
  const a = useAmmMarkets()
  const tick = useNow()
  const amm = a.state === 'ok' ? a.markets.filter((m) => m.phase === 'open').sort((x, y) => x.deadline - y.deadline)[0] : undefined
  if (a.state === 'ok' && amm) {
    const now = Math.max(a.now, tick)
    const entry = Math.max(600, amm.deadline - amm.cutoff)
    const start = amm.cutoff - entry
    const span = amm.deadline - start
    const done = Math.min(1, Math.max(0, (now - start) / span))
    const cut = (amm.cutoff - start) / span
    return (
      <Link to={`/amm/${amm.address}`} className="hx-card milk reveal d2">
        <span className="hx-live mono">
          <i className="live-dot" /> Live on the Predict pm-AMM · devnet
        </span>
        <span className="hx-q">{marketName(amm.name)}</span>
        <span className="hx-k">Results due in</span>
        <b className="hx-clock num">{until(Math.max(0, amm.deadline - now))}</b>
        <span className="hx-track" aria-hidden>
          <i style={{ width: `${done * 100}%` }} />
          <em style={{ left: `${cut * 100}%` }} />
        </span>
        <span className="hx-ticks muted">
          <span>Trading</span>
          <span style={{ left: `${cut * 100}%` }}>Trading closes</span>
          <span>Deadline</span>
        </span>
        <dl className="hx-rows">
          <div>
            <dt>Locked by the creator</dt>
            <dd className="num">{fmtTest(amm.fundedReserve)}</dd>
          </div>
          <div>
            <dt>Paid per covered token if late</dt>
            <dd className="num seal-text">+{fmtTest(amm.benefitPerToken)}</dd>
          </div>
          <div>
            <dt>Tokens that can still be covered</dt>
            <dd className="num">
              {fmtTest(amm.maxCovered - amm.coveredTotal)} <span className="muted">of {fmtTest(amm.maxCovered)}</span>
            </dd>
          </div>
        </dl>
        <span className="hx-sides">
          <span className="y">Yes {cents(amm.yesPrice)}</span>
          <span className="n">No {cents(amm.yesPrice === null ? null : 1 - amm.yesPrice)}</span>
        </span>
        <span className="hx-foot muted">Prices from the pm-AMM curve. No result when the clock hits zero? Anyone can trigger the payout.</span>
      </Link>
    )
  }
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
        <span className="y hx-one">Buy a set · {fmtTest(m.costPerSet)} cUSD</span>
      </span>
      <span className="hx-foot muted">No result when the clock hits zero? Anyone can trigger the payout.</span>
    </Link>
  )
}
