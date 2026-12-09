import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { GuaranteeStatus, MarketStatus } from '../lib/types'
import { gsap, reducedMotion, riseLines, ScrollTrigger } from '../lib/motion'

export function Corners() {
  return (
    <>
      <i className="c tl" aria-hidden />
      <i className="c tr" aria-hidden />
      <i className="c bl" aria-hidden />
      <i className="c br" aria-hidden />
    </>
  )
}

/** Animates every `.reveal` inside the container in as it scrolls into view.
 *  Elements arriving together are staggered in document order. Runs after every
 *  render but only picks up `.reveal` nodes it has not seen, so content that
 *  mounts later still animates. Settled elements get `.in` and lose inline styles. */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const ctx = useRef<gsap.Context | null>(null)
  // own context, created and reverted with the component. On cleanup, unsettled
  // elements lose their "seen" mark so a remount (StrictMode, HMR) animates them again.
  useEffect(() => {
    const root = ref.current
    ctx.current = gsap.context(() => {}, root ?? undefined)
    return () => {
      ctx.current?.revert()
      ctx.current = null
      root?.querySelectorAll<HTMLElement>('.reveal[data-rv]:not(.in)').forEach((el) => delete el.dataset.rv)
    }
  }, [])
  useEffect(() => {
    const root = ref.current
    const c = ctx.current
    if (!root || !c) return
    const els = Array.from(root.querySelectorAll<HTMLElement>('.reveal:not([data-rv])'))
    if (!els.length) return
    els.forEach((el) => (el.dataset.rv = ''))
    const settle = (el: Element) => {
      el.classList.add('in')
      gsap.set(el, { clearProps: 'opacity,visibility,transform' })
    }
    if (reducedMotion()) return els.forEach(settle)
    c.add(() => {
      ScrollTrigger.batch(els, {
        start: 'top 92%',
        once: true,
        onEnter: (batch) => {
          const heads = batch.filter((el) => el.tagName === 'H2' || el.tagName === 'H1') as HTMLElement[]
          const rest = batch.filter((el) => !heads.includes(el as HTMLElement))
          heads.forEach((h, i) => {
            settle(h)
            riseLines(h, i * 0.09)
          })
          if (rest.length)
            gsap.fromTo(
              rest,
              { autoAlpha: 0, y: 28 },
              { autoAlpha: 1, y: 0, stagger: 0.09, delay: heads.length ? 0.12 : 0, overwrite: true, onComplete: () => rest.forEach(settle) },
            )
        },
      })
    })
  })
  return ref
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

export function SecHead({ idx, label, title, children }: { idx: string; label: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="sec-head">
      <div>
        <div className="eyebrow label reveal">
          <span className="idx">{idx}</span>
          <span>·</span>
          <span>{label}</span>
        </div>
        <h2 className="reveal d1">{title}</h2>
      </div>
      {children && <p className="reveal d2">{children}</p>}
    </div>
  )
}

export function MarketTag({ status }: { status: MarketStatus }) {
  const cls = status === 'OPEN' ? 'ok live' : status === 'FINALIZED' ? 'ok' : status === 'EXPIRED' ? 'late' : 'warn'
  return (
    <span className={`tag ${cls}`}>
      <span className="dot" />
      {status}
    </span>
  )
}

/** `missed`: the deadline passed with no result but nobody has triggered the payout yet. */
export function GuaranteeTag({ status, missed = false }: { status: GuaranteeStatus; missed?: boolean }) {
  if (status === 'ACTIVE' && missed)
    return (
      <span className="tag late">
        <span className="dot" />
        Missed · payout open
      </span>
    )
  const cls = status === 'ACTIVE' ? 'seal' : status === 'TRIGGERED' ? 'late' : status === 'RELEASED' ? 'ok' : ''
  return (
    <span className={`tag ${cls}`}>
      <span className="dot" />
      {status === 'NONE' ? 'Unfunded' : `Guarantee ${status}`}
    </span>
  )
}

const LOOP = 10.5 // seconds
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a))
const easeIn3 = (x: number) => x * x * x
const easeIn2 = (x: number) => x * x
const easeOut3 = (x: number) => 1 - (1 - x) ** 3
const hms = (s: number) =>
  [Math.floor(s / 3600), Math.floor((s % 3600) / 60), Math.floor(s % 60)].map((n) => String(n).padStart(2, '0')).join(':')

function useLoopTime(enabled: boolean) {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      setT(((now - start) / 1000) % LOOP)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [enabled])
  return t
}

function usePrefersReducedMotion() {
  const [r, setR] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const on = () => setR(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return r
}

/**
 * Reserve vault: one cell per eligible unit. The full grid is the funded reserve (cap x rate).
 * Animated as a looping replay of one market: issuance accelerates to the cap, the deadline clock
 * accelerates to zero, the guarantee triggers and every cell is paid. Reduced motion shows live state.
 */
export function ReserveGrid({
  cap,
  issued: liveIssued,
  rateBase,
  rate,
  reserve,
  secondsLeft,
}: {
  cap: number
  issued: number
  rateBase: number
  rate: string
  reserve: string
  secondsLeft: number
}) {
  const reduced = usePrefersReducedMotion()
  // ?vaultT=7.2 freezes the replay at that second (screenshots, demo recording)
  const frozen = Number(new URLSearchParams(window.location.search).get('vaultT'))
  const live = useLoopTime(!reduced && !frozen)
  const t = frozen || live
  const WINDOW = 6 * 3600

  let issued: number, left: number, paidCells: number, fade: number
  if (reduced) {
    issued = liveIssued
    left = secondsLeft
    paidCells = 0
    fade = 1
  } else {
    issued = Math.round(cap * easeIn3(span(t, 0.4, 4.6))) // fills slowly, then rushes to cap
    left = WINDOW * (1 - easeIn2(span(t, 0.4, 6.2))) // clock accelerates to zero
    paidCells = Math.round(cap * easeIn2(span(t, 6.5, 8.4))) // payout wave accelerates
    fade = 1 - span(t, 9.9, LOOP) * 0.85
  }
  const triggered = !reduced && t >= 6.2
  const done = paidCells >= cap
  const paid = (paidCells * rateBase) / 1e6
  const pop = !reduced && t >= 6.2 ? easeOut3(span(t, 6.2, 6.9)) : 0
  // big figure: the rate, then the amount owed as units issue, then the amount paid out
  const phase: 'rate' | 'cover' | 'paid' = reduced || issued === 0 ? 'rate' : paidCells > 0 ? 'paid' : 'cover'
  const bigVal =
    phase === 'rate' ? rate : ((phase === 'paid' ? paidCells : issued) * rateBase / 1e6).toFixed(2)

  return (
    <div className={`vault ${triggered ? 'is-triggered' : ''}`} style={{ opacity: fade }}>
      <div className="vault-top">
        <span className="label">
          Reserve vault {!reduced && <span className="vault-replay">· replay · simulated</span>}
        </span>
        <span className={`label ${triggered ? 'late-text' : 'seal-text'}`}>
          {triggered ? (done ? 'Triggered · paid out' : 'Triggered · paying') : `${reserve} locked`}
        </span>
      </div>
      <div className="vault-grid" style={{ ['--cols' as string]: 20 }} role="img" aria-label={`${issued} of ${cap} eligible units issued`}>
        {Array.from({ length: cap }, (_, i) => {
          const cls = i < paidCells ? 'paid' : i < issued ? (i >= issued - 3 && !triggered ? 'on head' : 'on') : ''
          return <i key={i} className={cls} />
        })}
      </div>
      <div className="vault-eq mono">
        <span>{cap} units</span>
        <span className="muted">×</span>
        <span>{rate}</span>
        <span className="muted">=</span>
        <span className="seal-text">{reserve}</span>
      </div>
      <div className="vault-big">
        <span
          className={`vault-num ${phase === 'paid' ? 'ok-text' : ''}`}
          style={{ ['--pop' as string]: pop }}
        >
          {bigVal}
        </span>
        <span className="vault-cap">
          {phase === 'rate' ? (
            <>
              paid per eligible unit
              <br />
              if settlement is late
            </>
          ) : phase === 'cover' ? (
            <>
              owed to holders if late
              <br />
              {issued} units × {rate}
            </>
          ) : (
            <>
              paid out to holders
              <br />
              {paidCells} of {cap} units
            </>
          )}
        </span>
      </div>
      <dl className="vault-stats">
        <div>
          <dt className="label">Issued</dt>
          <dd className="num">
            {issued}/{cap}
          </dd>
        </div>
        <div>
          <dt className="label">Deadline</dt>
          <dd className={`num ${triggered ? 'late-text' : ''}`}>{triggered ? 'missed' : hms(left)}</dd>
        </div>
        <div>
          <dt className="label">Paid out</dt>
          <dd className={`num ${paid > 0 ? 'ok-text' : ''}`}>{paid.toFixed(2)}</dd>
        </div>
      </dl>
    </div>
  )
}
