import { lazy, Suspense, useLayoutEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useClient } from '../lib/store'
import { MarketCard } from '../components/MarketCard'
import { Featured } from '../components/Featured'
import { CreatorRow } from '../components/CreatorRow'
import { useNow, useReveal } from '../components/ui'
import { Flip, gsap, reducedMotion } from '../lib/motion'

const DevnetMarkets = lazy(() => import('../devnet/DevnetMarkets'))
const AmmMarkets = lazy(() => import('../devnet/AmmMarkets'))

const FILTERS = ['All', 'Protected', 'Open', 'Settled'] as const
type F = (typeof FILTERS)[number]

export function Markets() {
  const c = useClient()
  const now = useNow()
  const [params, setParams] = useSearchParams()
  const f: F = (FILTERS as readonly string[]).includes(params.get('f') ?? '') ? (params.get('f') as F) : 'All'
  const flipState = useRef<Flip.FlipState | null>(null)
  const setF = (x: F) => {
    if (!reducedMotion()) flipState.current = Flip.getState('.mk-slot')
    const next = new URLSearchParams(params)
    if (x === 'All') next.delete('f')
    else next.set('f', x)
    setParams(next)
  }
  const ref = useReveal<HTMLDivElement>()
  const track = useRef<HTMLDivElement>(null)
  const go = (d: number) => track.current?.scrollBy({ left: d * track.current.clientWidth * 0.8, behavior: 'smooth' })
  useLayoutEffect(() => {
    const st = flipState.current
    if (!st) return
    flipState.current = null
    Flip.from(st, {
      targets: '.mk-slot',
      duration: 0.6,
      ease: 'expo.out',
      stagger: 0.03,
      onEnter: (els) => gsap.fromTo(els, { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.04 }),
    })
  }, [f])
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
        <Suspense fallback={<p className="muted">Reading devnet…</p>}>
          <AmmMarkets />
        </Suspense>
        <div className="mk-head mk-demo-head">
          <div>
            <h2>Demo market</h2>
            <span className="muted">Simulated price feed and wallet: try the cover mechanics without devnet</span>
          </div>
        </div>
        <Featured />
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
            <div key={m.id} className="mk-slot" data-flip-id={m.id}>
              <MarketCard m={m} now={now} />
            </div>
          ))}
        </div>
        <p className="disclose muted">
          Demo markets above are simulated. Expired and finalized ones use past deadlines so both paths can be shown.
        </p>
        <Suspense fallback={null}>
          <DevnetMarkets />
        </Suspense>
      </div>
    </main>
  )
}
