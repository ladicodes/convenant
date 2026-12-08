import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Market } from '../lib/types'
import { clock, relTime, useClient } from '../lib/store'
import { fmt } from '../lib/units'
import { useNow } from './ui'
import { Ticket } from './Ticket'
import { TVChart, makeCandles } from './TVChart'


const strikeNum = (m: Market) => Number(m.strike.replace(/[^\d.]/g, ''))
const asset = (m: Market) => m.question.split(' ')[0]

/** Featured protected market: live (simulated) price, strike line, deadline, YES/NO. */
export function Featured() {
  const c = useClient()
  const now = useNow()
  const live = c.markets().filter((m) => m.guarantee && m.status === 'OPEN')
  const [id, setId] = useState(live[0]?.id)
  const m = live.find((x) => x.id === id) ?? live[0]
  // built once per market so zoom and pan survive the live ticks
  const candles = useMemo(
    () => (m ? makeCandles(m.id, strikeNum(m), Math.floor(Date.now() / 60000) * 60) : []),
    [m?.id], // eslint-disable-line react-hooks/exhaustive-deps
  )
  if (!m) return null

  const g = m.guarantee!
  const strike = strikeNum(m)
  // newest candle's close moves with the clock
  const lastClose = candles[candles.length - 1].close
  const tickPrice = lastClose + Math.sin(now / 3) * strike * 0.0012
  const price = tickPrice
  const above = price >= strike
  const [whole, cents] = price.toFixed(2).split('.')
  const left = m.deadline - now

  return (
    <section className="ft">
      <div className="ft-main">
        <div className="ft-top">
          <div className="ft-chips" role="tablist" aria-label="Protected markets">
            {live.map((x) => (
              <button key={x.id} role="tab" aria-selected={x.id === m.id} onClick={() => setId(x.id)}>
                {asset(x)} &gt; {x.strike.replace(/\.00$/, '')}
              </button>
            ))}
          </div>
          <span className="ft-dl">
            <i className="live-dot" />
            Deadline in <b className="num">{clock(left)}</b>
          </span>
        </div>

        <div className="ft-price">
          <span className="ft-asset">{asset(m)} · simulated feed</span>
          <span className="num ft-big">
            ${Number(whole).toLocaleString('en-US')}.
            <span className={above ? 'ok-text' : 'late-text'}>{cents}</span>
          </span>
          <span className={`ft-vs mono ${above ? 'ok-text' : 'late-text'}`}>
            {above ? 'above' : 'below'} strike {m.strike}
          </span>
        </div>

        <TVChart
          symbol={`${asset(m)}-USD`}
          candles={candles}
          live={tickPrice}
          strike={strike}
          cutoff={m.cutoff}
          deadline={m.deadline}
          rate={fmt(g.ratePerUnit)}
        />

      </div>

      <div className="ft-col">
        <Ticket m={m} milk />
        <Watch />
      </div>
    </section>
  )
}

/** Missed deadlines: markets past their deadline with no result. Each row can be triggered or claimed. */
function Watch() {
  const c = useClient()
  const now = useNow()
  const rows = c
    .markets()
    .filter((m) => m.guarantee && (m.guarantee.status === 'TRIGGERED' || (m.guarantee.status === 'ACTIVE' && m.status !== 'FINALIZED' && now >= m.deadline)))
  return (
    <aside className="pf-card wt">
      <div className="lb-fh">
        <b>Missed deadlines</b>
        <span className={`wt-n ${rows.length ? 'on' : ''}`}>{rows.length}</span>
      </div>
      <p className="wt-sub muted">Once a deadline passes with no result, anyone can trigger the payout.</p>
      {rows.length === 0 && <p className="muted wt-empty">Every deadline is on track.</p>}
      {rows.map((m) => {
        const g = m.guarantee!
        const paying = g.status === 'TRIGGERED'
        return (
          <Link key={m.id} to={`/markets/${m.id}`} className="wt-row">
            <span className="wt-main">
              <b>
                {asset(m)} &gt; {m.strike.replace(/\.00$/, '')}
              </b>
              <span className="muted">
                Due {relTime(m.deadline, now)} · {fmt(g.issued * g.ratePerUnit)} owed
              </span>
            </span>
            <span className={`wt-act ${paying ? 'paying' : ''}`}>{paying ? 'Claim' : 'Trigger'}</span>
          </Link>
        )
      })}
    </aside>
  )
}
