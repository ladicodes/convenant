import { Link } from 'react-router-dom'
import { clock, short } from '../lib/store'
import { PM_AMM_PROGRAM_ID, PROGRAM_ID, explorer } from '../lib/chain'
import { useDevWallet } from '../lib/wallet'
import { fmtTest } from '../lib/wallet'
import { useAmmMarkets, useNow } from './ammHooks'
import { ammPhaseLabel, marketName } from './AmmMarket'

const rank = (m: { phase: string; status: string }) => (m.phase === 'open' ? 0 : m.status === 'open' ? 1 : 2)
const cents = (p: number | null) => (p === null ? '—' : `${Math.round(p * 100)}¢`)

/** Markets section: every pm-AMM market Covenant has created and backs on devnet. */
export default function AmmMarkets() {
  const w = useDevWallet()
  const s = useAmmMarkets(w.tick)
  const now = useNow(s.state === 'ok' ? s.now : undefined)
  return (
    <section className="dv-sec">
      <div className="mk-head">
        <div>
          <h2>pm-AMM markets · live on devnet</h2>
          <span className="muted">
            Traded on the{' '}
            <a href={explorer(PM_AMM_PROGRAM_ID)} target="_blank" rel="noreferrer">
              Predict pm-AMM
            </a>
            , resolved from Pyth by{' '}
            <a href={explorer(PROGRAM_ID)} target="_blank" rel="noreferrer" className="mono">
              Covenant {short(PROGRAM_ID, 4)}
            </a>
            , paid from the reserve if late.
          </span>
        </div>
        <Link to="/creators" className="btn btn-sm">
          New market
        </Link>
      </div>
      {s.state === 'loading' && <p className="muted">Reading devnet…</p>}
      {s.state === 'error' && <p className="late-text">Could not reach devnet: {s.message}</p>}
      {s.state === 'ok' && s.markets.length === 0 && (
        <p className="muted">
          No pm-AMM markets yet. <Link to="/creators">Create the first one</Link>.
        </p>
      )}
      {s.state === 'ok' && s.markets.length > 0 && !s.markets.some((m) => m.phase === 'open') && (
        <p className="dv-empty muted">
          No pm-AMM market is trading right now. <Link to="/creators">Open one</Link>: it takes one wallet approval, and the markets below show
          how earlier ones settled.
        </p>
      )}
      {s.state === 'ok' && s.markets.length > 0 && (
        <div className="dv-grid">
          {/* trading first, then awaiting a result, then finished; newest first within each */}
          {[...s.markets].sort((a, b) => rank(a) - rank(b)).map((m) => {
            const ph = ammPhaseLabel(m, now)
            return (
              <Link key={m.address} to={`/amm/${m.address}`} className="dv-card">
                <span className="dv-top">
                  <span className="mc-asset">{m.asset[0]}</span>
                  <span className="mono muted">{short(m.address, 4)}</span>
                  <span className={`dv-ph ${ph.tone}`}>{ph.text}</span>
                </span>
                <b className="dv-q">{marketName(m.name)}</b>
                <span className="muted dv-when">
                  {m.phase === 'open'
                    ? `Trading closes in ${clock(m.cutoff - now)}`
                    : m.status === 'open' && now < m.deadline
                      ? `Results due in ${clock(m.deadline - now)}`
                      : `Deadline ${new Date(m.deadline * 1000).toUTCString().slice(5, 22)} UTC`}
                </span>
                <dl className="dv-nums">
                  <div>
                    <dt>Yes · No</dt>
                    <dd className="num">
                      {cents(m.yesPrice)} · {cents(m.yesPrice === null ? null : 1 - m.yesPrice)}
                    </dd>
                  </div>
                  <div>
                    <dt>Reserve</dt>
                    <dd className="num">{fmtTest(m.fundedReserve)}</dd>
                  </div>
                  <div>
                    <dt>If late, per token</dt>
                    <dd className="num seal-text">+{fmtTest(m.benefitPerToken)}</dd>
                  </div>
                </dl>
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}
