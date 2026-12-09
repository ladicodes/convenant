import { Link } from 'react-router-dom'
import { clock } from '../lib/store'
import { PROGRAM_ID, explorer } from '../lib/chain'
import { short } from '../lib/store'
import { fmtTest } from '../lib/wallet'
import { useChainMarkets } from './hooks'
import { phaseLabel } from './phase'

/** Markets section: every real market the devnet program holds. */
export default function DevnetMarkets() {
  const s = useChainMarkets()
  return (
    <section className="dv-sec">
      <div className="mk-head">
        <div>
          <h2>Complete-set markets · devnet</h2>
          <span className="muted">
            Real accounts from program{' '}
            <a href={explorer(PROGRAM_ID)} target="_blank" rel="noreferrer" className="mono">
              {short(PROGRAM_ID, 4)}
            </a>
            . The original model: buy 1 YES + 1 NO as a set, covered if late.
          </span>
        </div>
      </div>
      {s.state === 'loading' && <p className="muted">Reading devnet…</p>}
      {s.state === 'error' && <p className="late-text">Could not reach devnet: {s.message}</p>}
      {s.state === 'ok' && (
        <div className="dv-grid">
          {s.markets.map((m) => {
            const ph = phaseLabel(m)
            const until = m.phase === 'OPEN' ? m.cutoff : m.deadline
            return (
              <Link key={m.address} to={`/devnet/${m.address}`} className="dv-card">
                <span className="dv-top">
                  <span className="mc-asset">{m.asset[0]}</span>
                  <span className="mono muted">{short(m.address, 4)}</span>
                  <span className={`dv-ph ${ph.tone}`}>{ph.text}</span>
                </span>
                <b className="dv-q">{m.question}</b>
                <span className="muted dv-when">
                  {m.phase === 'OPEN'
                    ? `Entry closes in ${clock(until - s.now)}`
                    : m.phase === 'LOCKED'
                      ? `Results due in ${clock(m.deadline - s.now)}`
                      : `Deadline ${new Date(m.deadline * 1000).toUTCString().slice(5, 22)} UTC`}
                </span>
                <dl className="dv-nums">
                  <div>
                    <dt>Sets</dt>
                    <dd className="num">
                      {m.issuedSets.toString()}/{m.maxSets.toString()}
                    </dd>
                  </div>
                  <div>
                    <dt>Reserve</dt>
                    <dd className="num">{fmtTest(m.fundedReserve)}</dd>
                  </div>
                  <div>
                    <dt>If late, per set</dt>
                    <dd className="num seal-text">+{fmtTest(2n * m.benefitPerUnit)}</dd>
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
