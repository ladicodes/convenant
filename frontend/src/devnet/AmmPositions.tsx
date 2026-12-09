import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ammBenefit, loadAmmPositions } from '../lib/amm-core'
import { fmtTest, useDevWallet } from '../lib/wallet'
import { useAmmMarkets } from './ammHooks'
import { marketName } from './AmmMarket'

type Row = Awaited<ReturnType<typeof loadAmmPositions>>[number]

/** Portfolio section: the connected wallet's covered pm-AMM positions, straight from devnet. */
export default function AmmPositions() {
  const w = useDevWallet()
  const s = useAmmMarkets(w.tick)
  const [rows, setRows] = useState<Row[] | null>(null)
  useEffect(() => {
    if (!w.address) return setRows(null)
    let alive = true
    loadAmmPositions(w.address)
      .then((r) => alive && setRows(r))
      .catch(() => alive && setRows([]))
    return () => {
      alive = false
    }
  }, [w.address, w.tick])

  if (!w.address) return <p className="muted">Sign in with a Solana wallet set to devnet to see your pm-AMM positions.</p>
  const byCover = new Map(s.state === 'ok' ? s.markets.map((m) => [m.cover, m]) : [])
  return (
    <section className="pf-card">
      <div className="lb-fh">
        <b>pm-AMM positions · devnet</b>
        <span className="muted">covered tokens</span>
      </div>
      {rows === null && <p className="muted">Reading devnet…</p>}
      {rows?.length === 0 && (
        <p className="muted">
          No covered positions yet. <Link to="/markets">Trade a pm-AMM market</Link> and cover your tokens.
        </p>
      )}
      {rows && rows.length > 0 && (
        <ul className="dv-log">
          {rows.map((r) => {
            const m = byCover.get(r.cover)
            const owed = m && m.status === 'expired' && !r.benefitClaimed ? ammBenefit(r.yes + r.no, m.benefitPerToken, 6) : 0n
            return (
              <li key={r.cover} className={owed > 0n ? 'late' : 'ok'}>
                {m ? <Link to={`/amm/${m.address}`}>{marketName(m.name)}</Link> : <span className="mono">{r.cover.slice(0, 8)}…</span>}
                <span className="num">
                  {fmtTest(r.yes)} Yes · {fmtTest(r.no)} No covered
                </span>
                <span className={owed > 0n ? 'seal-text num' : 'muted num'}>
                  {r.benefitClaimed ? `Paid ${fmtTest(r.benefitAmount)}` : owed > 0n ? `Owed ${fmtTest(owed)}` : m?.status === 'finalized' ? 'Settled on time' : 'Covered if late'}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
