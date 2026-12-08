import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { clock, short, useClient, useWallet, relTime, utc } from '../lib/store'
import type { Market, Outcome, TxRecord } from '../lib/types'
import { fmt, UNIT } from '../lib/units'
import { useNow } from '../components/ui'
import { TxLog } from '../components/TxLog'
import { NotFound } from './NotFound'
import { Icon } from '../components/Icon'
import { TVChart, makeCandles } from '../components/TVChart'

export function MarketDetail() {
  const { id = '' } = useParams()
  const c = useClient()
  const now = useNow()
  const { role, setRole, address } = useWallet()
  const m = c.market(id)
  const [last, setLast] = useState<TxRecord | null>(null)
  const [side, setSide] = useState<Outcome>('YES')

  if (!m) return <NotFound what="market" />

  const g = m.guarantee
  const mine = c.positions(address, m.id)
  const eligibleUnits = mine.filter((p) => p.eligible).reduce((s, p) => s + p.units, 0n)
  const unclaimed = mine.filter((p) => p.eligible && !p.benefitClaimed).reduce((s, p) => s + p.units, 0n)
  const pastDeadline = now >= m.deadline
  const timely = m.status === 'FINALIZED' && (m.finalizedAt ?? Infinity) < m.deadline
  const act = (fn: () => TxRecord) => setLast(fn())
  const txs = c.txs().filter((t) => t.detail && true)

  return (
    <main className="page md">
      <div className="mk-wrap">
        <Link to="/markets" className="md-back">
          <Icon name="chevronLeft" size={14} /> Markets
        </Link>

        <header className="md-head">
          <div className="mc-head">
            <span className="mc-asset">{m.question.slice(0, 1)}</span>
            <span className="mc-cat">{m.category}</span>
            <span className={`mc-st ${m.status === 'OPEN' ? 'ok' : m.status === 'EXPIRED' ? 'late' : ''}`}>
              {{ OPEN: 'Open', LOCKED: 'Closed to entry', FINALIZED: 'Settled', EXPIRED: 'Expired' }[m.status]}
            </span>
          </div>
          <h1>{m.question}</h1>
          <Promise m={m} now={now} timely={timely} />
        </header>

        <div className="md-grid">
          {/* -------- left: terms + receipt -------- */}
          <div className="md-left">
            <MarketChart m={m} now={now} />
            <Timeline m={m} now={now} />
            <details className="pf-card md-fold">
              <summary className="md-sec-h">
                <b>Coverage record</b>
                <span className="muted md-fold-sub">for verifiers</span>
                <span className="md-fold-i" aria-hidden />
              </summary>
              <div className="md-meta mono muted">
                <span>market {short(m.address, 6)}</span>
                <span>creator {short(m.creator, 6)}</span>
                <span>feed {short(m.feed, 6)}</span>
                <Link to={`/verify?m=${m.id}`} className="link">
                  Read independently <Icon name="arrowUpRight" size={12} />
                </Link>
              </div>
              {g ? (
                <>
                  <div className="md-hero-num">
                    <span className="num">{fmt(g.ratePerUnit)}</span>
                    <span className="muted">test units per eligible position if the deadline is missed</span>
                  </div>
                  <dl className="kv tiles">
                    <div>
                      <dt>Settlement deadline</dt>
                      <dd>
                        {utc(m.deadline)} <span className="sub">{relTime(m.deadline, now)}</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Eligibility cutoff</dt>
                      <dd>
                        {utc(m.cutoff)} <span className="sub">{relTime(m.cutoff, now)}</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Reserve (vault)</dt>
                      <dd>
                        {fmt(c.balance(g.vault))} / {fmt(g.reserve)}
                      </dd>
                    </div>
                    <div>
                      <dt>Cap × rate</dt>
                      <dd>
                        {g.cap.toString()} × {fmt(g.ratePerUnit)} = {fmt(g.cap * g.ratePerUnit)}
                      </dd>
                    </div>
                    <div>
                      <dt>Issued</dt>
                      <dd>
                        {g.issued.toString()} / {g.cap.toString()} units
                      </dd>
                    </div>
                    <div>
                      <dt>Claimed</dt>
                      <dd>{fmt(g.claimed)}</dd>
                    </div>
                    {m.finalizedAt && (
                      <div>
                        <dt>Finalized</dt>
                        <dd>
                          {utc(m.finalizedAt)} <span className="sub ok">{timely ? 'before deadline' : 'late'}</span>
                        </dd>
                      </div>
                    )}
                  </dl>
                </>
              ) : (
                <>
                  <p className="muted">
                    This market has no guarantee. The deadline <b>{utc(m.deadline)}</b> is a promise only.
                  </p>
                  <Link to="/markets/sol-240-c" className="btn btn-sm">
                    See the protected version →
                  </Link>
                </>
              )}
            </details>

            {mine.length > 0 && (
              <section className="pf-card">
                <div className="lb-fh">
                  <b>Your positions</b>
                  <span className="muted">{mine.length}</span>
                </div>
                {mine.map((p) => (
                  <div key={p.receipt} className="md-pos">
                    <span className={`md-side ${p.side === 'YES' ? 'yes' : 'no'}`}>{p.side === 'YES' ? 'Yes' : 'No'}</span>
                    <span className="md-pos-main">
                      <b>{p.units.toString()} units</b>
                      <span className="muted">
                        {p.eligible ? 'Covered' : 'Not covered'} · {p.redeemed ? 'redeemed' : 'not redeemed'}
                        {p.eligible ? ` · payout ${p.benefitClaimed ? 'claimed' : 'unclaimed'}` : ''}
                      </span>
                    </span>
                    {p.eligible && g && (
                      <span className="md-pos-val">
                        <b className="num seal-text">+{fmt(p.units * g.ratePerUnit)}</b>
                        <span className="muted">if late</span>
                      </span>
                    )}
                  </div>
                ))}
              </section>
            )}

            <details className="pf-card md-fold">
              <summary className="md-sec-h">
                <b>Transactions</b>
                <span className="muted md-fold-sub">{txs.length}</span>
                <span className="md-fold-i" aria-hidden />
              </summary>
              <TxLog txs={txs} />
            </details>
          </div>

          {/* -------- right: actions -------- */}
          <aside className="md-right">
            <div className="pf-card actions milk">
              <Balance value={c.balance(address)} />

              {m.status === 'OPEN' && now < m.cutoff && role === 'trader' && (
                <Acquire
                  side={side}
                  setSide={setSide}
                  onSubmit={(sd, units) => act(() => c.acquire(m.id, address, sd, units))}
                  rate={g?.ratePerUnit}
                />
              )}

              {role === 'trader' && m.status === 'OPEN' && now >= m.cutoff && (
                <p className="act-note muted">Entry closed at the cutoff. Eligibility is frozen.</p>
              )}

              {role === 'creator' && (
                <button className="btn btn-sm" onClick={() => setRole('trader')}>
                  Switch to trader to take a side
                </button>
              )}

              {role === 'trader' && g && !timely && g.status === 'ACTIVE' && pastDeadline && (
                <ActionRow
                  title="Trigger protection"
                  desc="No result before the deadline. Anyone can unlock the payout."
                  cta="Trigger payout"
                  tone="seal"
                  onClick={() => act(() => c.trigger(m.id, address))}
                />
              )}

              {role === 'trader' && g?.status === 'TRIGGERED' && (
                <ActionRow
                  title="Claim deadline benefit"
                  desc={unclaimed > 0n ? `${unclaimed} eligible units × ${fmt(g.ratePerUnit)} = ${fmt(unclaimed * g.ratePerUnit)}` : eligibleUnits > 0n ? 'Already claimed.' : 'No eligible positions.'}
                  cta="Claim"
                  tone="seal"
                  onClick={() => act(() => c.claimBenefit(m.id, address))}
                />
              )}

              {role === 'trader' && (m.status === 'EXPIRED' || m.status === 'FINALIZED') && (
                <ActionRow
                  title="Redeem underlying"
                  desc={m.status === 'EXPIRED' ? 'Expired: each side receives 0.50 per unit.' : `Finalized ${m.outcome}: winners receive 1.00 per unit.`}
                  cta="Redeem"
                  onClick={() => act(() => c.redeem(m.id, address))}
                />
              )}

              {role === 'creator' && g && (
                <>
                  <ActionRow
                    title="Withdraw reserve"
                    desc="Locked once protected positions exist."
                    cta="Withdraw"
                    tone="danger"
                    onClick={() => act(() => c.withdrawReserve(m.id, address))}
                  />
                  <ActionRow
                    title="Release reserve"
                    desc="Only after timely finalization."
                    cta="Release"
                    tone={timely && g.status === 'ACTIVE' ? 'seal' : ''}
                    onClick={() => act(() => c.release(m.id, address))}
                  />
                </>
              )}

              {role === 'creator' && !g && <p className="muted">Unprotected market. No reserve to manage.</p>}

              {last && (
                <div className={`result ${last.ok ? 'ok' : 'fail'}`} role="status">
                  <span className="label">{last.ok ? 'Confirmed' : `Rejected · ${last.error}`}</span>
                  <p>{last.detail}</p>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>

      {m.status === 'OPEN' && now < m.cutoff && role === 'trader' && (
        <div className="md-dock" role="group" aria-label="Pick a side">
          {(['YES', 'NO'] as Outcome[]).map((sd) => (
            <button
              key={sd}
              className={sd === 'YES' ? 'mc-yes' : 'mc-no'}
              onClick={() => {
                setSide(sd)
                document.getElementById('ticket')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }}
            >
              {sd} <small>0.50</small>
            </button>
          ))}
        </div>
      )}
    </main>
  )
}

/** Where the market is between entry cutoff and settlement deadline. */
function Timeline({ m, now }: { m: Market; now: number }) {
  const span = Math.max(3600, m.deadline - m.cutoff)
  const start = Math.min(now, m.cutoff) - span * 0.6
  const end = Math.max(now, m.deadline) + span * 0.25
  const x = (t: number) => ((t - start) / (end - start)) * 100
  const settledAt = m.finalizedAt
  const late = now >= m.deadline && m.status !== 'FINALIZED'
  const marks = [
    { t: m.cutoff, l: 'Entry closes', sub: relTime(m.cutoff, now) },
    { t: m.deadline, l: 'Results due', sub: relTime(m.deadline, now) },
  ]
  return (
    <section className="pf-card md-tl">
      <div className="lb-fh">
        <b>Timeline</b>
        <span className="muted">{utc(m.deadline)}</span>
      </div>
      <div className="md-tl-track">
        <i className={`md-tl-fill ${late ? 'late' : ''}`} style={{ width: `${Math.min(100, x(now))}%` }} />
        {marks.map((k) => (
          <span key={k.l} className={`md-tl-mark ${now >= k.t ? 'past' : ''}`} style={{ left: `${x(k.t)}%` }}>
            <i />
            <b>{k.l}</b>
            <span className="muted">{k.sub}</span>
          </span>
        ))}
        {settledAt && (
          <span className="md-tl-set" style={{ left: `${x(settledAt)}%` }} title="Settled">
            <i />
          </span>
        )}
        <span className="md-tl-now" style={{ left: `${Math.min(100, x(now))}%` }}>
          <span className="mono">now</span>
        </span>
      </div>
    </section>
  )
}

/** One plain sentence about the deadline promise, with the live countdown. */
function Promise({ m, now, timely }: { m: Market; now: number; timely: boolean }) {
  const g = m.guarantee
  if (!g)
    return (
      <div className="md-promise none">
        <span className="dot" />
        <span>
          Results due <b>{relTime(m.deadline, now)}</b>. No reserve backs this deadline.
        </span>
      </div>
    )
  const text =
    g.status === 'TRIGGERED'
      ? <>Deadline missed. Every eligible position is owed <b>{fmt(g.ratePerUnit)}</b> per unit.</>
      : timely || g.status === 'RELEASED'
        ? <>Settled on time. The reserve went back to the creator.</>
        : now >= m.deadline
          ? <>Deadline missed. Anyone can trigger the payout now.</>
          : <>If there is no result by the deadline, you get <b>+{fmt(g.ratePerUnit)}</b> per unit, YES or NO.</>
  const tone = g.status === 'TRIGGERED' || (now >= m.deadline && !timely && g.status === 'ACTIVE') ? 'late' : timely || g.status === 'RELEASED' ? 'ok' : 'seal'
  return (
    <div className={`md-promise ${tone}`}>
      <span className="dot" />
      <span>{text}</span>
      {now < m.deadline && g.status === 'ACTIVE' && !timely && <span className="num md-clock">{clock(m.deadline - now)}</span>}
      {g.status === 'ACTIVE' && !timely && <span className="mono md-res">{fmt(g.reserve)} locked</span>}
    </div>
  )
}

function Balance({ value }: { value: bigint }) {
  const prev = useRef(value)
  const [delta, setDelta] = useState<bigint | null>(null)
  useEffect(() => {
    if (value !== prev.current) {
      setDelta(value - prev.current)
      prev.current = value
      const t = setTimeout(() => setDelta(null), 2600)
      return () => clearTimeout(t)
    }
  }, [value])
  return (
    <div className="bal">
      <span className="label">Test token balance</span>
      <span className="num bal-v">
        {fmt(value)}
        {delta !== null && delta !== 0n && (
          <span key={String(value)} className={`bal-d ${delta > 0n ? 'up' : 'down'}`}>
            {delta > 0n ? '+' : ''}
            {fmt(delta)}
          </span>
        )}
      </span>
    </div>
  )
}

function ActionRow(p: { title: string; desc: string; cta: string; tone?: string; onClick: () => void }) {
  const cls = p.tone === 'seal' ? 'btn-seal' : p.tone === 'danger' ? 'btn-danger' : ''
  if (p.tone === 'seal')
    return (
      <div className="arow big">
        <b>{p.title}</b>
        <span className="muted">{p.desc}</span>
        <button className={`btn ${cls}`} onClick={p.onClick}>
          {p.cta}
        </button>
      </div>
    )
  return (
    <div className="arow">
      <div>
        <b>{p.title}</b>
        <span className="muted">{p.desc}</span>
      </div>
      <button className={`btn btn-sm ${cls}`} onClick={p.onClick}>
        {p.cta}
      </button>
    </div>
  )
}

const QUICK = ['5', '10', '25', '50']

function Acquire({
  side,
  setSide,
  onSubmit,
  rate,
}: {
  side: Outcome
  setSide: (s: Outcome) => void
  onSubmit: (s: Outcome, u: bigint) => void
  rate?: bigint
}) {
  const [raw, setRaw] = useState('10')
  const units = /^\d{1,9}$/.test(raw) ? BigInt(raw) : 0n
  return (
    <form
      id="ticket"
      className="acq"
      onSubmit={(e) => {
        e.preventDefault()
        if (units > 0n) onSubmit(side, units)
      }}
    >
      <div className="acq-sides" role="group" aria-label="Side">
        {(['YES', 'NO'] as Outcome[]).map((s) => (
          <button
            type="button"
            key={s}
            aria-pressed={side === s}
            className={s === 'YES' ? 'yes' : 'no'}
            onClick={() => setSide(s)}
          >
            <span>{s}</span>
            <small className="mono">0.50</small>
          </button>
        ))}
      </div>

      <div className="acq-amt">
        <label className="field">
          <input inputMode="numeric" value={raw} onChange={(e) => setRaw(e.target.value.replace(/\D/g, ''))} aria-label="Units" />
          <span className="label">units</span>
        </label>
        <div className="acq-quick">
          {QUICK.map((q) => (
            <button type="button" key={q} aria-pressed={raw === q} onClick={() => setRaw(q)}>
              {q}
            </button>
          ))}
        </div>
      </div>

      <ul className="acq-sum">
        <li>
          <span>You pay</span>
          <b className="num">{fmt(units * (UNIT / 2n))}</b>
        </li>
        <li>
          <span>If {side} wins</span>
          <b className="num ok-text">{fmt(units * UNIT)}</b>
        </li>
        <li>
          <span>Extra if results are late</span>
          <b className={`num ${rate ? 'seal-text' : 'muted'}`}>{rate ? `+${fmt(units * rate)}` : 'none'}</b>
        </li>
      </ul>

      <button className={`btn btn-lg acq-go ${side === 'YES' ? 'yes' : 'no'}`} disabled={units === 0n}>
        Buy {side} · {fmt(units * (UNIT / 2n))}
      </button>
    </form>
  )
}

/** Candles for the market's asset with the strike, entry cutoff and deadline drawn on. */
function MarketChart({ m, now }: { m: Market; now: number }) {
  const strike = Number(m.strike.replace(/[^\d.]/g, ''))
  const candles = useMemo(
    () => makeCandles(m.id, strike, Math.floor(Date.now() / 60000) * 60),
    [m.id], // eslint-disable-line react-hooks/exhaustive-deps
  )
  if (!strike) return null
  const live = candles[candles.length - 1].close + Math.sin(now / 3) * strike * 0.0012
  return (
    <section className="pf-card md-chart">
      <TVChart
        symbol={`${m.question.split(' ')[0]}-USD`}
        candles={candles}
        live={live}
        strike={strike}
        cutoff={m.cutoff}
        deadline={m.deadline}
        rate={m.guarantee ? fmt(m.guarantee.ratePerUnit) : '0.00'}
      />
    </section>
  )
}
