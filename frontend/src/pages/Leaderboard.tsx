import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { CREATORS, Mark } from '../components/CreatorRow'
import { useClient } from '../lib/store'
import { fmt } from '../lib/units'

const DevnetBoard = lazy(() => import('../devnet/DevnetBoard'))

/** Simulated keepers: wallets that triggered payouts after missed deadlines. */
const KEEPERS = [
  { handle: 'nightkeeper', seed: 'Nk2Pq4', triggers: 31, first: 24, unlocked: 412 },
  { handle: 'zero.slot', seed: 'Zs9Wm1', triggers: 26, first: 22, unlocked: 380 },
  { handle: 'crankr', seed: 'Ck7Bd3', triggers: 19, first: 11, unlocked: 244 },
  { handle: 'latewatch', seed: 'Lw5Yh8', triggers: 14, first: 9, unlocked: 190 },
  { handle: 'pingpay', seed: 'Pp1Xr6', triggers: 11, first: 6, unlocked: 132 },
  { handle: 'deadman', seed: 'Dm4Kt2', triggers: 8, first: 5, unlocked: 96 },
  { handle: 'tickbot', seed: 'Tb8Ls0', triggers: 5, first: 2, unlocked: 60 },
]

/** Simulated traders: positions taken in protected markets and late payouts received. */
const TRADERS = [
  { handle: 'yesman', seed: 'Ym4Qa1', positions: 142, covered: 1240, received: 38 },
  { handle: 'hedgehog', seed: 'Hh7Wz3', positions: 118, covered: 980, received: 52 },
  { handle: 'nosayer', seed: 'Ns2Kp9', positions: 97, covered: 860, received: 21 },
  { handle: 'tapeworm', seed: 'Tw5Rb6', positions: 81, covered: 640, received: 30 },
  { handle: 'coinflip', seed: 'Cf1Ld8', positions: 64, covered: 520, received: 12 },
  { handle: 'slowpoke', seed: 'Sp6Gh2', positions: 52, covered: 410, received: 44 },
  { handle: 'basispt', seed: 'Bp3Mx5', positions: 37, covered: 300, received: 6 },
]

/** Simulated reserves: the biggest deadline guarantees ever posted. */
const RESERVES = [
  { handle: 'deadline.dao', seed: 'Rs1', q: 'ETH above $5k by Jan 1?', reserve: 500, units: 5000, outcome: 'on time' },
  { handle: 'orbitmkts', seed: 'Rs2', q: 'SOL ETF approved by Mar?', reserve: 400, units: 2000, outcome: 'missed' },
  { handle: 'solcourt', seed: 'Rs3', q: 'SOL above $300 on Dec 31?', reserve: 300, units: 3000, outcome: 'open' },
  { handle: 'slotcaller', seed: 'Rs4', q: 'BTC above $120k on Dec 20?', reserve: 250, units: 2500, outcome: 'on time' },
  { handle: 'pythwatch', seed: 'Rs5', q: 'JUP above $2 by Feb?', reserve: 200, units: 1000, outcome: 'open' },
  { handle: 'brasscall', seed: 'Rs6', q: 'BONK flips WIF by Jan?', reserve: 150, units: 1500, outcome: 'missed' },
  { handle: 'mintmarkets', seed: 'Rs7', q: 'ETH/BTC above 0.04 on Jan 5?', reserve: 120, units: 1200, outcome: 'on time' },
]

type Tab = 'creators' | 'keepers' | 'traders' | 'reserves'

const TABS: [Tab, string][] = [
  ['creators', 'Creators'],
  ['traders', 'Traders'],
  ['keepers', 'Keepers'],
  ['reserves', 'Biggest reserves'],
]

const META: Record<Tab, { rank: string; cta: string; color: string }> = {
  creators: { rank: 'Ranked by on-time rate', cta: 'See their markets', color: 'ok-text' },
  traders: { rank: 'Ranked by positions covered', cta: 'See markets', color: 'seal-text' },
  keepers: { rank: 'Ranked by payouts triggered', cta: 'Watch deadlines', color: 'seal-text' },
  reserves: { rank: 'Ranked by reserve size', cta: 'See markets', color: 'seal-text' },
}

type Row = { handle: string; seed: string; main: string; sub: string; pct: number; badge: string }

export function Leaderboard() {
  const c = useClient()
  const [tab, setTab] = useState<Tab>('creators')

  const rows: Row[] =
    tab === 'creators'
      ? [...CREATORS]
          .sort((a, b) => b.onTime / b.total - a.onTime / a.total || b.total - a.total)
          .map((x) => ({
            handle: x.handle,
            seed: x.seed,
            main: `${Math.round((x.onTime / x.total) * 100)}%`,
            sub: `${x.onTime} of ${x.total} on time`,
            pct: x.onTime / x.total,
            badge: x.paid ? `paid ${x.paid.toFixed(2)} late` : 'never late',
          }))
      : tab === 'keepers'
        ? KEEPERS.map((x) => ({
            handle: x.handle,
            seed: x.seed,
            main: `${x.triggers}`,
            sub: `payouts triggered · ${x.first} first`,
            pct: x.first / x.triggers,
            badge: `unlocked ${x.unlocked.toFixed(2)}`,
          }))
        : tab === 'traders'
          ? TRADERS.map((x) => ({
              handle: x.handle,
              seed: x.seed,
              main: `${x.positions}`,
              sub: `positions · ${x.covered} units covered`,
              pct: x.positions / TRADERS[0].positions,
              badge: `got ${x.received.toFixed(2)} when late`,
            }))
          : RESERVES.map((x) => ({
              handle: x.handle,
              seed: x.seed,
              main: x.reserve.toFixed(2),
              sub: `${x.q} · ${x.units} units`,
              pct: x.reserve / RESERVES[0].reserve,
              badge: x.outcome,
            }))

  const covered = c.markets().filter((m) => m.guarantee)
  const locked = covered.reduce((s, m) => (m.guarantee!.status === 'RELEASED' ? s : s + m.guarantee!.reserve - m.guarantee!.claimed), 0n)
  const claimed = covered.reduce((s, m) => s + m.guarantee!.claimed, 0n)
  const totalOn = CREATORS.reduce((s, x) => s + x.onTime, 0)
  const total = CREATORS.reduce((s, x) => s + x.total, 0)

  const top = rows.slice(0, 3)
  const rest = rows.slice(3)

  return (
    <main className="page lb">
      <div className="mk-wrap">
        <div className="lb-top">
          <div className="ft-chips" role="tablist" aria-label="Leaderboard">
            {TABS.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </div>
          <span className="muted lb-count">
            {
              {
                creators: `${CREATORS.length} creators · ${total} deadlines closed`,
                keepers: `${KEEPERS.length} keepers · ${KEEPERS.reduce((s, k) => s + k.triggers, 0)} payouts triggered`,
                traders: `${TRADERS.length} traders · ${TRADERS.reduce((s, k) => s + k.positions, 0)} positions`,
                reserves: `${RESERVES.length} reserves · ${RESERVES.reduce((s, k) => s + k.reserve, 0).toFixed(2)} posted`,
              }[tab]
            }{' '}
            · simulated
          </span>
        </div>

        {tab === 'creators' && (
          <Suspense fallback={null}>
            <DevnetBoard />
          </Suspense>
        )}

        <div className="lb-podium">
          {top.map((r, i) => (
            <article key={r.handle} className={`lb-p milk ${i === 0 ? 'first' : ''}`}>
              <div className="lb-p-top">
                <span className="lb-rank">{i + 1}</span>
                <span className="lb-badge">{r.badge}</span>
              </div>
              <div className="lb-av">
                <Mark seed={r.seed} />
              </div>
              <b className="lb-name">@{r.handle}</b>
              <span className={`lb-main num ${META[tab].color}`}>{r.main}</span>
              <span className="muted lb-sub">{r.sub}</span>
              <Link to="/markets?f=Protected" className={`lb-btn ${i === 0 ? 'solid' : ''}`}>
                {META[tab].cta}
              </Link>
            </article>
          ))}
        </div>

        <div className="lb-grid">
          <section className="lb-field">
            <div className="lb-fh">
              <b>The field</b>
              <span className="muted">{META[tab].rank}</span>
            </div>
            {rest.map((r, i) => (
              <div key={r.handle} className="lb-row">
                <span className="lb-n">{i + 4}</span>
                <span className="lb-av sm">
                  <Mark seed={r.seed} />
                </span>
                <span className="lb-who">
                  <b>@{r.handle}</b>
                  <span>
                    <i className="lb-bar">
                      <i style={{ width: `${Math.round(r.pct * 100)}%` }} />
                    </i>
                    <span className="mono muted">{r.sub}</span>
                  </span>
                </span>
                <span className={`num lb-v ${META[tab].color}`}>{r.main}</span>
                <Link to="/markets?f=Protected" className="lb-mini">
                  View
                </Link>
              </div>
            ))}
          </section>

          <aside className="lb-health">
            <div className="lb-fh">
              <b>Reserve health</b>
              <span className="muted">live from the program</span>
            </div>
            <dl className="tiles">
              <div>
                <dt>Locked in reserves</dt>
                <dd className="num seal-text">{fmt(locked)}</dd>
              </div>
              <div>
                <dt>Paid to holders</dt>
                <dd className="num ok-text">{fmt(claimed)}</dd>
              </div>
              <div>
                <dt>Deadlines met</dt>
                <dd className="num">{Math.round((totalOn / total) * 100)}%</dd>
              </div>
            </dl>
            <p className="muted">
              Every reserve is a program account. Check any of them without trusting this site.
            </p>
            <Link to="/verify" className="lb-btn wide">
              Verify a reserve
            </Link>
          </aside>
        </div>
      </div>
    </main>
  )
}
