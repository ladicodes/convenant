import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { clock } from '../lib/store'
import { fmtTest, useDevWallet } from '../lib/wallet'
import { useChainMarkets } from './hooks'
import { phaseLabel } from './phase'

/** The connected wallet's own markets on devnet: reserves it locked, and its on-time record. */
export default function DevnetReserves() {
  const w = useDevWallet()
  const s = useChainMarkets(w.tick)
  const mine = s.state === 'ok' ? s.markets.filter((m) => m.creator === w.address) : []
  const now = s.state === 'ok' ? s.now : Math.floor(Date.now() / 1000)
  const locked = mine.reduce((t, m) => (m.guaranteeStatus === 'active' ? t + m.fundedReserve - m.totalClaimed : t), 0n)
  const onTime = mine.filter((m) => m.phase === 'FINALIZED').length
  const missed = mine.filter((m) => m.phase === 'EXPIRED' || m.phase === 'EXPIRABLE').length
  const paid = mine.reduce((t, m) => t + m.totalClaimed, 0n)
  const rel = (t: number) => (t > now ? `in ${clock(t - now)}` : `${clock(now - t)} ago`)

  return (
    <>
      <section className="pf-card">
        <div className="lb-fh">
          <b>Your reserves · devnet</b>
          <span className="muted">
            <b className="seal-text num">{fmtTest(locked)}</b> locked
          </span>
        </div>
        {s.state === 'loading' && <span className="sk" style={{ height: 56, display: 'block' }} />}
        {s.state === 'ok' && mine.length === 0 && (
          <p className="muted cr-empty">This wallet hasn’t backed a market yet. Fund one with the builder above.</p>
        )}
        {mine.map((m) => {
          const pct = m.maxSets ? Number((m.issuedSets * 100n) / m.maxSets) : 0
          const ph = phaseLabel(m)
          return (
            <Link key={m.address} to={`/devnet/${m.address}`} className="cr-row">
              <span className="cr-row-main">
                <b>{m.question}</b>
                <span className="cr-row-meta">
                  <span className={`tag ${ph.tone}`}>
                    <span className="dot" />
                    {ph.text}
                  </span>
                  <span className="mono muted">deadline {rel(m.deadline)}</span>
                </span>
              </span>
              <span className="cr-row-cap">
                <span className="lb-bar">
                  <i style={{ width: `${pct}%` }} />
                </span>
                <span className="mono muted">
                  {m.issuedSets.toString()}/{m.maxSets.toString()}
                </span>
              </span>
              <span className="num seal-text cr-row-res">{fmtTest(m.fundedReserve)}</span>
              <Icon name="chevronRight" className="cr-row-go" />
            </Link>
          )
        })}
      </section>

      <section className="pf-card">
        <div className="lb-fh">
          <b>Your record · devnet</b>
          <Link to="/leaderboard" className="muted pf-link">
            Leaderboard
          </Link>
        </div>
        <dl className="pf-rec tiles">
          <div>
            <dt>Reserves posted</dt>
            <dd className="num">{mine.length}</dd>
          </div>
          <div>
            <dt>Settled on time</dt>
            <dd className="num ok-text">{onTime}</dd>
          </div>
          <div>
            <dt>Missed deadlines</dt>
            <dd className="num late-text">{missed}</dd>
          </div>
          <div>
            <dt>Paid to holders</dt>
            <dd className="num">{fmtTest(paid)}</dd>
          </div>
        </dl>
      </section>
    </>
  )
}
