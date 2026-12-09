import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { clock, short } from '../lib/store'
import { COLLATERAL_MINT, PM_AMM_PROGRAM_ID, PROGRAM_ID, explorer } from '../lib/chain'
import { bump, fmtTest, useDevWallet } from '../lib/wallet'
import {
  ONE,
  SwapDirection,
  ammBenefit,
  claimLpResiduals,
  collect,
  collectFees,
  cover,
  expire,
  feeBalance,
  hasSomethingToCollect,
  quote,
  releaseReserve,
  settle,
  trade,
  withdrawLiquidity,
  type AmmMarket as M,
} from '../lib/amm-core'
import type { ChainTx } from '../lib/devnet-core'
import { Icon } from '../components/Icon'
import { NotFound } from '../pages/NotFound'
import { useAmmMarket, useHolding, useNow } from './ammHooks'
import { AmmPrice } from './AmmPrice'

const utc = (s: number) => new Date(s * 1000).toUTCString().slice(5, 25) + ' UTC'
const hhmm = (s: number) => new Date(s * 1000).toUTCString().slice(17, 22)
const rel = (t: number, now: number) => (t > now ? `in ${clock(t - now)}` : `${clock(now - t)} ago`)
const cents = (p: number | null) => (p === null ? '—' : `${Math.round(p * 100)}¢`)
/** On-chain names are free text: "SOL >= $100000" reads better as "SOL >= $100,000". */
export const marketName = (n: string) => n.replace(/\$(\d{4,})(?![\d,])/g, (_, d: string) => '$' + Number(d).toLocaleString('en-US'))
const pct = (a: bigint, b: bigint) => (b > 0n ? Math.min(100, Number((a * 10000n) / b) / 100) : 0)
/** "12.5" -> 12_500_000n base units (6 decimals). */
const parseAmount = (v: string) => {
  const [i, f = ''] = v.trim().split('.')
  if (!/^\d*$/.test(i) || !/^\d*$/.test(f) || (!i && !f)) return 0n
  return BigInt(i || '0') * ONE + BigInt((f + '000000').slice(0, 6))
}

export function ammPhaseLabel(m: M, now: number): { text: string; tone: string } {
  if (m.status === 'finalized') return { text: `Settled · ${m.outcome === 'yes' ? 'Yes' : 'No'}`, tone: 'ok' }
  if (m.status === 'expired') return { text: 'Late · holders paid', tone: 'late' }
  if (now >= m.deadline) return { text: 'Deadline missed', tone: 'late' }
  if (now >= m.cutoff) return { text: 'Awaiting result', tone: 'wait' }
  return { text: 'Trading', tone: 'open' }
}

type Busy = null | 'trade' | 'cover' | 'uncover' | 'settle' | 'expire' | 'collect' | 'release' | 'fees' | 'lp'

/** A pm-AMM market wrapped by Covenant: trade on the curve, cover tokens, settle from Pyth, collect. */
export default function AmmMarket() {
  const { address = '' } = useParams()
  const w = useDevWallet()
  const s = useAmmMarket(address, w.tick)
  const m = s.state === 'ok' ? (s.market ?? undefined) : undefined
  const now = useNow(s.state === 'ok' ? s.now : undefined)
  const h = useHolding(m, w.address, w.tick)
  const [log, setLog] = useState<ChainTx[]>([])
  const [busy, setBusy] = useState<Busy>(null)
  const [side, setSide] = useState<'yes' | 'no'>('yes')
  const [mode, setMode] = useState<'buy' | 'sell'>('buy')
  const [amount, setAmount] = useState('10')
  const [q, setQ] = useState<bigint | null | 'loading'>(null)
  const [fees, setFees] = useState<bigint | null>(null)

  const dir: SwapDirection =
    mode === 'buy'
      ? side === 'yes'
        ? SwapDirection.UsdcToYes
        : SwapDirection.UsdcToNo
      : side === 'yes'
        ? SwapDirection.YesToUsdc
        : SwapDirection.NoToUsdc
  const amt = parseAmount(amount)

  // Exact quote: simulate the swap against the live pm-AMM program (debounced).
  useEffect(() => {
    if (!m || !w.address || amt <= 0n || m.phase !== 'open') return setQ(null)
    setQ('loading')
    let alive = true
    const t = window.setTimeout(() => {
      quote(m, w.address!, dir, amt).then((r) => alive && setQ(r))
    }, 350)
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [m?.cover, w.address, dir, amt, w.tick]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!m) return
    let alive = true
    feeBalance(m).then((f) => alive && setFees(f))
    return () => {
      alive = false
    }
  }, [m?.cover, w.tick]) // eslint-disable-line react-hooks/exhaustive-deps

  if (s.state === 'loading') return <main className="page mk-wrap dv-page muted">Reading devnet…</main>
  if (s.state === 'error') return <main className="page mk-wrap dv-page late-text">Could not reach devnet: {s.message}</main>
  if (!m) return <NotFound what="market" />

  const ph = ammPhaseLabel(m, now)
  const yesP = m.yesPrice
  const noP = yesP === null ? null : 1 - yesP
  const covered = h ? h.coveredYes + h.coveredNo : 0n
  /** Tokens still in Covenant's escrow (0 once withdrawn after the result). */
  const escrowed = h && !h.tokensWithdrawn ? covered : 0n
  const settled = m.status === 'finalized' || m.ammResolved
  const capLeft = m.maxCovered - m.coveredTotal
  const missed = now >= m.deadline && m.status === 'open'
  const canSettle = m.status === 'open' && now >= m.observationStart && now < m.deadline
  const lateResolvable = m.status === 'expired' && !m.ammResolved && now >= m.observationStart

  const run = async (b: Exclude<Busy, null>, f: () => Promise<ChainTx>) => {
    if (!w.address) return
    setBusy(b)
    const tx = await f()
    setLog((l) => [tx, ...l])
    setBusy(null)
    bump()
  }
  const btn = (b: Exclude<Busy, null>, label: string, onClick: () => void, kind = '', disabled = false) => (
    <button key={b} className={`dv-btn ${kind}`} disabled={!w.address || busy !== null || disabled} onClick={onClick}>
      {busy === b ? 'Waiting for wallet…' : label}
    </button>
  )

  const steps: { k: string; when: string; sub: string; st: 'done' | 'now' | 'next' | 'miss' }[] = [
    { k: 'Trading closes', when: utc(m.cutoff), sub: rel(m.cutoff, now), st: now < m.cutoff ? 'now' : 'done' },
    {
      k: 'Pyth price is read',
      when: `${utc(m.observationStart)} – ${hhmm(m.observationEnd)}`,
      sub: settled
        ? `read ${m.settledAt ? hhmm(m.settledAt) + ' UTC' : ''}: $${m.settlementPrice?.toFixed(2) ?? '—'}`
        : now < m.observationStart
          ? rel(m.observationStart, now)
          : now <= m.observationEnd
            ? 'reading now'
            : 'window closed',
      st: settled ? 'done' : now < m.cutoff ? 'next' : now <= m.observationEnd ? 'now' : 'done',
    },
    {
      k: 'Results due',
      when: utc(m.deadline),
      sub: m.status === 'finalized' ? 'settled on time' : missed || m.status === 'expired' ? 'missed: covered holders paid' : rel(m.deadline, now),
      st: m.status === 'finalized' ? 'done' : missed || m.status === 'expired' ? 'miss' : now > m.observationEnd ? 'now' : 'next',
    },
  ]

  const bal = mode === 'buy' ? h?.collateral : side === 'yes' ? h?.walletYes : h?.walletNo
  const avg = q && typeof q === 'bigint' && q > 0n && amt > 0n ? (mode === 'buy' ? Number(amt) / Number(q) : Number(q) / Number(amt)) : null

  return (
    <main className="page dv-page">
      <div className="mk-wrap">
        <Link to="/markets" className="md-back">
          <Icon name="chevronLeft" size={14} /> Markets
        </Link>
        <div className="dv-meta">
          <span className="mc-asset">{m.asset[0]}</span>
          <span className="muted">Devnet · Predict pm-AMM</span>
          <span className={`dv-ph ${ph.tone}`}>{ph.text}</span>
          <a className="dv-ext" href={explorer(m.address)} target="_blank" rel="noreferrer">
            pm-AMM market <Icon name="arrowUpRight" size={12} />
          </a>
        </div>
        <h1 className="dv-h1">{marketName(m.name)}</h1>
        <p className="muted" style={{ marginTop: -8 }}>
          Settles Yes if Pyth {m.asset}/USD ≥ ${m.threshold.toLocaleString('en-US')} at {hhmm(m.observationStart)} UTC. Resolved by
          Covenant from Pyth: no one can pick the winner.
        </p>

        <div className="dv-kpis">
          <div className="dv-kpi">
            <span>Yes · No price</span>
            <b className="num">
              {cents(yesP)} <small>· {cents(noP)}</small>
            </b>
            {m.ammResolved && <small className="muted">resolved {m.outcome === 'yes' ? 'Yes' : 'No'}: winners pay 1.00</small>}
            <span className="dv-bar" aria-hidden>
              <i style={{ width: `${(yesP ?? 0) * 100}%` }} />
            </span>
          </div>
          <div className="dv-kpi">
            <span>{m.cutoff > now ? 'Trading closes in' : 'Trading closed'}</span>
            <b className="num">{m.cutoff > now ? clock(m.cutoff - now) : hhmm(m.cutoff) + ' UTC'}</b>
          </div>
          <div className="dv-kpi">
            <span>
              {m.status === 'finalized' ? `Settled ${m.outcome === 'yes' ? 'Yes' : 'No'} from Pyth` : missed || m.status === 'expired' ? 'Deadline missed by' : 'Results due in'}
            </span>
            <b className={`num ${missed || m.status === 'expired' ? 'late-text' : ''}`}>
              {m.status === 'finalized' ? (m.settledAt ? hhmm(m.settledAt) : hhmm(m.deadline)) + ' UTC' : clock(Math.abs(m.deadline - now))}
            </b>
          </div>
          <div className="dv-kpi">
            <span>Reserve · covered</span>
            <b className="num">
              {fmtTest(m.fundedReserve)}
              <small className="dv-kpi-sub"> · {fmtTest(m.coveredTotal)} covered</small>
            </b>
            <span className="dv-bar seal" aria-hidden>
              <i style={{ width: `${pct(m.coveredTotal, m.maxCovered)}%` }} />
            </span>
          </div>
        </div>

        <div className="dv-layout">
          <div className="dv-left">
            <AmmPrice m={m} now={now} tick={w.tick} />
            <section className="pf-card dv-panel">
              <div className="lb-fh">
                <b>How you’re paid</b>
                <span className="muted">per covered token</span>
              </div>
              <table className="dv-pay">
                <thead>
                  <tr>
                    <th>If</th>
                    <th>Winning token pays</th>
                    <th>Covered token also gets</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <i className="dv-dot ok" /> Pyth settles it on time
                    </td>
                    <td className="num">1.00 cUSD</td>
                    <td className="num muted">—</td>
                  </tr>
                  <tr className="hi">
                    <td>
                      <i className="dv-dot seal" /> No result by the deadline
                    </td>
                    <td className="num">1.00 cUSD (resolved late)</td>
                    <td className="num seal-text">+{fmtTest(ammBenefit(ONE, m.benefitPerToken, 6))}</td>
                  </tr>
                </tbody>
              </table>
              <p className="dv-note muted">
                Prices come from the Predict pm-AMM curve, whose liquidity is built for outcome tokens and deepens toward
                the deadline. Lock (cover) your Yes or No tokens before trading closes to be paid from the creator’s
                reserve if the result is late. You can uncover and sell any time before then.
              </p>
            </section>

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
                  <dt>Creator fees waiting</dt>
                  <dd className="num">{fees === null ? '…' : fmtTest(fees)}</dd>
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
                    ['Covenant program', PROGRAM_ID],
                    ['Predict pm-AMM program', PM_AMM_PROGRAM_ID],
                    ['pm-AMM market', m.address],
                    ['Covenant cover', m.cover],
                    ['Reserve vault', m.reserveVault],
                    ['YES token', m.yesMint],
                    ['NO token', m.noMint],
                    ['Creator', m.creator],
                    ['Collateral (cUSD)', COLLATERAL_MINT],
                  ] as [string, string][]
                ).map(([k, a]) => (
                  <li key={k}>
                    <a href={explorer(a)} target="_blank" rel="noreferrer">
                      <span>{k}</span>
                      <code>
                        {short(a, 5)} <Icon name="arrowUpRight" size={11} />
                      </code>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <aside className="dv-right">
            <section className="pf-card dv-act dv-panel milk">
              <div className="lb-fh">
                <b>{m.phase === 'open' ? 'Trade on the pm-AMM' : 'Your position'}</b>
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
                    <dt>cUSD</dt>
                    <dd className="num">{h ? fmtTest(h.collateral) : '…'}</dd>
                  </div>
                  <div>
                    <dt>Yes · No</dt>
                    <dd className="num">{h ? `${fmtTest(h.walletYes)} · ${fmtTest(h.walletNo)}` : '…'}</dd>
                  </div>
                  <div>
                    <dt>Covered</dt>
                    <dd className="num seal-text">{h ? fmtTest(escrowed) : '…'}</dd>
                  </div>
                </dl>
              )}
              {!w.address && <p className="muted dv-note">Sign in with a Solana wallet set to devnet (top right) to trade.</p>}
              {w.address && h && h.collateral === 0n && m.phase === 'open' && (
                <p className="dv-warn">No cUSD yet. Use “Get test cUSD” in the wallet menu.</p>
              )}

              <div className="dv-actions">
                {m.phase === 'open' && (
                  <>
                    <div className="dv-presets dv-two" role="tablist" aria-label="Buy or sell">
                      {(['buy', 'sell'] as const).map((x) => (
                        <button key={x} className={mode === x ? 'on' : ''} onClick={() => setMode(x)}>
                          {x === 'buy' ? 'Buy' : 'Sell'}
                        </button>
                      ))}
                    </div>
                    <div className="dv-presets dv-two" role="tablist" aria-label="Outcome">
                      <button className={side === 'yes' ? 'on' : ''} onClick={() => setSide('yes')}>
                        Yes {cents(yesP)}
                      </button>
                      <button className={side === 'no' ? 'on' : ''} onClick={() => setSide('no')}>
                        No {cents(noP)}
                      </button>
                    </div>
                    <label className="dv-amt">
                      <span>{mode === 'buy' ? 'Spend (cUSD)' : `Sell (${side === 'yes' ? 'Yes' : 'No'} tokens)`}</span>
                      <input
                        className="num dv-input"
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        aria-label="Amount"
                      />
                    </label>
                    {bal !== undefined && (
                      <button className="dv-max muted" onClick={() => setAmount((Number(bal) / 1e6).toFixed(6).replace(/\.?0+$/, ''))}>
                        Max {fmtTest(bal)}
                      </button>
                    )}
                    <dl className="dv-facts compact dv-sum">
                      <div>
                        <dt>You get</dt>
                        <dd className="num">
                          {q === 'loading' ? '…' : q === null ? '—' : `${fmtTest(q)} ${mode === 'buy' ? (side === 'yes' ? 'Yes' : 'No') : 'cUSD'}`}
                        </dd>
                      </div>
                      <div>
                        <dt>Avg price</dt>
                        <dd className="num">{avg === null ? '—' : `${Math.round(avg * 100)}¢`}</dd>
                      </div>
                      <div>
                        <dt>Fee</dt>
                        <dd className="num muted">2% on cUSD</dd>
                      </div>
                    </dl>
                    {btn('trade', `${mode === 'buy' ? 'Buy' : 'Sell'} ${side === 'yes' ? 'Yes' : 'No'}`, () => run('trade', () => trade(m, w.address!, dir, amt, q as bigint)), 'go', typeof q !== 'bigint' || q <= 0n)}

                    <div className="dv-cover">
                      <b>Cover</b>
                      <span className="muted dv-cover-note">
                        Lock tokens to earn +{fmtTest(ammBenefit(ONE, m.benefitPerToken, 6))} each if the result is late. {fmtTest(capLeft)} cover left.
                      </span>
                      {h && h.walletYes + h.walletNo > 0n && (
                        btn('cover', `Cover ${fmtTest(h.walletYes)} Yes + ${fmtTest(h.walletNo)} No`, () => {
                            // never ask for more than the remaining capacity
                            const y = h.walletYes < capLeft ? h.walletYes : capLeft
                            const n = h.walletNo < capLeft - y ? h.walletNo : capLeft - y
                            run('cover', () => cover(m, w.address!, y, n))
                          }, 'seal', capLeft <= 0n)
                      )}
                      {escrowed > 0n && (
                        btn('uncover', `Uncover ${fmtTest(escrowed)}`, () => run('uncover', () => cover(m, w.address!, h!.coveredYes, h!.coveredNo, true)))
                      )}
                    </div>
                  </>
                )}

                {m.phase === 'locked' && !canSettle && !missed && (
                  <p className="muted dv-note">
                    Trading is closed. The result can be settled from Pyth from {hhmm(m.observationStart)} UTC (in {clock(m.observationStart - now)}).
                    If nobody settles it by the deadline, anyone can expire it and covered holders get paid.
                  </p>
                )}
                {canSettle && (
                  <>
                    <p className="dv-note">
                      The {m.asset} price for {hhmm(m.observationStart)} UTC is published. Anyone can settle now: your wallet posts the signed Pyth
                      price, and Covenant resolves the pm-AMM market from it.
                    </p>
                    {btn('settle', 'Settle with Pyth', () => run('settle', () => settle(m, w.address!)), 'go')}
                    <span className="dv-left-n muted">Several transactions, one approval · deadline in {clock(m.deadline - now)}</span>
                  </>
                )}
                {missed && (
                  <>
                    <p className="dv-note">The deadline passed with no result. Anyone can expire the market, and covered holders are paid from the reserve.</p>
                    {btn('expire', 'Expire market', () => run('expire', () => expire(m, w.address!)), 'late')}
                  </>
                )}
                {lateResolvable && (
                  btn('settle', 'Resolve the pm-AMM from Pyth (late)', () => run('settle', () => settle(m, w.address!)))
                )}
                {(m.status === 'expired' || m.status === 'finalized') && h && (
                  <>
                    {m.status === 'expired' && covered > 0n && !h.benefitClaimed && (
                      <p className="dv-note seal-text">You’re owed {fmtTest(ammBenefit(covered, m.benefitPerToken, 6))} cUSD for being covered.</p>
                    )}
                    {!m.ammResolved && escrowed > 0n && (
                      <p className="muted dv-note">Winnings unlock once the pm-AMM is resolved from Pyth.</p>
                    )}
                    {hasSomethingToCollect(m, h)
                      ? btn('collect', 'Collect everything owed', () => run('collect', () => collect(m, w.address!, h)), 'go')
                      : h.hasPosition || h.lpShares > 0n
                        ? <p className="muted dv-note ok-text">Nothing left to collect on this market.</p>
                        : null}
                  </>
                )}
                {m.status === 'finalized' && m.guaranteeStatus === 'active' && (
                  btn('release', 'Return reserve to creator', () => run('release', () => releaseReserve(m, w.address!)))
                )}
                {m.status === 'expired' && m.releasedAmount === 0n && (
                  btn('release', 'Release unclaimable reserve to creator', () => run('release', () => releaseReserve(m, w.address!)))
                )}
                {h && h.lpShares > 0n && (!m.ammResolved || h.lpPending > 0n) && (
                  <div className="dv-cover">
                    <b>Your pool liquidity</b>
                    <span className="muted dv-cover-note">
                      You seeded {fmtTest(h.lpDeposited)} cUSD into the pm-AMM.{' '}
                      {m.ammResolved
                        ? `The market resolved ${m.outcome === 'yes' ? 'Yes' : 'No'}: the pool released ${fmtTest(h.lpPendingYes)} Yes + ${fmtTest(h.lpPendingNo)} No to you. Claiming pays the ${m.outcome === 'yes' ? 'Yes' : 'No'} tokens out in cUSD; the losing side is worth nothing.`
                        : 'Withdraw it as Yes + No tokens before the result; they pay out like any other tokens.'}
                    </span>
                    {m.ammResolved
                      ? btn('lp', `Claim ${fmtTest(m.outcome === 'yes' ? h.lpPendingYes : h.lpPendingNo)} cUSD from the pool`, () => run('lp', () => claimLpResiduals(m, w.address!)))
                      : btn('lp', 'Withdraw liquidity', () => run('lp', () => withdrawLiquidity(m, w.address!, h.lpShares)))}
                  </div>
                )}
                {(fees ?? 0n) > 0n && (
                  btn('fees', `Send ${fmtTest(fees!)} cUSD swap fees to creator`, () => run('fees', () => collectFees(m, w.address!)))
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
