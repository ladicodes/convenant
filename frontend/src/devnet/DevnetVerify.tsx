import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { short } from '../lib/store'
import { explorer } from '../lib/chain'
import { fmtTest } from '../lib/wallet'
import { tokenBalance } from '../lib/devnet-core'
import { Icon } from '../components/Icon'
import { useChainMarkets } from './hooks'
import { phaseLabel } from './phase'
import { useAmmMarkets } from './ammHooks'
import { ammPhaseLabel, marketName } from './AmmMarket'

const t = (s: number) =>
  new Date(s * 1000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  })

type Check = [string, string, string, boolean | null]
type Item = {
  key: string
  title: string
  sub: string
  account: string
  accountLabel: string
  open: string
  vault: string
  checks: (vault: bigint | null) => Check[]
}

/** Verify, against real accounts: the same checks, computed from what devnet returns right now. */
export default function DevnetVerify() {
  const s = useChainMarkets()
  const a = useAmmMarkets()
  const [sel, setSel] = useState<string | null>(null)
  const [vault, setVault] = useState<bigint | null>(null)
  const now = a.state === 'ok' ? a.now : Math.floor(Date.now() / 1000)

  const items: Item[] = [
    ...(a.state === 'ok' ? a.markets : []).map((m): Item => {
      const owed = m.fundedReserve - m.totalClaimed - m.releasedAmount
      return {
        key: m.cover,
        title: marketName(m.name),
        sub: `pm-AMM · ${ammPhaseLabel(m, now).text}`,
        account: m.cover,
        accountLabel: 'Cover',
        open: `/amm/${m.address}`,
        vault: m.reserveVault,
        checks: (v) => [
          [
            'Covenant holds the result',
            'The pm-AMM market can only be resolved by Covenant’s PDA',
            `${short(m.pmAuthority ?? '—', 4)} = ${short(m.expectedAuthority, 4)}`,
            m.pmAuthority === null ? null : m.pmAuthority === m.expectedAuthority,
          ],
          [
            'Fully funded',
            'Reserve covers every token that can be covered',
            `${fmtTest(m.fundedReserve)} = ${fmtTest(m.maxCovered)} × ${fmtTest(m.benefitPerToken)}`,
            m.fundedReserve >= m.requiredReserve,
          ],
          ['Within cap', 'No more tokens covered than the cap', `${fmtTest(m.coveredTotal)} ≤ ${fmtTest(m.maxCovered)}`, m.coveredTotal <= m.maxCovered],
          ['No overpayment', 'Payouts never exceed the reserve', `${fmtTest(m.totalClaimed)} ≤ ${fmtTest(m.fundedReserve)}`, m.totalClaimed <= m.fundedReserve],
          [
            'Money is in the vault',
            'Reserve vault holds what is still owed',
            v === null ? 'reading…' : `${fmtTest(v)} ≥ ${fmtTest(owed)}`,
            v === null ? null : v >= owed,
          ],
          [
            'Timeline in order',
            'Trading closes, then price read, then deadline',
            `${t(m.cutoff)} ≤ ${t(m.observationStart)} < ${t(m.deadline)}`,
            m.cutoff <= m.observationStart && m.observationStart < m.observationEnd && m.observationEnd <= m.deadline,
          ],
        ],
      }
    }),
    ...(s.state === 'ok' ? s.markets : []).map((m): Item => {
      const owed = m.fundedReserve - m.totalClaimed - m.releasedAmount
      return {
        key: m.address,
        title: m.question,
        sub: `Complete sets · ${short(m.guarantee, 5)} · ${phaseLabel(m).text}`,
        account: m.guarantee,
        accountLabel: 'Guarantee',
        open: `/devnet/${m.address}`,
        vault: m.guaranteeVault,
        checks: (v) => [
          [
            'Fully funded',
            'Reserve covers every unit that can be sold',
            `${fmtTest(m.fundedReserve)} = 2 × ${m.maxSets} × ${fmtTest(m.benefitPerUnit)}`,
            m.fundedReserve === 2n * m.maxSets * m.benefitPerUnit,
          ],
          ['Within cap', 'No more sets sold than covered', `${m.issuedSets} ≤ ${m.maxSets}`, m.issuedSets <= m.maxSets],
          ['No overpayment', 'Payouts never exceed the reserve', `${fmtTest(m.totalClaimed)} ≤ ${fmtTest(m.fundedReserve)}`, m.totalClaimed <= m.fundedReserve],
          [
            'Money is in the vault',
            'Reserve vault holds what is still owed',
            v === null ? 'reading…' : `${fmtTest(v)} ≥ ${fmtTest(owed)}`,
            v === null ? null : v >= owed,
          ],
          [
            'Timeline in order',
            'Entry closes, then price read, then deadline',
            `${t(m.cutoff)} ≤ ${t(m.observationStart)} < ${t(m.deadline)}`,
            m.cutoff <= m.observationStart && m.observationStart < m.observationEnd && m.observationEnd <= m.deadline,
          ],
        ],
      }
    }),
  ]
  const m = items.find((x) => x.key === sel) ?? items[0]

  useEffect(() => {
    if (!m) return
    let alive = true
    setVault(null)
    tokenBalance(m.vault).then((v) => alive && setVault(v))
    return () => {
      alive = false
    }
  }, [m?.vault]) // eslint-disable-line react-hooks/exhaustive-deps

  if (s.state === 'loading' && a.state === 'loading') return <p className="muted">Reading devnet guarantees…</p>
  if (s.state === 'error' && a.state === 'error') return <p className="late-text">Could not reach devnet: {s.message}</p>
  if (!m) return <p className="muted">No markets on devnet yet.</p>

  const checks = m.checks(vault)
  const done = checks.filter((c) => c[3] !== null)
  const pass = done.filter((c) => c[3]).length

  return (
    <div className="vf-grid">
      <section className="pf-card vf-accts">
        <div className="lb-fh">
          <b>Guarantees on devnet</b>
          <span className="muted">{items.length}</span>
        </div>
        {items.map((x) => (
          <button
            key={x.key}
            className={`vf-acct ${x.key === m.key ? 'on' : ''}`}
            onClick={() => setSel(x.key)}
            aria-pressed={x.key === m.key}
          >
            <span className="vf-acct-q">{x.title}</span>
            <span className="vf2-sub muted">{x.sub}</span>
          </button>
        ))}
      </section>

      <section className="pf-card vf-verdict">
        <div className="vf2-top">
          <div>
            <h2>{m.title}</h2>
            <span className={pass === done.length ? 'ok-text' : 'late-text'}>
              {pass === done.length
                ? `All ${done.length} checks pass`
                : `${done.length - pass} of ${done.length} checks fail`}{' '}
              · read live from devnet
            </span>
          </div>
          <span className="dv-links">
            <a className="lb-mini" href={explorer(m.account)} target="_blank" rel="noreferrer">
              {m.accountLabel} <Icon name="arrowUpRight" size={12} />
            </a>
            <Link to={m.open} className="lb-mini">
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
