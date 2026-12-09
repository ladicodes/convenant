import { lazy, Suspense, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { clock, relTime, useClient, useWallet } from '../lib/store'
import { WALLETS } from '../lib/sim'
import { fmt, toBase } from '../lib/units'
import { GuaranteeTag, useNow } from '../components/ui'
import { Icon } from '../components/Icon'
import { useCellsIn } from '../lib/motion'
import { useDevWallet } from '../lib/wallet'

import { ASSETS, CLOSE_BEFORE_DEADLINE, STRIKE, type Asset } from '../devnet/CreateAmm'
const CreateAmm = lazy(() => import('../devnet/CreateAmm'))
const DevnetReserves = lazy(() => import('../devnet/DevnetReserves'))
const DevnetBlinkMaker = lazy(() => import('../devnet/DevnetBlinkMaker'))

const DEADLINES = [
  { k: '20m', s: 1380 },
  { k: '1h', s: 3600 },
  { k: '6h', s: 6 * 3600 },
  { k: '24h', s: 24 * 3600 },
  { k: '7d', s: 7 * 86400 },
]
const RATES = ['0.05', '0.10', '0.25', '0.50']
const TOKENS = ['100', '200', '500', '1000']
const hhmmUtc = (ms: number) => new Date(ms).toUTCString().slice(17, 22)

export function Creators() {
  const cellBox = useRef<HTMLDivElement>(null)
  useCellsIn(cellBox, 'i')
  const c = useClient()
  const dw = useDevWallet()
  const now = useNow()
  const { role, setRole } = useWallet()
  const creator = WALLETS.creator
  const mine = c.markets().filter((m) => m.creator === creator && m.guarantee)

  const [asset, setAsset] = useState<Asset>('SOL')
  const [strike, setStrike] = useState(STRIKE.SOL)
  const [dl, setDl] = useState(1)
  const [sets, setSets] = useState('200')
  const [rate, setRate] = useState('0.10')
  // Pyth is read 40 s after trading closes, which is CLOSE_BEFORE_DEADLINE before results are due
  const readAt = Date.now() + (Math.max(420, DEADLINES[dl].s - CLOSE_BEFORE_DEADLINE) + 40) * 1000
  const strikeN = Number(strike)
  const q = `${asset} at or above $${strikeN > 0 ? strikeN.toLocaleString('en-US') : '—'} at ${hhmmUtc(readAt)} UTC?`

  let err = ''
  let cap = 0n
  let reserve = 0n
  let rateBase = 0n
  try {
    if (!/^\d{1,7}$/.test(sets) || BigInt(sets) === 0n) throw new Error('ZeroAmount')
    rateBase = toBase(rate)
    if (rateBase === 0n) throw new Error('ZeroAmount')
    cap = BigInt(sets)
    reserve = cap * rateBase
  } catch (e) {
    err = (e as Error).message
  }

  const locked = mine.reduce(
    (s, m) => (m.guarantee!.status === 'RELEASED' ? s : s + m.guarantee!.reserve - m.guarantee!.claimed),
    0n,
  )
  const released = mine.filter((m) => m.guarantee!.status === 'RELEASED').length
  const triggered = mine.filter(
    (m) => m.guarantee!.status === 'TRIGGERED' || (m.guarantee!.status === 'ACTIVE' && m.status !== 'FINALIZED' && now >= m.deadline),
  ).length
  const paid = mine.reduce((s, m) => s + m.guarantee!.claimed, 0n)
  const cells = Math.min(200, Number(cap))

  return (
    <main className="page cr">
      <div className="mk-wrap">
        <div className="cr-intro">
          <div>
            <span className="label seal-text">For market creators</span>
            <h1>
              Back your deadline. <span className="serif">Traders can see it.</span>
            </h1>
          </div>
          <p className="muted">
            Lock a reserve before anyone enters. If your market settles on time, it comes back to you. If it doesn’t,
            every eligible holder is paid from it.
          </p>
        </div>

        <div className="cr-grid">
          {/* -------- builder -------- */}
          <section className="pf-card cr-build">
            <div className="lb-fh">
              <b>New covenant</b>
              <span className="muted">3 choices</span>
            </div>

            <div className="cr-field">
              <span>Yes if Pyth price at or above</span>
              <div className="acq-quick">
                {ASSETS.map((a) => (
                  <button
                    type="button"
                    key={a}
                    aria-pressed={asset === a}
                    onClick={() => {
                      setAsset(a)
                      setStrike(STRIKE[a])
                    }}
                  >
                    {a}
                  </button>
                ))}
              </div>
              <input
                className="cr-small"
                inputMode="decimal"
                value={strike}
                onChange={(e) => setStrike(e.target.value.replace(/[^\d.]/g, ''))}
                aria-label="Strike price in USD"
              />
            </div>

            <div className="cr-field">
              <span>Settlement deadline</span>
              <div className="acq-quick">
                {DEADLINES.map((d, i) => (
                  <button type="button" key={d.k} aria-pressed={dl === i} onClick={() => setDl(i)}>
                    {d.k}
                  </button>
                ))}
              </div>
            </div>

            <div className="cr-field">
              <span>Tokens you cover</span>
              <div className="acq-quick">
                {TOKENS.map((x) => (
                  <button type="button" key={x} aria-pressed={sets === x} onClick={() => setSets(x)}>
                    {x}
                  </button>
                ))}
              </div>
              <input
                className="cr-small"
                inputMode="numeric"
                value={sets}
                onChange={(e) => setSets(e.target.value.replace(/\D/g, ''))}
                aria-label="Tokens you cover"
              />
            </div>

            <div className="cr-field">
              <span>Paid per covered token if late</span>
              <div className="acq-quick">
                {RATES.map((x) => (
                  <button type="button" key={x} aria-pressed={rate === x} onClick={() => setRate(x)}>
                    {x}
                  </button>
                ))}
              </div>
              <input
                className="cr-small"
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))}
                aria-label="Paid per covered token"
              />
            </div>
          </section>

          {/* -------- reserve result -------- */}
          <section className="pf-card cr-reserve">
            <div className="lb-fh">
              <b>Reserve you lock</b>
              <span className="muted">cap × rate</span>
            </div>
            <span className={`cr-big num ${err ? 'late-text' : 'seal-text'}`}>{err ? '—' : fmt(reserve)}</span>
            <span className="mono muted cr-eq">
              {err ? `Rejected · ${err}` : `${cap} coverable Yes/No tokens × ${fmt(rateBase)}`}
            </span>
            <div className="cr-cells" aria-hidden ref={cellBox}>
              {Array.from({ length: cells }, (_, i) => (
                <i key={i} />
              ))}
            </div>
            {cap > 200n && <span className="mono muted cr-more">+{(cap - 200n).toString()} more tokens</span>}
            <ul className="cr-outcomes">
              <li>
                <Icon name="check" size={14} />
                <span>
                  Settles on time · <b>{err ? '—' : fmt(reserve)}</b> back to you
                </span>
              </li>
              <li className="late">
                <Icon name="x" size={14} />
                <span>Misses the deadline · paid to covered holders, Yes and No</span>
              </li>
            </ul>
            <Suspense fallback={<span className="sk" style={{ height: 48, borderRadius: 999 }} />}>
              <CreateAmm cap={err ? 0n : cap} rate={err ? 0n : rateBase} deadlineIn={DEADLINES[dl].s} asset={asset} strike={strike} />
            </Suspense>
          </section>

          {/* -------- trader preview -------- */}
          <section className="pf-card cr-preview">
            <div className="lb-fh">
              <b>What traders see</b>
              <span className="muted">preview</span>
            </div>
            <div className="cr-pv">
              <span className="tag seal">
                <span className="dot" />
                Guarantee active
              </span>
              <b className="cr-pv-q">{q}</b>
              <div className="md-promise seal">
                <span className="dot" />
                <span>
                  If there is no result in <b>{DEADLINES[dl].k}</b>, every covered token gets <b>+{err ? '—' : fmt(rateBase)}</b>,
                  Yes or No.
                </span>
              </div>
              <span className="mono muted">
                Deadline in {clock(DEADLINES[dl].s)} · {err ? '—' : fmt(reserve)} locked
              </span>
              <div className="bl-btns">
                <span className="bl-yes">Yes · 50¢</span>
                <span className="bl-no">No · 50¢</span>
              </div>
              <span className="muted cr-pv-foot">Opening price on the Predict pm-AMM; trading moves it along the curve.</span>
            </div>
          </section>
        </div>

        {/* -------- reserves + record -------- */}
        <div className="cr-grid two">
          {dw.address ? (
            <Suspense fallback={null}>
              <DevnetReserves />
            </Suspense>
          ) : (
            <>
              <section className="pf-card">
                <div className="lb-fh">
                  <b>Your reserves</b>
                  <span className="muted">
                    <b className="seal-text num">{fmt(locked)}</b> locked
                  </span>
                </div>
                {role !== 'creator' && (
                  <div className="cr-note">
                    <span>Showing the demo creator wallet. Switch to it to withdraw or release.</span>
                    <button className="lb-mini" onClick={() => setRole('creator')}>
                      Switch
                    </button>
                  </div>
                )}
                {mine.map((m) => {
                  const g = m.guarantee!
                  const pct = Number((g.issued * 100n) / g.cap)
                  return (
                    <Link key={m.id} to={`/markets/${m.id}`} className="cr-row">
                      <span className="cr-row-main">
                        <b>{m.question}</b>
                        <span className="cr-row-meta">
                          <GuaranteeTag status={g.status} missed={m.status !== 'FINALIZED' && now >= m.deadline} />
                          <span className="mono muted">deadline {relTime(m.deadline, now)}</span>
                        </span>
                      </span>
                      <span className="cr-row-cap">
                        <span className="lb-bar">
                          <i style={{ width: `${pct}%` }} />
                        </span>
                        <span className="mono muted">
                          {g.issued.toString()}/{g.cap.toString()}
                        </span>
                      </span>
                      <span className="num seal-text cr-row-res">{fmt(g.reserve)}</span>
                      <Icon name="chevronRight" className="cr-row-go" />
                    </Link>
                  )
                })}
              </section>

              <section className="pf-card">
                <div className="lb-fh">
                  <b>Your record</b>
                  <Link to="/leaderboard" className="muted pf-link">
                    Leaderboard
                  </Link>
                </div>
                <dl className="pf-rec tiles">
                  <div>
                    <dt>Reserves posted</dt>
                    <dd className="num">{mine.length}</dd>
                  </div>
                  <div>
                    <dt>Settled on time</dt>
                    <dd className="num ok-text">{released}</dd>
                  </div>
                  <div>
                    <dt>Missed deadlines</dt>
                    <dd className="num late-text">{triggered}</dd>
                  </div>
                  <div>
                    <dt>Paid to holders</dt>
                    <dd className="num">{fmt(paid)}</dd>
                  </div>
                </dl>
              </section>
            </>
          )}
        </div>

        <div className="cr-blink">
          <Suspense fallback={null}>
            <DevnetBlinkMaker />
          </Suspense>
        </div>
      </div>
    </main>
  )
}
