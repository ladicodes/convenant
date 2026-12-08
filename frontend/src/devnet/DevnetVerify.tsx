import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { short } from '../lib/store'
import { explorer } from '../lib/chain'
import { fmtTest } from '../lib/wallet'
import { tokenBalance } from '../lib/devnet-core'
import { Icon } from '../components/Icon'
import { useChainMarkets } from './hooks'
import { phaseLabel } from './phase'

const t = (s: number) =>
  new Date(s * 1000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  })

/** Verify, against real accounts: the same checks, computed from what devnet returns right now. */
export default function DevnetVerify() {
  const s = useChainMarkets()
  const [sel, setSel] = useState<string | null>(null)
  const [vault, setVault] = useState<bigint | null>(null)
  const markets = s.state === 'ok' ? s.markets : []
  const m = markets.find((x) => x.address === sel) ?? markets[0]

  useEffect(() => {
    if (!m) return
    let alive = true
    setVault(null)
    tokenBalance(m.guaranteeVault).then((v) => alive && setVault(v))
    return () => {
      alive = false
    }
  }, [m?.guaranteeVault]) // eslint-disable-line react-hooks/exhaustive-deps

  if (s.state === 'loading') return <p className="muted">Reading devnet guarantees…</p>
  if (s.state === 'error') return <p className="late-text">Could not reach devnet: {s.message}</p>
  if (!m) return <p className="muted">No markets on devnet yet.</p>

  const owed = m.fundedReserve - m.totalClaimed - m.releasedAmount
  const checks: [string, string, string, boolean | null][] = [
    [
      'Fully funded',
      'Reserve covers every unit that can be sold',
      `${fmtTest(m.fundedReserve)} = 2 × ${m.maxSets} × ${fmtTest(m.benefitPerUnit)}`,
      m.fundedReserve === 2n * m.maxSets * m.benefitPerUnit,
    ],
    ['Within cap', 'No more sets sold than covered', `${m.issuedSets} ≤ ${m.maxSets}`, m.issuedSets <= m.maxSets],
    [
      'No overpayment',
      'Payouts never exceed the reserve',
      `${fmtTest(m.totalClaimed)} ≤ ${fmtTest(m.fundedReserve)}`,
      m.totalClaimed <= m.fundedReserve,
    ],
    [
      'Money is in the vault',
      'Reserve vault holds what is still owed',
      vault === null ? 'reading…' : `${fmtTest(vault)} ≥ ${fmtTest(owed)}`,
      vault === null ? null : vault >= owed,
    ],
    [
      'Timeline in order',
      'Entry closes, then price read, then deadline',
      `${t(m.cutoff)} ≤ ${t(m.observationStart)} < ${t(m.deadline)}`,
      m.cutoff <= m.observationStart && m.observationStart < m.observationEnd && m.observationEnd <= m.deadline,
    ],
  ]
  const done = checks.filter((c) => c[3] !== null)
  const pass = done.filter((c) => c[3]).length

  return (
    <div className="vf-grid">
      <section className="pf-card vf-accts">
        <div className="lb-fh">
          <b>Guarantees on devnet</b>
          <span className="muted">{markets.length}</span>
        </div>
        {markets.map((x) => (
          <button
            key={x.address}
            className={`vf-acct ${x.address === m.address ? 'on' : ''}`}
            onClick={() => setSel(x.address)}
            aria-pressed={x.address === m.address}
          >
            <span className="vf-acct-q">{x.question}</span>
            <span className="vf2-sub muted">
              <span className="mono">{short(x.guarantee, 5)}</span> · {phaseLabel(x).text}
            </span>
          </button>
        ))}
      </section>

      <section className="pf-card vf-verdict">
        <div className="vf2-top">
          <div>
            <h2>{m.question}</h2>
            <span className={pass === done.length ? 'ok-text' : 'late-text'}>
              {pass === done.length
                ? `All ${done.length} checks pass`
                : `${done.length - pass} of ${done.length} checks fail`}{' '}
              · read live from devnet
            </span>
          </div>
          <span className="dv-links">
            <a className="lb-mini" href={explorer(m.guarantee)} target="_blank" rel="noreferrer">
              Guarantee <Icon name="arrowUpRight" size={12} />
            </a>
            <Link to={`/devnet/${m.address}`} className="lb-mini">
              Open market <Icon name="arrowRight" size={12} />
            </Link>
          </span>
        </div>
        <table className="vf2-table">
          <thead>
            <tr>
              <th>Check</th>
              <th>With this account’s numbers</th>
              <th aria-label="Result" />
            </tr>
          </thead>
          <tbody>
            {checks.map(([k, means, sum, ok]) => (
              <tr key={k}>
                <td>
                  <b>{k}</b>
                  <span className="muted">{means}</span>
                </td>
                <td className="mono">{sum}</td>
                <td className={ok === null ? 'muted' : ok ? 'ok-text' : 'late-text'}>
                  {ok === null ? '…' : ok ? 'Pass' : 'Fail'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
