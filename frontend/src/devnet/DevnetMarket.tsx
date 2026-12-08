import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { clock, short } from '../lib/store'
import { PROGRAM_ID, TEST_MINT, explorer } from '../lib/chain'
import { bump, fmtTest, useDevWallet } from '../lib/wallet'
import { IX_NAME, send, tokenBalance, type Action, type ChainMarket, type ChainTx } from '../lib/devnet-core'
import { Icon } from '../components/Icon'
import { NotFound } from '../pages/NotFound'
import { useBalances, useChainMarkets, usePosition } from './hooks'
import { phaseLabel } from './phase'
import { gsap, reducedMotion, useGSAP } from '../lib/motion'

const utc = (s: number) => new Date(s * 1000).toUTCString().slice(5, 25) + ' UTC'
const hhmm = (s: number) => new Date(s * 1000).toUTCString().slice(17, 22)
const pct = (a: bigint, b: bigint) => (b > 0n ? Math.min(100, Number((a * 10000n) / b) / 100) : 0)
const rel = (t: number, now: number) => (t > now ? `in ${clock(t - now)}` : `${clock(now - t)} ago`)

/** One real market: terms, reserve, your position, and the instructions this phase allows. */
export default function DevnetMarket() {
  const { address = '' } = useParams()
  const w = useDevWallet()
  const s = useChainMarkets(w.tick)
  const m = s.state === 'ok' ? s.markets.find((x) => x.address === address) : undefined
  const pos = usePosition(m?.address, w.address, w.tick)
  const bal = useBalances(w.address, w.tick)
  const [vaults, setVaults] = useState<{ col: bigint; res: bigint } | null>(null)
  const [log, setLog] = useState<ChainTx[]>([])
  const [busy, setBusy] = useState<Action | null>(null)
  const [qty, setQty] = useState(1)

  useEffect(() => {
    if (!m) return
    let alive = true
    Promise.all([tokenBalance(m.collateralVault), tokenBalance(m.guaranteeVault)]).then(
      ([col, res]) => alive && setVaults({ col, res }),
    )
    return () => {
      alive = false
    }
  }, [m?.collateralVault, m?.guaranteeVault, w.tick]) // eslint-disable-line react-hooks/exhaustive-deps

  const page = useRef<HTMLElement>(null)
  const loaded = !!m
  useGSAP(
    () => {
      if (!loaded || reducedMotion()) return
      gsap
        .timeline()
        .from('.dv-kpi, .dv-panel', { autoAlpha: 0, y: 20, stagger: 0.06, clearProps: 'all' })
        .from('.dv-bar i', { scaleX: 0, transformOrigin: 'left center', duration: 1.2, clearProps: 'transform' }, 0.25)
    },
    { scope: page, dependencies: [loaded] },
  )

  if (s.state === 'loading') return <DvSkeleton />
  if (s.state === 'error')
    return <main className="page mk-wrap dv-page late-text">Could not reach devnet: {s.message}</main>
  if (!m) return <NotFound what="market" />

  const now = s.now
  const ph = phaseLabel(m)
  const isCreator = w.address === m.creator
  const units = pos ? pos.yes + pos.no : 0n
  const left = m.maxSets - m.issuedSets
  const cost = BigInt(qty) * m.costPerSet

  const run = async (a: Action, q = 1n) => {
    if (!w.address) return
    setBusy(a)
    const tx = await send(a, m, w.address, q)
    setLog((l) => [tx, ...l])
    setBusy(null)
    bump()
  }

  const Btn = ({ a, label, q, kind = '' }: { a: Action; label: string; q?: bigint; kind?: string }) => (
    <button className={`dv-btn ${kind}`} disabled={!w.address || busy !== null} onClick={() => run(a, q)}>
      {busy === a ? 'Waiting for wallet…' : label}
    </button>
  )

  const comp = BigInt(qty) * 2n * m.benefitPerUnit
  const lateYield = m.costPerSet > 0n ? Number((2n * m.benefitPerUnit * 10000n) / m.costPerSet) / 100 : 0
  const missed = m.deadline <= now && m.phase !== 'FINALIZED'
  const steps: { k: string; when: string; sub: string; st: 'done' | 'now' | 'next' | 'miss' }[] = [
    {
      k: 'Entry closes',
      when: utc(m.cutoff),
      sub: rel(m.cutoff, now),
      st: now < m.cutoff ? 'now' : 'done',
    },
    {
      k: 'Price is read',
      when: `${utc(m.observationStart)} – ${hhmm(m.observationEnd)}`,
      sub:
        now < m.observationStart
          ? rel(m.observationStart, now)
          : now <= m.observationEnd
            ? 'reading now'
            : 'window closed',
      st: now < m.cutoff ? 'next' : now <= m.observationEnd ? 'now' : 'done',
    },
    {
      k: 'Results due',
      when: utc(m.deadline),
      sub:
        m.phase === 'FINALIZED'
          ? 'settled on time'
          : missed
            ? `missed · ${clock(now - m.deadline)} ago`
            : rel(m.deadline, now),
      st: m.phase === 'FINALIZED' ? 'done' : missed ? 'miss' : now > m.observationEnd ? 'now' : 'next',
    },
  ]

  return (
    <main className="page dv-page" ref={page}>
      <div className="mk-wrap">
        <Link to="/markets" className="md-back">
          <Icon name="chevronLeft" size={14} /> Markets
        </Link>
        <div className="dv-meta">
          <span className="mc-asset">{m.asset[0]}</span>
          <span className="muted">Devnet · market #{m.marketId.toString()}</span>
          <span className={`dv-ph ${ph.tone}`}>{ph.text}</span>
          <a className="dv-ext" href={explorer(m.address)} target="_blank" rel="noreferrer">
            Market account <Icon name="arrowUpRight" size={12} />
          </a>
        </div>
        <h1 className="dv-h1">{m.question}</h1>

        {/* ---------- the four numbers a trader scans first ---------- */}
        <div className="dv-kpis">
          <div className="dv-kpi">
            <span>{m.cutoff > now ? 'Entry closes in' : 'Entry closed'}</span>
            <b className="num">{m.cutoff > now ? clock(m.cutoff - now) : hhmm(m.cutoff) + ' UTC'}</b>
          </div>
          <div className="dv-kpi">
            <span>{missed ? 'Deadline missed' : m.phase === 'FINALIZED' ? 'Settled' : 'Results due in'}</span>
            <b className={`num ${missed ? 'late-text' : ''}`}>
              {m.phase === 'FINALIZED' ? hhmm(m.deadline) + ' UTC' : clock(Math.abs(m.deadline - now))}
            </b>
          </div>
          <div className="dv-kpi">
            <span>Sets taken</span>
            <b className="num">
              {m.issuedSets.toString()}
              <small> / {m.maxSets.toString()}</small>
            </b>
            <span className="dv-bar" aria-hidden>
              <i style={{ width: `${pct(m.issuedSets, m.maxSets)}%` }} />
            </span>
          </div>
          <div className="dv-kpi">
            <span>Reserve funded</span>
            <b className="num">
              {fmtTest(m.fundedReserve)}
              <small> / {fmtTest(m.requiredReserve)}</small>
            </b>
            <span className="dv-bar seal" aria-hidden>
              <i style={{ width: `${pct(m.fundedReserve, m.requiredReserve)}%` }} />
            </span>
          </div>
        </div>

        <div className="dv-layout">
          <div className="dv-left">
            {/* ---------- payoff: what you walk away with in each outcome ---------- */}
            <section className="pf-card dv-panel">
              <div className="lb-fh">
                <b>Your payoff</b>
                <span className="muted">
                  for {qty} set{qty > 1 ? 's' : ''} · cost {fmtTest(cost)}
                </span>
              </div>
              <table className="dv-pay">
                <thead>
                  <tr>
                    <th>If</th>
                    <th>You get back</th>
                    <th>Profit</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <i className="dv-dot ok" /> Settles on time, Yes wins
                    </td>
                    <td className="num">{fmtTest(cost)}</td>
                    <td className="num muted">0.00</td>
                  </tr>
                  <tr>
                    <td>
                      <i className="dv-dot late" /> Settles on time, No wins
                    </td>
                    <td className="num">{fmtTest(cost)}</td>
                    <td className="num muted">0.00</td>
                  </tr>
                  <tr className="hi">
                    <td>
                      <i className="dv-dot seal" /> No result by the deadline
                    </td>
                    <td className="num">{fmtTest(cost + comp)}</td>
                    <td className="num seal-text">
                      +{fmtTest(comp)} <small>({lateYield}%)</small>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="dv-note muted">
                A set holds 1 Yes and 1 No, so the price outcome cancels out. You only gain if the result is late, and
                then it comes from the creator’s reserve.
              </p>
            </section>

            {/* ---------- timeline ---------- */}
            <section className="pf-card dv-panel">
              <div className="lb-fh">
                <b>Timeline</b>
                <span className="muted">all times UTC</span>
              </div>
              <ol className="dv-steps">
                {steps.map((x) => (
                  <li key={x.k} className={x.st}>
                    <i aria-hidden />
                    <span className="dv-sk">{x.k}</span>
                    <span className="dv-sw">{x.when}</span>
                    <span className="dv-ss num">{x.sub}</span>
                  </li>
                ))}
              </ol>
              <dl className="tiles dv-money">
                <div>
                  <dt>Paid to holders</dt>
                  <dd className="num">{fmtTest(m.totalClaimed)}</dd>
                </div>
                <div>
                  <dt>Returned to creator</dt>
                  <dd className="num">{fmtTest(m.releasedAmount)}</dd>
                </div>
                <div>
                  <dt>Settled at</dt>
                  <dd className="num">{m.settlementPrice !== null ? `$${m.settlementPrice.toFixed(2)}` : '—'}</dd>
                </div>
              </dl>
            </section>

            <section className="pf-card dv-panel">
              <div className="lb-fh">
                <b>Accounts</b>
                <span className="muted">all on devnet</span>
              </div>
              <ul className="tiles dv-accts">
                {(
                  [
                    ['Program', PROGRAM_ID],
                    ['Market', m.address],
                    ['Guarantee', m.guarantee],
                    ['Reserve vault', m.guaranteeVault, vaults ? fmtTest(vaults.res) : '…'],
                    ['Collateral vault', m.collateralVault, vaults ? fmtTest(vaults.col) : '…'],
                    ['Creator', m.creator],
                    ['Token', TEST_MINT],
                  ] as [string, string, string?][]
                ).map(([k, a, v]) => (
                  <li key={k}>
                    <a href={explorer(a)} target="_blank" rel="noreferrer">
                      <span>
                        {k}
                        {v && <b className="num">{v}</b>}
                      </span>
                      <code>
                        {short(a, 5)} <Icon name="arrowUpRight" size={11} />
                      </code>
                    </a>
                  </li>
                ))}
              </ul>
              <details className="dv-ix">
                <summary>Program instructions</summary>
                <p>
                  {Object.values(IX_NAME).map((n) => (
                    <code key={n}>{n}</code>
                  ))}
                </p>
                <p className="muted">
                  Settling on time (finalize) needs a Pyth API key, so it runs from the operator CLI, not the browser.
                </p>
              </details>
            </section>
          </div>

          {/* ---------- trade ticket ---------- */}
          <aside className="dv-right">
            <section className="pf-card dv-act dv-panel milk">
              <div className="lb-fh">
                <b>{m.phase === 'OPEN' ? 'Buy sets' : 'Your position'}</b>
                {w.address ? (
                  <a className="mono muted" href={explorer(w.address)} target="_blank" rel="noreferrer">
                    {w.name} · {short(w.address, 4)}
                  </a>
                ) : (
                  <span className="muted">not connected</span>
                )}
              </div>

              {w.address && (
                <dl className="dv-wallet">
                  <div>
                    <dt>TEST</dt>
                    <dd className="num">{bal ? fmtTest(bal.test) : '…'}</dd>
                  </div>
                  <div>
                    <dt>SOL</dt>
                    <dd className={`num ${bal && bal.sol < 0.01 ? 'late-text' : ''}`}>
                      {bal ? bal.sol.toFixed(3) : '…'}
                    </dd>
                  </div>
                  <div>
                    <dt>Sets</dt>
                    <dd className="num">{pos ? (units / 2n).toString() : pos === null ? '0' : '…'}</dd>
                  </div>
                </dl>
              )}
              {pos && (pos.redeemed || pos.claimed) && (
                <p className="dv-note muted">
                  Refunded {pos.redeemed ? fmtTest(pos.redeemedAmount) : '—'} · compensation{' '}
                  {pos.claimed ? fmtTest(pos.compensation) : '—'}
                </p>
              )}
              {w.address && bal && bal.sol < 0.01 && (
                <p className="dv-warn">
                  You need a little devnet SOL for fees.{' '}
                  <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">
                    Get some from the faucet
                  </a>
                  .
                </p>
              )}
              {w.address && bal && bal.test === 0n && m.phase === 'OPEN' && (
                <p className="dv-warn">
                  This wallet has no TEST tokens. Only the deployer can mint them, so ask them to send some to{' '}
                  <span className="mono">{short(w.address, 4)}</span>.
                </p>
              )}

              <div className="dv-actions">
                {m.phase === 'OPEN' && (
                  <>
                    <div className="dv-qty">
                      <span>Sets</span>
                      <span className="dv-step">
                        <button onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Fewer">
                          −
                        </button>
                        <b className="num">{qty}</b>
                        <button onClick={() => setQty((q) => Math.min(Number(left), q + 1))} aria-label="More">
                          +
                        </button>
                      </span>
                    </div>
                    <div className="dv-presets">
                      {[1, 5, 10, 25]
                        .filter((n) => n <= Number(left))
                        .map((n) => (
                          <button key={n} className={n === qty ? 'on' : ''} onClick={() => setQty(n)}>
                            {n}
                          </button>
                        ))}
                    </div>
                    <dl className="dv-facts compact dv-sum">
                      <div>
                        <dt>You pay</dt>
                        <dd className="num">{fmtTest(cost)}</dd>
                      </div>
                      <div>
                        <dt>You hold</dt>
                        <dd className="num">
                          {qty} Yes + {qty} No
                        </dd>
                      </div>
                      <div>
                        <dt>Extra if late</dt>
                        <dd className="num seal-text">+{fmtTest(comp)}</dd>
                      </div>
                    </dl>
                    {!w.address && (
                      <p className="muted dv-note">Sign in with a Solana wallet set to devnet (top right) to buy.</p>
                    )}
                    <Btn
                      a="acquire"
                      q={BigInt(qty)}
                      label={`Buy ${qty} set${qty > 1 ? 's' : ''} · ${fmtTest(cost)}`}
                      kind="go"
                    />
                    <span className="dv-left-n muted">{left.toString()} sets left</span>
                  </>
                )}
                {m.phase === 'LOCKED' &&
                  (now < m.observationStart ? (
                    <p className="muted dv-note">
                      Entry is closed. The result can be settled from Pyth from {hhmm(m.observationStart)} UTC (in{' '}
                      {clock(m.observationStart - now)}). If nobody settles it by the deadline, anyone can expire it
                      here.
                    </p>
                  ) : (
                    <>
                      <p className="dv-note">
                        The {m.asset} price at {hhmm(m.observationStart)} UTC is published. Anyone can settle the market
                        on time now: your wallet posts the signed Pyth price and the program reads the outcome from it.
                      </p>
                      <Btn a="finalize" label="Settle with Pyth" kind="go" />
                      <span className="dv-left-n muted">
                        Several transactions, one approval · deadline in {clock(m.deadline - now)}
                      </span>
                    </>
                  ))}
                {m.phase === 'EXPIRABLE' && (
                  <>
                    <p className="dv-note">
                      The deadline passed with no result. Anyone can expire it, and the reserve then belongs to holders.
                    </p>
                    <Btn a="expire" label="Expire market" kind="late" />
                  </>
                )}
                {m.phase === 'EXPIRED' && (
                  <>
                    {pos && !pos.redeemed && <Btn a="redeem" label="Get my collateral back" kind="go" />}
                    {pos && !pos.claimed && (
                      <Btn a="claim" label={`Claim compensation · ${fmtTest(units * m.benefitPerUnit)}`} kind="seal" />
                    )}
                    {pos && pos.redeemed && pos.claimed && (
                      <p className="ok-text dv-note">You have been paid in full.</p>
                    )}
                    {!pos && w.address && <p className="muted dv-note">This wallet holds no sets here.</p>}
                    {isCreator && <Btn a="recover" label="Recover unclaimable reserve" />}
                  </>
                )}
                {m.phase === 'FINALIZED' && (
                  <>
                    {pos && !pos.redeemed && <Btn a="redeem" label="Redeem winning units" kind="go" />}
                    {m.guaranteeStatus === 'active' && <Btn a="release" label="Return reserve to creator" />}
                    {m.guaranteeStatus === 'released' && (
                      <p className="muted dv-note">Settled on time. The reserve went back to the creator.</p>
                    )}
                  </>
                )}
              </div>
            </section>

            {log.length > 0 && (
              <section className="pf-card">
                <div className="lb-fh">
                  <b>Your transactions</b>
                  <span className="muted">this session</span>
                </div>
                <ul className="dv-log">
                  {log.map((t) => (
                    <li key={t.at} className={t.ok ? 'ok' : 'late'}>
                      <span className="mono">{t.ix}</span>
                      <span className={t.ok ? 'ok-text' : 'late-text'}>{t.ok ? 'Confirmed' : t.error}</span>
                      {t.sig && (
                        <a href={explorer(t.sig, 'tx')} target="_blank" rel="noreferrer">
                          Explorer <Icon name="arrowUpRight" size={11} />
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        </div>
      </div>
    </main>
  )
}

/** Same shape as the loaded page, so nothing jumps when devnet answers. */
function DvSkeleton() {
  return (
    <main className="page dv-page dv-loading" aria-busy="true" aria-label="Loading market from devnet">
      <div className="mk-wrap">
        <span className="sk sk-line" style={{ width: 90, marginTop: 4 }} />
        <span className="sk sk-line" style={{ width: 220, marginTop: 28 }} />
        <span className="sk" style={{ width: '62%', height: 44, margin: '16px 0 28px' }} />
        <div className="dv-kpis">
          {[0, 1, 2, 3].map((i) => (
            <div className="dv-kpi" key={i}>
              <span className="sk sk-line" style={{ width: '45%' }} />
              <span className="sk" style={{ width: '70%', height: 30 }} />
            </div>
          ))}
        </div>
        <div className="dv-layout">
          <div className="dv-left">
            {[4, 3, 5].map((rows, i) => (
              <section className="pf-card" key={i}>
                <span className="sk sk-line" style={{ width: 120, marginBottom: 18 }} />
                {Array.from({ length: rows }, (_, j) => (
                  <span key={j} className="sk sk-line" style={{ width: `${92 - j * 9}%`, margin: '14px 0' }} />
                ))}
              </section>
            ))}
          </div>
          <aside className="dv-right">
            <section className="pf-card">
              <span className="sk sk-line" style={{ width: 100, marginBottom: 20 }} />
              <span className="sk" style={{ height: 36, marginBottom: 12 }} />
              <span className="sk" style={{ height: 32, marginBottom: 18 }} />
              {[0, 1, 2].map((j) => (
                <span key={j} className="sk sk-line" style={{ margin: '14px 0' }} />
              ))}
              <span className="sk" style={{ height: 48, borderRadius: 999, marginTop: 18 }} />
            </section>
          </aside>
        </div>
      </div>
    </main>
  )
}

export type { ChainMarket }
