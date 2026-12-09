import { Link } from 'react-router-dom'
import { Mark } from '../components/CreatorRow'
import { explorer } from '../lib/chain'
import { short } from '../lib/store'
import { fmtTest } from '../lib/wallet'
import { useChainMarkets } from './hooks'
import { useAmmMarkets } from './ammHooks'

type Row = {
  creator: string
  markets: number
  onTime: number
  missed: number
  open: number
  posted: bigint
  paid: bigint
  /** Link to the creator's newest market (pm-AMM or complete-set). */
  latest: string
}

/** Creators ranked from the program's own accounts: deadlines met (finalized) versus missed
 *  (expired, or past the deadline unsettled), reserves posted and paid out to holders. */
export default function DevnetBoard() {
  const s = useChainMarkets()
  const a = useAmmMarkets()
  if (s.state === 'loading' || a.state === 'loading')
    return (
      <section className="lb-field dvb" aria-busy>
        <div className="lb-fh">
          <b>Live on devnet</b>
          <span className="muted">reading the program…</span>
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="lb-row">
            <span className="sk" style={{ height: 40, gridColumn: '1 / -1' }} />
          </div>
        ))}
      </section>
    )
  if (s.state === 'error' && a.state === 'error') return null

  const by = new Map<string, Row>()
  const blank = (creator: string, latest: string): Row => ({ creator, markets: 0, onTime: 0, missed: 0, open: 0, posted: 0n, paid: 0n, latest })
  const now = a.state === 'ok' ? a.now : Math.floor(Date.now() / 1000)
  // pm-AMM markets first: they are newest, so they set each creator's "View" link
  for (const m of a.state === 'ok' ? a.markets : []) {
    const r = by.get(m.creator) ?? blank(m.creator, `/amm/${m.address}`)
    r.markets++
    r.posted += m.fundedReserve
    r.paid += m.totalClaimed
    if (m.status === 'finalized') r.onTime++
    else if (m.status === 'expired' || now >= m.deadline) r.missed++
    else r.open++
    by.set(m.creator, r)
  }
  for (const m of s.state === 'ok' ? s.markets : []) {
    const r = by.get(m.creator) ?? {
      creator: m.creator,
      markets: 0,
      onTime: 0,
      missed: 0,
      open: 0,
      posted: 0n,
      paid: 0n,
      latest: `/devnet/${m.address}`,
    }
    r.markets++
    r.posted += m.fundedReserve
    r.paid += m.totalClaimed
    if (m.phase === 'FINALIZED') r.onTime++
    else if (m.phase === 'EXPIRED' || m.phase === 'EXPIRABLE') r.missed++
    else r.open++
    by.set(m.creator, r)
  }
  const rate = (r: Row) => (r.onTime + r.missed ? r.onTime / (r.onTime + r.missed) : -1)
  const rows = [...by.values()].sort((a, b) => rate(b) - rate(a) || b.markets - a.markets)
  const closed = rows.reduce((n, r) => n + r.onTime + r.missed, 0)
  const total = rows.reduce((n, r) => n + r.markets, 0)

  return (
    <section className="lb-field dvb">
      <div className="lb-fh">
        <b>Live on devnet</b>
        <span className="muted">
          {rows.length} creator{rows.length === 1 ? '' : 's'} · {total} markets · {closed} deadlines closed ·
          read from the program
        </span>
      </div>
      {rows.length === 0 && (
        <p className="muted dvb-empty">No markets on devnet yet. Create one from the Creators page.</p>
      )}
      {rows.map((r, i) => {
        const pct = rate(r)
        return (
          <div key={r.creator} className="lb-row">
            <span className="lb-n">{i + 1}</span>
            <span className="lb-av sm">
              <Mark seed={r.creator} />
            </span>
            <span className="lb-who">
              <a href={explorer(r.creator)} target="_blank" rel="noreferrer" className="mono">
                <b>{short(r.creator, 5)}</b>
              </a>
              <span>
                <i className="lb-bar">
                  <i style={{ width: `${Math.max(0, pct) * 100}%` }} />
                </i>
                <span className="mono muted">
                  {r.onTime} on time · {r.missed} missed{r.open ? ` · ${r.open} live` : ''} · {fmtTest(r.posted)} posted
                  · {fmtTest(r.paid)} paid late
                </span>
              </span>
            </span>
            <span className={`num lb-v ${pct < 0 ? 'muted' : pct >= 0.9 ? 'ok-text' : 'late-text'}`}>
              {pct < 0 ? '—' : `${Math.round(pct * 100)}%`}
            </span>
            <Link to={r.latest} className="lb-mini">
              View
            </Link>
          </div>
        )
      })}
    </section>
  )
}
