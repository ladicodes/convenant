import { lazy, Suspense, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useClient } from '../lib/store'
import { MarketCard } from '../components/MarketCard'
import { Featured } from '../components/Featured'
import { CreatorRow } from '../components/CreatorRow'
import { useNow, useReveal } from '../components/ui'

const DevnetMarkets = lazy(() => import('../devnet/DevnetMarkets'))

const FILTERS = ['All', 'Protected', 'Open', 'Settled'] as const
type F = (typeof FILTERS)[number]

export function Markets() {
  const c = useClient()
  const now = useNow()
  const [params, setParams] = useSearchParams()
  const f: F = (FILTERS as readonly string[]).includes(params.get('f') ?? '') ? (params.get('f') as F) : 'All'
  const setF = (x: F) => {
    const next = new URLSearchParams(params)
    if (x === 'All') next.delete('f')
    else next.set('f', x)
    setParams(next)
  }
  const ref = useReveal<HTMLDivElement>()
  const track = useRef<HTMLDivElement>(null)
  const go = (d: number) => track.current?.scrollBy({ left: d * track.current.clientWidth * 0.8, behavior: 'smooth' })
  const list = c.markets().filter((m) =>
    f === 'All'
      ? true
      : f === 'Protected'
        ? !!m.guarantee
        : f === 'Open'
          ? m.status === 'OPEN'
          : m.status !== 'OPEN',
  )
  return (
    <main ref={ref} className="page mk-page">
      <div className="mk-wrap">
        <Featured />
        <Suspense fallback={<p className="muted">Reading devnet…</p>}>
          <DevnetMarkets />
        </Suspense>
        <CreatorRow />

        <div className="mk-head">
          <div>
            <h2>All markets</h2>
            <span className="muted">Every deadline, and what backs it</span>
          </div>
          <div className="crow-nav">
            <div className="seg" role="group" aria-label="Filter markets">
              {FILTERS.map((x) => (
                <button key={x} aria-pressed={f === x} onClick={() => setF(x)}>
                  {x}
                </button>
              ))}
            </div>
            <button onClick={() => go(-1)} aria-label="Previous markets">
              <Icon name="chevronLeft" />
            </button>
            <button onClick={() => go(1)} aria-label="Next markets">
              <Icon name="chevronRight" />
            </button>
          </div>
        </div>
        <div className="crow-track mk-row" ref={track}>
          {list.map((m) => (
            <div key={m.id} className="mk-slot">
              <MarketCard m={m} now={now} />
            </div>
          ))}
        </div>
        <p className="disclose muted">
          Markets above are pre-created for the demo. Expired and finalized markets use past deadlines so both paths can be
          shown live.
        </p>
      </div>
    </main>
  )
}
