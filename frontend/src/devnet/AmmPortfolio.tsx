import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ammBenefit, loadAmmPositions, type AmmMarket } from '../lib/amm-core'
import { fmtTest, useDevWallet } from '../lib/wallet'
import { clock } from '../lib/store'
import { useAmmMarkets } from './ammHooks'
import { ammPhaseLabel, marketName } from './AmmMarket'

type Pos = Awaited<ReturnType<typeof loadAmmPositions>>[number]
type Row = { m: AmmMarket; p: Pos; tokens: bigint }

/** The connected wallet's covered pm-AMM positions joined with their markets. */
function useRows() {
  const w = useDevWallet()
  const s = useAmmMarkets(w.tick)
  const [pos, setPos] = useState<Pos[] | null>(null)
  useEffect(() => {
    if (!w.address) return setPos(null)
    let alive = true
    loadAmmPositions(w.address)
      .then((r) => alive && setPos(r))
      .catch(() => alive && setPos([]))
    return () => {
      alive = false
    }
  }, [w.address, w.tick])
  if (s.state !== 'ok' || pos === null) return null
  const by = new Map(s.markets.map((m) => [m.cover, m]))
  const rows = pos.flatMap((p): Row[] => {
    const m = by.get(p.cover)
    return m ? [{ m, p, tokens: p.yes + p.no }] : []
  })
  return { rows, now: s.now }
}

const isLive = (m: AmmMarket) => m.status === 'open'

/**
 * The portfolio's summary cards for a connected wallet, from its pm-AMM positions on devnet.
 * `part` picks the column: history on the left, live positions, record and cover on the right.
 */
export default function AmmPortfolio({ part }: { part: 'history' | 'summary' }) {
  const d = useRows()
  if (!d) return <section className="pf-card"><span className="sk" style={{ height: 72, display: 'block' }} /></section>
  const { rows, now } = d
  const live = rows.filter((r) => isLive(r.m))
  const done = rows.filter((r) => !isLive(r.m))
  const coverIfLate = live.reduce((t, r) => (r.p.tokensWithdrawn ? t : t + ammBenefit(r.tokens, r.m.benefitPerToken, 6)), 0n)
  const owed = done.reduce((t, r) => (r.m.status === 'expired' && !r.p.benefitClaimed ? t + ammBenefit(r.tokens, r.m.benefitPerToken, 6) : t), 0n)
  const claimed = rows.reduce((t, r) => (r.p.benefitClaimed ? t + r.p.benefitAmount : t), 0n)

  if (part === 'history')
    return (
      <section className="pf-card">
        <div className="lb-fh">
          <b>History</b>
          <span className="muted">{done.length} settled</span>
        </div>
        {done.length === 0 ? (
          <p className="muted pf-empty">Your settled pm-AMM positions show up here.</p>
        ) : (
          done.map(({ m, p, tokens }) => (
            <Link key={m.cover} to={`/amm/${m.address}`} className="pf-row">
              <span className={`side ${m.outcome === 'no' ? 'no' : 'yes'}`}>{m.outcome === 'undecided' ? '—' : m.outcome.toUpperCase()}</span>
              <span className="pf-q">{marketName(m.name)}</span>
              <span className="mono muted">{fmtTest(tokens)} covered</span>
              <span className={`tag ${m.status === 'expired' ? 'late' : 'ok'}`}>
                {m.status === 'expired' ? (p.benefitClaimed ? `late · +${fmtTest(p.benefitAmount)}` : 'late · owed') : 'on time'}
              </span>
            </Link>
          ))
        )}
      </section>
    )

  return (
    <>
      <section className="pf-card">
        <div className="lb-fh">
          <b>Live positions</b>
          <Link to="/markets" className="muted pf-link">
            Take a side
          </Link>
        </div>
        {live.length === 0 ? (
          <p className="muted pf-empty">No covered position on a live market. Cover tokens on a pm-AMM market to start your record.</p>
        ) : (
          live.map(({ m, tokens }) => (
            <Link key={m.cover} to={`/amm/${m.address}`} className="pf-row">
              <span className="side yes">{fmtTest(tokens)}</span>
              <span className="pf-q">{marketName(m.name)}</span>
              <span className="mono muted">{now < m.deadline ? `due in ${clock(m.deadline - now)}` : ammPhaseLabel(m, now).text}</span>
            </Link>
          ))
        )}
      </section>

      <section className="pf-card">
        <div className="lb-fh">
          <b>Your record</b>
          <span className="muted">pm-AMM · devnet</span>
        </div>
        <dl className="pf-rec tiles">
          <div>
            <dt>Positions</dt>
            <dd className="num">{rows.length}</dd>
          </div>
          <div>
            <dt>Owed to you</dt>
            <dd className="num seal-text">{fmtTest(owed)}</dd>
          </div>
          <div>
            <dt>Late payouts claimed</dt>
            <dd className="num ok-text">{fmtTest(claimed)}</dd>
          </div>
        </dl>
      </section>

      <section className="pf-card pf-cover">
        <div className="pf-cover-art">
          <span className="label">Covered if late</span>
          <span className="num seal-text">{fmtTest(coverIfLate)}</span>
          <div className="pf-cells" aria-hidden>
            {Array.from({ length: 40 }, (_, i) => (
              <i key={i} className={i < Math.min(40, Number(coverIfLate / 100_000n)) ? 'on' : ''} />
            ))}
          </div>
        </div>
        <Link to="/how" className="ft-sc-btn">
          How cover works
        </Link>
      </section>
    </>
  )
}
