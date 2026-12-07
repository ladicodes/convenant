import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { clock, short } from '../lib/store'
import { PROGRAM_ID, TEST_MINT, explorer } from '../lib/chain'
import { bump, fmtTest, useDevWallet } from '../lib/wallet'
import { IX_NAME, send, tokenBalance, type Action, type ChainMarket, type ChainTx } from '../lib/devnet-core'
import { Icon } from '../components/Icon'
import { NotFound } from '../pages/NotFound'
import { useBalances, useChainMarkets, usePosition } from './hooks'
import { phaseLabel } from './phase'

const utc = (s: number) => new Date(s * 1000).toUTCString().slice(5, 25) + ' UTC'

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

  if (s.state === 'loading') return <main className="page mk-wrap dv-page muted">Reading devnet…</main>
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

  return (
    <main className="page dv-page">
      <div className="mk-wrap">
        <Link to="/markets" className="md-back">
          <Icon name="chevronLeft" size={14} /> Markets
        </Link>
        <div className="dv-meta">
          <span className="mc-asset">{m.asset[0]}</span>
          <span className="muted">Devnet · market #{m.marketId.toString()}</span>
          <span className={`dv-ph ${ph.tone}`}>{ph.text}</span>
        </div>
        <h1 className="dv-h1">{m.question}</h1>

        <div className="dv-layout">
          <div className="dv-left">
            <section className="pf-card">
              <div className="lb-fh">
                <b>The promise</b>
                <a className="lb-mini" href={explorer(m.address)} target="_blank" rel="noreferrer">
                  Market account <Icon name="arrowUpRight" size={12} />
                </a>
              </div>
              <p className="dv-lede">
                One set costs <b className="num">{fmtTest(m.costPerSet)}</b> and holds 1 Yes and 1 No. If the market
                settles on time, the winning side pays {fmtTest(m.costPerSet)} per unit. If nobody settles it by the
                deadline, every set gets its {fmtTest(m.costPerSet)} back plus{' '}
                <b className="seal-text num">{fmtTest(2n * m.benefitPerUnit)}</b> from the creator’s reserve.
              </p>
              <dl className="dv-facts">
                <div>
                  <dt>Entry closes</dt>
                  <dd>{m.cutoff > now ? `in ${clock(m.cutoff - now)}` : utc(m.cutoff)}</dd>
                </div>
                <div>
                  <dt>Price is read</dt>
                  <dd>
                    {utc(m.observationStart)} – {new Date(m.observationEnd * 1000).toUTCString().slice(17, 22)}
                  </dd>
                </div>
                <div>
                  <dt>Results due</dt>
                  <dd className={m.deadline <= now && m.phase !== 'FINALIZED' ? 'late-text' : ''}>
                    {m.deadline > now ? `in ${clock(m.deadline - now)}` : utc(m.deadline)}
                  </dd>
                </div>
                <div>
                  <dt>Sets taken</dt>
                  <dd className="num">
                    {m.issuedSets.toString()} of {m.maxSets.toString()}
                  </dd>
                </div>
                <div>
                  <dt>Reserve funded</dt>
                  <dd className="num">
                    {fmtTest(m.fundedReserve)} <span className="muted">needs {fmtTest(m.requiredReserve)}</span>
                  </dd>
                </div>
                <div>
                  <dt>Paid to holders</dt>
                  <dd className="num">{fmtTest(m.totalClaimed)}</dd>
                </div>
                <div>
                  <dt>Returned to creator</dt>
                  <dd className="num">{fmtTest(m.releasedAmount)}</dd>
                </div>
                {m.settlementPrice !== null && (
                  <div>
                    <dt>Settled at</dt>
                    <dd className="num">${m.settlementPrice.toFixed(2)}</dd>
                  </div>
                )}
              </dl>
            </section>

            <section className="pf-card">
              <div className="lb-fh">
                <b>Accounts</b>
                <span className="muted">all on devnet</span>
              </div>
              <ul className="dv-accts">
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
                    <span>{k}</span>
                    {v && <b className="num">{v}</b>}
                    <a href={explorer(a)} target="_blank" rel="noreferrer" className="mono">
                      {short(a, 5)} <Icon name="arrowUpRight" size={11} />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <aside className="dv-right">
            <section className="pf-card dv-act">
              <div className="lb-fh">
                <b>Your wallet</b>
                {w.address ? (
                  <a className="mono muted" href={explorer(w.address)} target="_blank" rel="noreferrer">
                    {w.name} · {short(w.address, 4)}
                  </a>
                ) : (
                  <span className="muted">not connected</span>
                )}
              </div>

              {!w.address ? (
                <p className="muted dv-note">
                  Sign in with a Solana wallet set to devnet to act on this market. Use the Sign in button at the top.
                </p>
              ) : (
                <>
                  <dl className="dv-facts compact">
                    <div>
                      <dt>TEST balance</dt>
                      <dd className="num">{bal ? fmtTest(bal.test) : '…'}</dd>
                    </div>
                    <div>
                      <dt>SOL for fees</dt>
                      <dd className={`num ${bal && bal.sol < 0.01 ? 'late-text' : ''}`}>{bal ? bal.sol.toFixed(3) : '…'}</dd>
                    </div>
                    <div>
                      <dt>Your sets</dt>
                      <dd className="num">{pos ? (units / 2n).toString() : pos === null ? '0' : '…'}</dd>
                    </div>
                    {pos && (
                      <div>
                        <dt>Refunded · compensation</dt>
                        <dd className="num">
                          {pos.redeemed ? fmtTest(pos.redeemedAmount) : '—'} ·{' '}
                          {pos.claimed ? fmtTest(pos.compensation) : '—'}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {bal && bal.sol < 0.01 && (
                    <p className="dv-warn">
                      You need a little devnet SOL for fees.{' '}
                      <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">
                        Get some from the faucet
                      </a>
                      .
                    </p>
                  )}
                  {bal && bal.test === 0n && m.phase === 'OPEN' && (
                    <p className="dv-warn">
                      This wallet has no TEST tokens. Only the deployer can mint them, so ask them to send some to{' '}
                      <span className="mono">{short(w.address, 4)}</span>.
                    </p>
                  )}
                </>
              )}

              <div className="dv-actions">
                {m.phase === 'OPEN' && (
                  <>
                    <label className="dv-qty">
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
                    </label>
                    <p className="muted dv-note">
                      You pay {fmtTest(cost)}. You hold {qty} Yes + {qty} No. If late: {fmtTest(cost)} back plus{' '}
                      <span className="seal-text">{fmtTest(BigInt(qty) * 2n * m.benefitPerUnit)}</span>.
                    </p>
                    <Btn a="acquire" q={BigInt(qty)} label={`Buy ${qty} set${qty > 1 ? 's' : ''} · ${fmtTest(cost)}`} kind="go" />
                  </>
                )}
                {m.phase === 'LOCKED' && (
                  <p className="muted dv-note">
                    Entry is closed. The result is posted from Pyth by an operator. If nobody posts it by the deadline,
                    anyone can expire the market here.
                  </p>
                )}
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
                    {pos && !pos.claimed && <Btn a="claim" label={`Claim compensation · ${fmtTest(units * m.benefitPerUnit)}`} kind="seal" />}
                    {pos && pos.redeemed && pos.claimed && <p className="ok-text dv-note">You have been paid in full.</p>}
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
            <p className="muted dv-foot">
              Instructions: {Object.values(IX_NAME).join(', ')}. Settling on time (finalize) needs a Pyth API key, so it
              runs from the operator CLI, not the browser.
            </p>
          </aside>
        </div>
      </div>
    </main>
  )
}

export type { ChainMarket }
