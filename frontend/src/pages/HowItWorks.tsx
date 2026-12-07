import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useClient } from '../lib/store'
import { fmt } from '../lib/units'
import { ScrollStory } from '../components/ScrollStory'
import { ScrollSplit } from '../components/ScrollSplit'
import { Corners, SecHead, useReveal } from '../components/ui'
import { Icon } from '../components/Icon'

export function HowItWorks() {
  const c = useClient()
  const ref = useReveal<HTMLDivElement>()
  const covered = c.market('sol-240-c')!
  const g = covered.guarantee!

  return (
    <main ref={ref}>
      <section className="how-head">
        <div className="wrap">
          <div className="eyebrow label reveal">
            <span className="idx">H</span>
            <span>·</span>
            <span>How it works</span>
          </div>
          <h1 className="reveal d1">
            One deadline. <span className="serif">Two ways it ends.</span>
          </h1>
          <p className="reveal d2">
            Scroll through a single protected market, from the funded reserve to the claim. Then see both outcomes side by
            side, the arithmetic, and the rules the program enforces.
          </p>
          <nav className="how-toc reveal d3" aria-label="On this page">
            <a href="#how">Lifecycle</a>
            <a href="#paths">Two outcomes</a>
            <a href="#example">Example</a>
            <a href="#rules">Rules</a>
            <a href="#scope">Scope</a>
            <a href="#faq">FAQ</a>
          </nav>
        </div>
      </section>

      <ScrollStory strike={covered.strike} reserve={fmt(g.reserve)} />
      <div id="paths" />
      <ScrollSplit />

      {/* ---------- 01 example ---------- */}
      <section className="sec" id="example">
        <div className="wrap">
          <SecHead idx="01" label="A complete example" title={<>The arithmetic <span className="serif">is the product.</span></>}>
            Reserve equals maximum eligible units times the benefit rate. The program checks it in integer base units and
            rejects underfunding, overflow and issuance above cap.
          </SecHead>
          <div className="math reveal d2">
            {[
              ['100', 'complete sets', 'funded with 100 test units of collateral'],
              ['× 2', 'positions per set', 'one YES and one NO each'],
              ['200', 'eligible units max', 'cap fixed before issuance'],
              ['× 0.10', 'benefit per unit', 'committed rate'],
              ['20', 'reserve deposited', 'separate vault, locked once issued'],
            ].map(([n, k, d], i) => (
              <div key={i} className={`math-cell framed ${i === 4 ? 'hl' : ''}`}>
                <Corners />
                <span className="label">0{i + 1}</span>
                <span className="num math-n">{n}</span>
                <b>{k}</b>
                <span className="muted">{d}</span>
              </div>
            ))}
          </div>
          <div className="math-out panel reveal d3">
            <span className="label">Trader holds</span>
            <span className="num">10 eligible units</span>
            <span className="muted">deadline missed</span>
            <span className="arr seal-text">→</span>
            <span className="num seal-text math-pay">claims 1.00 test unit</span>
            <span className="muted">plus the normal underlying refund</span>
          </div>
        </div>
      </section>

      {/* ---------- 02 enforced ---------- */}
      <section className="sec" id="rules">
        <div className="wrap">
          <SecHead idx="02" label="Enforced by the program" title={<>Not a policy. <span className="serif">A constraint.</span></>}>
            Every rule below rejects a real transaction. The demo shows the failures, not just the happy path.
          </SecHead>
          <ul className="spec reveal d2">
            {[
              ['Reserve locked', 'Creator cannot withdraw once protected positions exist.'],
              ['Terms committed', 'Mint, cap, rate, cutoff, feed and deadline fixed before issuance.'],
              ['Eligibility frozen', 'No new positions at cutoff. Records are owner-bound.'],
              ['No reversal', 'A late settlement cannot undo a trigger.'],
              ['One claim', 'Claim flag and SPL transfer update atomically.'],
              ['Independent', 'Benefit claim survives underlying redemption.'],
              ['Fails closed', 'Stale, unverified or out-of-window evidence is rejected.'],
              ['Direct', 'Holders claim from the program without the website or creator.'],
            ].map(([k, v], i) => (
              <li key={k}>
                <span className="num seal-text">{String(i + 1).padStart(2, '0')}</span>
                <b>{k}</b>
                <span className="muted">{v}</span>
              </li>
            ))}
          </ul>
          <div className="lifecycle reveal d3">
            <div>
              <span className="label">Market</span>
              <div className="lc-row">
                <span>OPEN</span>
                <i />
                <span>LOCKED</span>
                <i />
                <span className="ok">FINALIZED</span>
                <em>or</em>
                <span className="late">EXPIRED</span>
              </div>
            </div>
            <div>
              <span className="label">Guarantee</span>
              <div className="lc-row">
                <span className="seal-text">ACTIVE</span>
                <i />
                <span className="ok">RELEASED</span>
                <em>or</em>
                <span className="late">TRIGGERED</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- 03 scope ---------- */}
      <section className="sec" id="scope">
        <div className="wrap">
          <SecHead idx="03" label="The scope boundary" title={<>A deadline benefit. <span className="serif">Nothing more.</span></>} />
          <div className="scope reveal d2">
            <div className="scope-col panel">
              <span className="label seal-text">It is</span>
              <ul>
                <li>A fixed payment per eligible position if settlement is late</li>
                <li>Fully funded before any trader enters</li>
                <li>Readable by any compatible frontend</li>
                <li>Paid to YES and NO holders alike</li>
              </ul>
            </div>
            <div className="scope-col panel">
              <span className="label">It is not</span>
              <ul className="neg">
                <li>Insurance against incorrect outcomes or losses</li>
                <li>Protection against every dispute</li>
                <li>A claim that the oracle is infallible</li>
                <li>Regulated insurance or a guaranteed return</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- 04 faq ---------- */}
      <section className="sec" id="faq">
        <div className="wrap">
          <SecHead idx="04" label="Questions" title={<>Read the <span className="serif">fine print.</span></>} />
          <Faq />
        </div>
      </section>

      <section className="how-end">
        <div className="wrap">
          <Link to="/markets" className="btn btn-primary btn-lg">
            Open markets <Icon name="arrowRight" className="arr" />
          </Link>
          <Link to="/verify" className="btn btn-lg">
            Verify a reserve
          </Link>
        </div>
      </section>
    </main>
  )
}

const FAQ: [string, string, string][] = [
  ['Mechanics', 'Who pays the benefit?', 'The market creator. They deposit the reserve into a program-owned vault before positions are issued. Traders pay nothing extra.'],
  ['Mechanics', 'Does the benefit replace my refund?', 'No. On expiry each side redeems half the collateral under the reference market rules. The deadline benefit is a separate claim from a separate vault.'],
  ['Oracle', 'What counts as on time?', 'The first accepted valid Pyth observation inside a bounded window, verified on-chain with confidence and timestamp bounds, finalized strictly before the deadline.'],
  ['Risk', 'Can a creator game it?', 'A creator colluding with holders cannot extract more than the reserve. They can still delay on purpose or shape incentives. We do not claim incentive compatibility.'],
  ['Risk', 'What happens to unclaimed reserve?', 'In the MVP it stays locked after a trigger. There is no sweep. This is a known capital-efficiency limit.'],
  ['Access', 'Is this live with real money?', 'No. Devnet and test tokens only. Real-money use needs an independent security review, economic stress testing and a jurisdiction-specific regulatory assessment.'],
]

function Faq() {
  const [open, setOpen] = useState(0)
  return (
    <div className="faq reveal d2">
      {FAQ.map(([cat, q, a], i) => (
        <div key={q} className={`faq-item ${open === i ? 'open' : ''}`}>
          <button className="faq-q" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
            <span className="num muted">{String(i + 1).padStart(2, '0')}</span>
            <span className="faq-text">{q}</span>
            <span className="tag">{cat}</span>
            <span className="faq-plus" aria-hidden />
          </button>
          <div className="faq-a">
            <p>{a}</p>
          </div>
        </div>
      ))}
    </div>
  )
}
