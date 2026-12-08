import type { ReactNode } from 'react'
import { useScrollProgress } from './ScrollStory'
import { Icon } from './Icon'

type Clause = {
  short: string
  title: ReactNode
  body: string
  call: string
  result: string
  ok: boolean
  note: string
}

const CLAUSES: Clause[] = [
  {
    short: 'Funded before entry',
    title: (
      <>
        The money is there <span className="serif">before you are.</span>
      </>
    ),
    body: 'The creator deposits cap × rate into the guarantee vault before the first position is issued. Underfunded terms are rejected.',
    call: 'acquire(market, 10 units)',
    result: 'Ok · receipt issued · cover +1.00',
    ok: true,
    note: 'reserve 20.00 = 200 × 0.10',
  },
  {
    short: 'Locked once issued',
    title: (
      <>
        The creator <span className="serif">can’t take it back.</span>
      </>
    ),
    body: 'As soon as one protected position exists, every attempt to withdraw the reserve fails, from any wallet, for any reason.',
    call: 'withdraw_reserve(creator)',
    result: 'Err · ReserveLocked',
    ok: false,
    note: '64 of 200 units issued',
  },
  {
    short: 'Anyone can trigger',
    title: (
      <>
        No result by the deadline? <span className="serif">Anyone can call it.</span>
      </>
    ),
    body: 'If no valid oracle evidence lands in time, any wallet can trigger the guarantee. No admin key, no vote, no appeal, and a late result cannot undo it.',
    call: 'trigger(market)',
    result: 'Ok · guarantee TRIGGERED',
    ok: true,
    note: 'deadline passed · no evidence',
  },
  {
    short: 'Claimed direct',
    title: (
      <>
        You claim from the program, <span className="serif">not from us.</span>
      </>
    ),
    body: 'Each eligible holder claims once, in one atomic transfer, straight from the vault. If this website went offline, the claim would still work.',
    call: 'claim_benefit(holder)',
    result: 'Ok · +1.00 transferred',
    ok: true,
    note: 'second claim · Err AlreadyClaimed',
  },
]

/** Pinned "contract" section: scrolling reads the covenant clause by clause. */
export function Features() {
  const [ref, p] = useScrollProgress<HTMLElement>('featP')
  const n = CLAUSES.length
  const i = Math.min(n - 1, Math.floor(p * n))
  const local = Math.min(1, (p * n - i) * 1.6)
  const c = CLAUSES[i]
  return (
    <section ref={ref} className="feat" aria-label="What the program enforces">
      <div className="feat-pin">
        <div className="feat-inner">
          <aside className="feat-doc">
            <span className="label">The covenant</span>
            <ol>
              {CLAUSES.map((x, k) => (
                <li key={x.short} className={k === i ? 'on' : k < i ? 'past' : ''}>
                  <span className="mono">§{k + 1}</span>
                  <span>{x.short}</span>
                  {k < i && <Icon name="check" size={14} />}
                </li>
              ))}
            </ol>
            <div className="feat-prog" aria-hidden>
              <i style={{ width: `${((i + local) / n) * 100}%` }} />
            </div>
            <span className="mono feat-count">
              Clause {i + 1} of {n}
            </span>
          </aside>

          <div className="feat-body" key={i}>
            <h2>{c.title}</h2>
            <p>{c.body}</p>
            <div className="feat-tx">
              <div className="feat-tx-row">
                <span className="mono muted">call</span>
                <code className="mono">{c.call}</code>
              </div>
              <div className="feat-tx-row">
                <span className="mono muted">result</span>
                <span className={`feat-res ${c.ok ? 'ok' : 'late'}`}>
                  <Icon name={c.ok ? 'check' : 'x'} size={13} />
                  {c.result}
                </span>
              </div>
              <div className="feat-tx-row">
                <span className="mono muted">state</span>
                <span className="mono">{c.note}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export function Quote() {
  return (
    <section className="quote">
      <div className="quote-col">
        <blockquote className="serif">
          “A deadline is a promise. We made it cost something to break, and made sure the people waiting get paid when it
          does.”
        </blockquote>
        <div className="quote-mark" aria-hidden>
          <i />
          <svg viewBox="0 0 32 32" width="30" height="30">
            <circle cx="16" cy="16" r="14" fill="var(--bg)" stroke="var(--ink)" strokeWidth="1" />
            <circle cx="16" cy="16" r="6.5" fill="none" stroke="#d4a253" strokeWidth="1.3" strokeDasharray="2 2" />
            <path d="M16 4v5" stroke="#d4a253" strokeWidth="1.3" />
          </svg>
          <i />
        </div>
      </div>
    </section>
  )
}
