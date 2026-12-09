import { useEffect, useState } from 'react'
import { explorer } from '../lib/chain'
import { loadAmmTrades, type AmmMarket, type AmmTrade } from '../lib/amm-core'
import { Icon } from '../components/Icon'

const W = 640
const H = 160
const hhmm = (s: number) => new Date(s * 1000).toUTCString().slice(17, 22)

/**
 * Yes price on the pm-AMM over time, from the market's own swaps (fill price, fee included),
 * ending at the live curve price, or at 100¢/0¢ once resolved. Lists the latest fills.
 */
export function AmmPrice({ m, now, tick }: { m: AmmMarket; now: number; tick: number }) {
  const [trades, setTrades] = useState<AmmTrade[] | null>(null)
  useEffect(() => {
    let alive = true
    // after the page's own reads (market, balances, quote), so it never delays them
    const t = window.setTimeout(() => {
      loadAmmTrades(m)
        .then((r) => alive && setTrades(r))
        .catch(() => alive && setTrades((p) => p ?? []))
    }, 2500)
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [m.address, tick]) // eslint-disable-line react-hooks/exhaustive-deps

  const pts: { t: number; p: number }[] = (trades ?? []).map((x) => ({ t: x.t, p: x.yesPrice }))
  if (m.yesPrice !== null) pts.push({ t: Math.min(now, m.ammResolved && m.settledAt ? m.settledAt : now), p: m.yesPrice })
  const t0 = pts[0]?.t ?? now
  const t1 = Math.max(t0 + 60, pts.at(-1)?.t ?? now)
  const x = (t: number) => ((t - t0) / (t1 - t0)) * W
  const y = (p: number) => H - p * H
  const d = pts.map((q, i) => `${i ? 'L' : 'M'}${x(q.t).toFixed(1)},${y(q.p).toFixed(1)}`).join(' ')

  return (
    <section className="pf-card dv-panel">
      <div className="lb-fh">
        <b>Yes price on the pm-AMM</b>
        <span className="muted">{trades === null ? 'reading swaps…' : `${trades.length} swap${trades.length === 1 ? '' : 's'}`}</span>
      </div>
      {pts.length > 1 ? (
        <svg className="amp-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Yes price over time">
          <line x1="0" x2={W} y1={y(0.5)} y2={y(0.5)} className="amp-mid" />
          <path d={d} className="amp-line" vectorEffect="non-scaling-stroke" />
          {pts.map((q, i) => (
            <circle key={i} cx={x(q.t)} cy={y(q.p)} r="3" className="amp-dot" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      ) : (
        <p className="muted dv-note">{trades === null ? ' ' : 'No swaps yet. The first trade moves the price along the curve.'}</p>
      )}
      {pts.length > 1 && (
        <div className="amp-axis muted mono">
          <span>{hhmm(t0)} UTC</span>
          <span>50¢ line</span>
          <span>{hhmm(t1)} UTC</span>
        </div>
      )}
      {trades && trades.length > 0 && (
        <ul className="dv-log amp-fills">
          {trades
            .slice(-5)
            .reverse()
            .map((f) => (
              <li key={f.sig} className={f.side === 'yes' ? 'ok' : 'late'}>
                <span className="mono">
                  {hhmm(f.t)} · {f.buy ? 'buy' : 'sell'} {f.tokens.toFixed(2)} {f.side === 'yes' ? 'Yes' : 'No'}
                </span>
                <span className="num">{Math.round((f.side === 'yes' ? f.yesPrice : 1 - f.yesPrice) * 100)}¢</span>
                <a href={explorer(f.sig, 'tx')} target="_blank" rel="noreferrer">
                  Explorer <Icon name="arrowUpRight" size={11} />
                </a>
              </li>
            ))}
        </ul>
      )}
    </section>
  )
}
