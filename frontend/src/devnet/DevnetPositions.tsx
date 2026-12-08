import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadPositions, type ChainPosition } from '../lib/devnet-core'
import { fmtTest, useDevWallet } from '../lib/wallet'
import { useChainMarkets } from './hooks'
import { phaseLabel } from './phase'
import { Icon } from '../components/Icon'

/** The connected wallet's real positions on devnet, with what each one can do next. */
export default function DevnetPositions() {
  const w = useDevWallet()
  const s = useChainMarkets(w.tick)
  const [pos, setPos] = useState<Map<string, ChainPosition> | null>(null)
  const addrs = s.state === 'ok' ? s.markets.map((m) => m.address).join(',') : ''

  useEffect(() => {
    if (!w.address || !addrs) return setPos(null)
    let alive = true
    loadPositions(addrs.split(','), w.address)
      .then((p) => alive && setPos(p))
      .catch(() => alive && setPos(new Map()))
    return () => {
      alive = false
    }
  }, [addrs, w.address, w.tick])

  const rows = s.state === 'ok' && pos ? s.markets.filter((m) => pos.has(m.address)) : []

  return (
    <section className="pf-card dvp" id="devnet-positions">
      <div className="lb-fh">
        <b>On devnet</b>
        <span className="muted">{w.address ? 'real program accounts' : 'browser wallet only'}</span>
      </div>
      {!w.address ? (
        <p className="muted dv-note">Sign in with a Solana wallet set to devnet to see your real positions here.</p>
      ) : s.state === 'error' ? (
        <p className="late-text dv-note">Could not reach devnet: {s.message}</p>
      ) : !pos ? (
        <div className="dvp-list">
          {[0, 1].map((i) => (
            <span key={i} className="sk" style={{ height: 52, borderRadius: 12 }} />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="muted dv-note">
          No positions yet.{' '}
          <Link to="/markets" className="link">
            Browse devnet markets
          </Link>
        </p>
      ) : (
        <ul className="dvp-list">
          {rows.map((m) => {
            const p = pos.get(m.address)!
            const units = p.yes + p.no
            const ph = phaseLabel(m)
            const next =
              m.phase === 'EXPIRED' && !p.claimed
                ? `Claim ${fmtTest(units * m.benefitPerUnit)}`
                : (m.phase === 'EXPIRED' || m.phase === 'FINALIZED') && !p.redeemed
                  ? 'Redeem'
                  : m.phase === 'EXPIRABLE'
                    ? 'Expire it'
                    : null
            return (
              <li key={m.address}>
                <Link to={`/devnet/${m.address}`}>
                  <span className="dvp-q">{m.question}</span>
                  <span className="dvp-m">
                    <span className="num">
                      {p.yes.toString()} Yes · {p.no.toString()} No
                    </span>
                    <span className={`dv-ph ${ph.tone}`}>{ph.text}</span>
                  </span>
                  {next ? <b className="dvp-go">{next}</b> : <Icon name="chevronRight" size={14} className="dvp-arr" />}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
