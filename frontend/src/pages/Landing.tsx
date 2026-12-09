import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { useClient } from '../lib/store'
import { fmt } from '../lib/units'
import { Compare } from '../components/Compare'
import { YourMove } from '../components/YourMove'
import { Features, Quote } from '../components/Features'
import { SecHead, useNow, useReveal } from '../components/ui'
import { clock } from '../lib/store'
import type { Market } from '../lib/types'
import { Icon } from '../components/Icon'
import { gsap, reducedMotion, useGSAP } from '../lib/motion'

const LivePromise = lazy(() => import('../devnet/LivePromise'))

export function Landing() {
  const c = useClient()
  const now = useNow()
  const ref = useReveal<HTMLDivElement>()
  // headline lines rise out of their masks; the card's progress track draws in after
  useGSAP(
    () => {
      if (reducedMotion()) return
      gsap
        .timeline({ delay: 0.15 })
        .from('.hx-h1 .ln > span', { yPercent: 110, duration: 1.1, stagger: 0.12 })
        .from('.hx-track i', { scaleX: 0, transformOrigin: 'left center', duration: 1.4, clearProps: 'transform' }, 0.5)
    },
    { scope: ref },
  )
  const bare = c.market('sol-240')!
  const covered = c.market('sol-240-c')!

  return (
    <main ref={ref}>
      {/* ---------- hero: one live promise ---------- */}
      <section className="hx">
        <div className="hx-copy">
          <span className="hx-chip reveal">
            <i className="live-dot" /> Live on Solana devnet
          </span>
          <h1 className="hx-h1">
            <span className="ln"><span>If the result is late,</span></span>
            <span className="ln"><span>you get paid.</span></span>
          </h1>
          <p className="reveal d2">
            Markets trade on the Predict pm-AMM. Their creators lock money behind the settlement deadline. Miss it, and
            every covered Yes or No token is paid a fixed amount from that reserve.
          </p>
          <div className="ctas reveal d3">
            <Link to="/markets" className="btn btn-primary">
              Browse markets <Icon name="arrowRight" className="arr" />
            </Link>
            <Link to="/verify" className="btn">
              Check a reserve
            </Link>
          </div>
        </div>

        <Suspense fallback={<Promise m={covered} now={now} />}>
          <LivePromise fallback={<Promise m={covered} now={now} />} />
        </Suspense>
      </section>

      {/* ---------- 01 choice ---------- */}
      <section className="sec choice">
        <div className="choice-grid">
          <SecHead idx="01" label="The choice" title={<>Same event. <span className="serif">One backs its deadline.</span></>}>
            Same question, same collateral model. The difference is a funded, on-chain commitment you can check before
            you enter. A protected market is not safer overall and does not guarantee returns.
          </SecHead>
          <div className="reveal d2">
            <Compare bare={bare} covered={covered} now={now} />
          </div>
        </div>
      </section>

      <Features />
      <Quote />
      <YourMove />
    </main>
  )
}

/** Hero card: the next covered deadline, ticking, and exactly what is owed if it is missed. */
function Promise({ m, now }: { m: Market; now: number }) {
  const g = m.guarantee!
  const span = m.deadline - (m.cutoff - 6 * 3600)
  const done = Math.min(1, Math.max(0, 1 - (m.deadline - now) / span))
  const cut = 1 - (m.deadline - m.cutoff) / span
  const left = Number(g.cap - g.issued)
  return (
    <Link to={`/markets/${m.id}`} className="hx-card milk reveal d2">
      <span className="hx-q">{m.question}</span>
      <span className="hx-k">Results due in</span>
      <b className="hx-clock num">{clock(m.deadline - now)}</b>
      <span className="hx-track" aria-hidden>
        <i style={{ width: `${done * 100}%` }} />
        <em style={{ left: `${cut * 100}%` }} />
      </span>
      <span className="hx-ticks muted">
        <span>Entry open</span>
        <span style={{ left: `${cut * 100}%` }}>Entry closes</span>
        <span>Deadline</span>
      </span>
      <dl className="hx-rows">
        <div>
          <dt>Locked by the creator</dt>
          <dd className="num">{fmt(g.reserve)}</dd>
        </div>
        <div>
          <dt>Paid per unit if late</dt>
          <dd className="num seal-text">+{fmt(g.ratePerUnit)}</dd>
        </div>
        <div>
          <dt>Covered spots left</dt>
          <dd className="num">
            {left} <span className="muted">of {g.cap.toString()}</span>
          </dd>
        </div>
      </dl>
      <span className="hx-sides">
        <span className="y">Yes 0.50</span>
        <span className="n">No 0.50</span>
      </span>
      <span className="hx-foot muted">No result when the clock hits zero? Anyone can trigger the payout.</span>
    </Link>
  )
}
