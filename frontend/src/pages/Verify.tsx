import { lazy, Suspense, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { short, useClient, utc } from '../lib/store'
import { fmt } from '../lib/units'
import { Icon } from '../components/Icon'
import { PROGRAM_ID, TEST_MINT, explorer, useDevnet } from '../lib/chain'

const DevnetVerify = lazy(() => import('../devnet/DevnetVerify'))

export function Verify() {
  const c = useClient()
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState<'fields' | 'json'>('fields')
  const [copied, setCopied] = useState(false)
  const dev = useDevnet()
  const covered = c.markets().filter((m) => m.guarantee)
  const id = params.get('m') ?? covered[0]?.id
  const m = c.market(id ?? '')
  const raw = id ? c.rawGuarantee(id) : null
  const g = m?.guarantee

  const vault = g ? c.balance(g.vault) : 0n
  const t = (ts: number) => utc(ts).slice(5, 16)
  // name, what it means, the sum with this account's own numbers, pass
  const checks: [string, string, string, boolean][] = g
    ? [
        ['Fully funded', 'Reserve covers every spot', `${fmt(g.reserve)} = ${g.cap} × ${fmt(g.ratePerUnit)}`, g.reserve === g.cap * g.ratePerUnit],
        ['Within cap', 'No more spots sold than covered', `${g.issued} ≤ ${g.cap}`, g.issued <= g.cap],
        ['No overpayment', 'Payouts never exceed the reserve', `${fmt(g.claimed)} ≤ ${fmt(g.reserve)}`, g.claimed <= g.reserve],
        [
          'Money is in the vault',
          'The tokens actually sit in the vault',
          g.status === 'RELEASED' ? 'released to creator' : `${fmt(vault)} ≥ ${fmt(g.reserve - g.claimed)}`,
          g.status === 'RELEASED' || vault >= g.reserve - g.claimed,
        ],
        ['Cutoff before deadline', 'Entry closes before results are due', `${t(m!.cutoff)} < ${t(m!.deadline)}`, m!.cutoff < m!.deadline],
      ]
    : []
  const passed = checks.filter((x) => x[2]).length
  const allOk = passed === checks.length

  const json = raw ? JSON.stringify(raw, null, 2) : ''
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <main className="page vf">
      <div className="mk-wrap">
        <header className="vf2-head">
          <h1>Verify a reserve</h1>
          <p className="muted">
            Read the guarantee account itself, not this site’s cards. Each check below uses the account’s own numbers, and
            anyone can repeat it over devnet RPC.
          </p>
          <div className="vf2-net">
            <span className={`vf-live-dot ${dev.state}`} />
            <span>
              {dev.state === 'loading'
                ? 'Reading devnet…'
                : dev.state === 'error'
                  ? 'Could not reach devnet'
                  : dev.executable
                    ? 'Program live on devnet'
                    : 'Program account not executable'}
              {dev.state === 'ok' && (
                <span className="muted">
                  {' '}
                  · {dev.accounts} accounts · slot {dev.slot.toLocaleString('en-US')}
                </span>
              )}
            </span>
            <a href={explorer(PROGRAM_ID)} target="_blank" rel="noreferrer">
              Program <span className="mono">{short(PROGRAM_ID, 4)}</span> <Icon name="arrowUpRight" size={12} />
            </a>
            <a href={explorer(TEST_MINT)} target="_blank" rel="noreferrer">
              Test mint <span className="mono">{short(TEST_MINT, 4)}</span> <Icon name="arrowUpRight" size={12} />
            </a>
          </div>
        </header>

        <Suspense fallback={<p className="muted">Reading devnet guarantees…</p>}>
          <DevnetVerify />
        </Suspense>

        <div className="mk-head vf2-demo-h">
          <div>
            <h2>Demo guarantees</h2>
            <span className="muted">The simulated markets used by the rest of the site, checked the same way.</span>
          </div>
        </div>
        <div className="vf-grid">
          <section className="pf-card vf-accts">
            <div className="lb-fh">
              <b>Demo guarantees</b>
              <span className="muted">{covered.length}</span>
            </div>
            {covered.map((x) => (
              <button
                key={x.id}
                className={`vf-acct ${x.id === id ? 'on' : ''}`}
                onClick={() => setParams({ m: x.id })}
                aria-pressed={x.id === id}
              >
                <span className="vf-acct-q">{x.question}</span>
                <span className="vf2-sub muted">
                  <span className="mono">{short(x.guarantee!.address, 5)}</span> ·{' '}
                  {{ ACTIVE: 'Active', TRIGGERED: 'Paying out', RELEASED: 'Released', }[x.guarantee!.status as string] ??
                    x.guarantee!.status.toLowerCase()}
                </span>
              </button>
            ))}
          </section>

          {g && m && (
            <section className="pf-card vf-verdict">
              <div className="vf2-top">
                <div>
                  <h2>{m.question}</h2>
                  <span className={allOk ? 'ok-text' : 'late-text'}>
                    {allOk ? `All ${checks.length} checks pass` : `${checks.length - passed} of ${checks.length} checks fail`}
                  </span>
                </div>
                <Link to={`/markets/${m.id}`} className="lb-mini vf-open">
                  Open market <Icon name="arrowRight" size={12} />
                </Link>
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
                      <td className={ok ? 'ok-text' : 'late-text'}>{ok ? 'Pass' : 'Fail'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted vf-foot">
                The program’s upgrade authority is published with the deployment. We don’t call it immutable while an
                authority exists.
              </p>
            </section>
          )}
        </div>

        {raw && (
          <section className="pf-card vf-raw">
            <div className="lb-fh">
              <b>Account data</b>
              <div className="vf-tools">
                <div className="ft-chips" role="tablist" aria-label="View">
                  <button role="tab" aria-selected={view === 'fields'} onClick={() => setView('fields')}>
                    Fields
                  </button>
                  <button role="tab" aria-selected={view === 'json'} onClick={() => setView('json')}>
                    Raw JSON
                  </button>
                </div>
                <button className="lb-mini vf-copy" onClick={copy}>
                  <Icon name={copied ? 'check' : 'copy'} size={13} /> {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            {view === 'json' ? (
              <pre className="vf-json">
                <code>{json}</code>
              </pre>
            ) : (
              <dl className="vf-fields tiles">
                {Object.entries(raw as Record<string, unknown>).map(([k, v]) => (
                  <div key={k}>
                    <dt className="mono">{k}</dt>
                    <dd className="mono">{String(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        )}
      </div>
    </main>
  )
}
