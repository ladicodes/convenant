import { useEffect, useRef, useState, type ReactNode } from 'react'

/** 0..1 progress of a tall section scrolling past its sticky viewport. */
export function useScrollProgress<T extends HTMLElement>(freezeParam = 'storyP') {
  const ref = useRef<T>(null)
  const [p, setP] = useState(0)
  useEffect(() => {
    // ?storyP=0.7 freezes the story at that progress (screenshots, demo recording)
    const frozen = new URLSearchParams(window.location.search).get(freezeParam)
    if (frozen !== null) {
      ref.current?.classList.add('frozen')
      setP(Math.min(1, Math.max(0, Number(frozen) || 0)))
      return
    }
    let raf = 0
    const read = () => {
      raf = 0
      const el = ref.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const span = r.height - window.innerHeight
      setP(span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0)
    }
    const on = () => {
      if (!raf) raf = requestAnimationFrame(read)
    }
    read()
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => {
      window.removeEventListener('scroll', on)
      window.removeEventListener('resize', on)
      cancelAnimationFrame(raf)
    }
  }, [])
  return [ref, p] as const
}

export const seg = (p: number, a: number, b: number) => Math.min(1, Math.max(0, (p - a) / (b - a)))
export const hms = (s: number) =>
  [Math.floor(s / 3600), Math.floor((s % 3600) / 60), Math.floor(s % 60)].map((n) => String(n).padStart(2, '0')).join(':')

const WINDOW = 6 * 3600
const T_ENTRY = 0.16
const T_CUTOFF = 0.4
const T_DEADLINE = 0.64
const T_CLAIM = 0.84

const STAGES: { at: number; title: ReactNode; sub: string }[] = [
  { at: 0, title: <>A promise, <span className="seal-text">funded.</span></>, sub: 'Creator locks 20.00 in a separate vault before anyone enters.' },
  { at: T_ENTRY, title: <>You take a side.</>, sub: '10 eligible units. Coverage receipt issued on-chain.' },
  { at: T_CUTOFF, title: <>The clock runs.</>, sub: 'Cutoff passed. Eligibility frozen. Evidence must land before zero.' },
  { at: T_DEADLINE, title: <>Zero. <span className="late-text">No settlement.</span></>, sub: 'Anyone can trigger. Creator withdrawal fails: ReserveLocked.' },
  { at: T_CLAIM, title: <>You get <span className="ok-text">paid.</span></>, sub: '+1.00 claimed straight from the program. No website, no creator.' },
]

// Deterministic "oracle heartbeat": jitters until the deadline, then flatlines.
const PTS = Array.from({ length: 121 }, (_, i) => {
  const x = i / 120
  const n = Math.sin(i * 1.7) * 0.5 + Math.sin(i * 0.53) * 0.8 + Math.sin(i * 3.1) * 0.25
  const damp = x < T_DEADLINE ? 1 : Math.max(0, 1 - (x - T_DEADLINE) * 14)
  return [x * 1000, 50 + n * 9 * damp] as const
})
/** Path drawn up to progress p, ending exactly at the interpolated head point. */
function partial(p: number) {
  const f = Math.min(1, Math.max(0, p)) * (PTS.length - 1)
  const i = Math.floor(f)
  const pts = PTS.slice(0, i + 1).map(([x, y]) => [x, y] as [number, number])
  if (i < PTS.length - 1) {
    const [x0, y0] = PTS[i]
    const [x1, y1] = PTS[i + 1]
    const k = f - i
    pts.push([x0 + (x1 - x0) * k, y0 + (y1 - y0) * k])
  }
  const d = pts.map(([x, y], j) => `${j ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ')
  return { d, head: pts[pts.length - 1] }
}

export function ScrollStory({ strike = '$240.00', reserve = '20.00' }: { strike?: string; reserve?: string }) {
  const [ref, p] = useScrollProgress<HTMLElement>()
  const left = WINDOW * (1 - seg(p, 0.04, T_DEADLINE))
  const late = p >= T_DEADLINE
  const stage = STAGES.reduce((a, s) => (p >= s.at ? s : a), STAGES[0])
  const { d, head } = partial(p)

  return (
    <section ref={ref} id="how" className="story" aria-label="How a deadline benefit plays out">
      <div className="story-pin">
        <div className="story-inner">
          <div className="count-top label">
            <span className={`live-dot ${late ? 'red' : ''}`} />
            <span>
              Protected market · <b>{strike}</b> · reserve {reserve}
            </span>
          </div>
          <div className={`count-digits num ${late ? 'late' : ''}`} aria-hidden>
            {hms(left)}
          </div>
          <div className="story-copy" key={String(stage.at)}>
            <h2>{stage.title}</h2>
            <p className="mono muted">{stage.sub}</p>
          </div>
        </div>

        <div className="story-chart" aria-hidden>
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none">
            <line x1="0" y1="50" x2="1000" y2="50" className="sc-base" />
            <line x1={T_DEADLINE * 1000} y1="0" x2={T_DEADLINE * 1000} y2="100" className="sc-deadline" />
            {p > 0.001 && <path d={d} className={`sc-line ${late ? 'late' : ''}`} />}
          </svg>
          <span className={`sc-head ${late ? 'late' : ''}`} style={{ left: `${head[0] / 10}%`, top: `${head[1]}%` }}>
            <em className="num">{late ? 'no evidence' : 'oracle live'}</em>
          </span>
          <span className="sc-mark label" style={{ left: `${T_DEADLINE * 100}%` }}>
            Deadline
          </span>
          <span className={`sc-pill seal ${p >= T_ENTRY ? 'on' : ''}`} style={{ left: `${T_ENTRY * 100}%` }}>
            Receipt · 1.00 if late
          </span>
          <span className={`sc-pill late ${p >= T_DEADLINE + 0.05 && p < T_CLAIM ? 'on' : ''}`} style={{ left: `${(T_DEADLINE + 0.05) * 100}%` }}>
            withdraw_reserve · ReserveLocked
          </span>
          <span className={`sc-pill ok ${p >= T_CLAIM ? 'on' : ''}`} style={{ left: `${T_CLAIM * 100}%` }}>
            claim_benefit · +1.00
          </span>
        </div>

        <div className="story-bar">
          <span className={`label story-hint ${p > 0.02 ? 'gone' : ''}`}>Scroll to play</span>
          <div className="sb-track">
            <i style={{ width: `${p * 100}%` }} />
            {[T_ENTRY, T_CUTOFF, T_DEADLINE, T_CLAIM].map((t) => (
              <b key={t} style={{ left: `${t * 100}%` }} className={p >= t ? 'hit' : ''} />
            ))}
          </div>
          <div className="sb-lbls label">
            <span>Funded</span>
            <span style={{ left: `${T_ENTRY * 100}%` }}>Entry</span>
            <span style={{ left: `${T_CUTOFF * 100}%` }}>Cutoff</span>
            <span style={{ left: `${T_DEADLINE * 100}%` }}>Deadline</span>
            <span>Claim</span>
          </div>
        </div>
      </div>
    </section>
  )
}
