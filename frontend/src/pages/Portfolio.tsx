import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { short, useClient, useWallet, relTime } from '../lib/store'
import { fmt, UNIT } from '../lib/units'
import { useNow } from '../components/ui'
import { Mark } from '../components/CreatorRow'
import { Icon } from '../components/Icon'
import { useCellsIn } from '../lib/motion'
import { balances, fmtTest, useDevWallet } from '../lib/wallet'

const DevnetPositions = lazy(() => import('../devnet/DevnetPositions'))
const AmmPositions = lazy(() => import('../devnet/AmmPositions'))
const AmmPortfolio = lazy(() => import('../devnet/AmmPortfolio'))

type Range = 'today' | '7d' | 'all'

export function Portfolio() {
  const cellBox = useRef<HTMLDivElement>(null)
  useCellsIn(cellBox, 'i')
  const c = useClient()
  const now = useNow()
  const { address: demoAddress, role, setRole } = useWallet()
  // a connected browser wallet replaces the demo wallet: real address, real devnet TEST balance
  const dw = useDevWallet()
  const [chainBal, setChainBal] = useState<bigint | null>(null)
  useEffect(() => {
    if (!dw.address) return setChainBal(null)
    let alive = true
    balances(dw.address)
      .then((b) => alive && setChainBal(b.test))
      .catch(() => alive && setChainBal(null))
    return () => {
      alive = false
    }
  }, [dw.address, dw.tick])
  const real = !!dw.address
  const address = dw.address ?? demoAddress
  const [range, setRange] = useState<Range>('today')
  const [copied, setCopied] = useState(false)
  const rows = c.markets().flatMap((m) => c.positions(address, m.id).map((p) => ({ m, p })))

  const live = rows.filter(({ m }) => m.status === 'OPEN' || m.status === 'LOCKED')
  const done = rows.filter(({ m }) => m.status === 'FINALIZED' || m.status === 'EXPIRED')
  const rate = (m: (typeof rows)[number]['m']) => m.guarantee?.ratePerUnit ?? 0n
  const coverIfLate = rows.reduce(
    (s, { m, p }) => (p.eligible && !p.benefitClaimed && m.guarantee?.status === 'ACTIVE' ? s + p.units * rate(m) : s),
    0n,
  )
  const claimable = rows.reduce(
    (s, { m, p }) => (p.eligible && !p.benefitClaimed && m.guarantee?.status === 'TRIGGERED' ? s + p.units * rate(m) : s),
    0n,
  )
  const claimed = rows.reduce((s, { m, p }) => (p.benefitClaimed ? s + p.units * rate(m) : s), 0n)
  const bal = c.balance(address)
  const balText = real ? (chainBal == null ? '…' : fmtTest(chainBal)) : fmt(bal)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <main className="page pf">
      <div className="mk-wrap">
        {!real && role !== 'trader' && (
          <div className="panel note-bar">
            <span>You are acting as the market creator. Creators hold reserves, not positions.</span>
            <button className="btn btn-sm" onClick={() => setRole('trader')}>
              Switch to trader
            </button>
          </div>
        )}

        <div className="pf-grid">
          <div className="pf-col">
            <section className="pf-card pf-money">
              <div className="pf-top">
                <div className="pf-id">
                  <span className="nav-av">
                    <Mark seed={address} />
                  </span>
                  <button className="pf-addr mono" onClick={copy} title="Copy address">
                    {short(address, 5)} <Icon name={copied ? 'check' : 'copy'} size={13} />
                  </button>
                </div>
                <div className="ft-chips" role="tablist" aria-label="Range">
                  {(
                    [
                      ['today', 'Today'],
                      ['7d', '7 days'],
                      ['all', 'All'],
                    ] as [Range, string][]
                  ).map(([k, l]) => (
                    <button key={k} role="tab" aria-selected={range === k} onClick={() => setRange(k)}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>

              <span className="pf-k">{real ? 'Your cUSD balance · devnet' : 'Your test balance · demo'}</span>
              <span className="pf-big num">{balText}</span>
              <span className="pf-sub">
                {coverIfLate > 0n ? (
                  <>
                    Plus <b className="seal-text">{fmt(coverIfLate)}</b> owed to you if a deadline is missed.
                  </>
                ) : (
                  'Only you can move it.'
                )}
              </span>

              <div className="pf-chart" aria-hidden>
                <span className="pf-tick mono">{balText}</span>
                <i className="pf-line" />
                <i className="pf-dot" />
                <i className="pf-fill" />
              </div>

              <div className="ft-sides">
                <Link to="/markets" className="ft-side pf-act">
                  <span>Take a side</span>
                </Link>
                {claimable > 0n ? (
                  <Link to={`/markets/${rows.find(({ m }) => m.guarantee?.status === 'TRIGGERED')?.m.id}`} className="ft-side pf-act ok">
                    <span>Claim {fmt(claimable)}</span>
                  </Link>
                ) : (
                  <a href="#devnet-positions" className="ft-side pf-act">
                    <span>Devnet positions</span>
                  </a>
                )}
              </div>
            </section>

            {real ? (
              <Suspense fallback={null}>
                <AmmPortfolio part="history" />
              </Suspense>
            ) : (
            <section className="pf-card">
              <div className="lb-fh">
                <b>History</b>
                <span className="muted">{done.length} settled</span>
              </div>
              {done.length === 0 ? (
                <p className="muted pf-empty">Your settled positions show up here.</p>
              ) : (
                done.map(({ m, p }) => (
                  <Link key={p.receipt} to={`/markets/${m.id}`} className="pf-row">
                    <span className={`side ${p.side === 'YES' ? 'yes' : 'no'}`}>{p.side}</span>
                    <span className="pf-q">{m.question}</span>
                    <span className="mono muted">{p.units.toString()} u</span>
                    <span className={`tag ${m.status === 'EXPIRED' ? 'late' : 'ok'}`}>
                      {m.status === 'EXPIRED' ? (p.benefitClaimed ? `late · +${fmt(p.units * rate(m))}` : 'late') : 'on time'}
                    </span>
                  </Link>
                ))
              )}
            </section>
            )}
          </div>

          <div className="pf-col">
            {real ? (
              <Suspense fallback={null}>
                <AmmPortfolio part="summary" />
              </Suspense>
            ) : (
            <>
            <section className="pf-card">
              <div className="lb-fh">
                <b>Live positions</b>
                <Link to="/markets" className="muted pf-link">
                  Take a side
                </Link>
              </div>
              {live.length === 0 ? (
                <p className="muted pf-empty">Your first position opens your record.</p>
              ) : (
                live.map(({ m, p }) => (
                  <Link key={p.receipt} to={`/markets/${m.id}`} className="pf-row">
                    <span className={`side ${p.side === 'YES' ? 'yes' : 'no'}`}>{p.side}</span>
                    <span className="pf-q">{m.question}</span>
                    <span className="mono muted">{relTime(m.deadline, now)}</span>
                  </Link>
                ))
              )}
            </section>

            <section className="pf-card">
              <div className="lb-fh">
                <b>Your record</b>
                <span className="muted">all time</span>
              </div>
              <dl className="pf-rec tiles">
                <div>
                  <dt>Positions</dt>
                  <dd className="num">{rows.length}</dd>
                </div>
                <div>
                  <dt>Staked</dt>
                  <dd className="num">{fmt(rows.reduce((s, { p }) => s + p.units * (UNIT / 2n), 0n))}</dd>
                </div>
                <div>
                  <dt>Late payouts claimed</dt>
                  <dd className="num ok-text">{fmt(claimed)}</dd>
                </div>
              </dl>
            </section>

            <section className="pf-card pf-cover">
              <div className="pf-cover-art">
                <span className="label">Covered if late</span>
                <span className="num seal-text">{fmt(coverIfLate)}</span>
                <div className="pf-cells" aria-hidden ref={cellBox}>
                  {Array.from({ length: 40 }, (_, i) => (
                    <i key={i} className={i < Math.min(40, Number(coverIfLate / (UNIT / 10n))) ? 'on' : ''} />
                  ))}
                </div>
              </div>
              <Link to="/how" className="ft-sc-btn">
                How cover works
              </Link>
            </section>
            </>
            )}
          </div>
        </div>
        <Suspense fallback={null}>
          <AmmPositions />
          <DevnetPositions />
        </Suspense>
      </div>
    </main>
  )
}
