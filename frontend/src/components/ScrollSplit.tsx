import { hms, seg, useScrollProgress } from './ScrollStory'
import { Icon, type IconName } from './Icon'

/**
 * Pinned two-scenario scene. Scroll plays scenario A (evidence lands, ON TIME grows, reserve
 * returns to the creator), then scenario B (deadline missed, LATE grows, holders are paid).
 */
const A_EVENTS = [
  { at: 0.1, tag: 'check', txt: 'Pyth evidence verified', v: 'conf ±0.04%' },
  { at: 0.22, tag: 'check', txt: 'Market FINALIZED', v: '1h 12m early' },
  { at: 0.34, tag: 'check', txt: 'Reserve → creator', v: '20.00' },
]
const B_EVENTS = [
  { at: 0.6, tag: 'x', txt: 'No valid evidence', v: 'fails closed' },
  { at: 0.72, tag: 'check', txt: 'Guarantee TRIGGERED', v: 'permissionless' },
  { at: 0.84, tag: 'check', txt: '200 holders paid', v: '0.10 each' },
]

export function ScrollSplit() {
  const [ref, p] = useScrollProgress<HTMLElement>('splitP')
  const phase: 'a' | 'b' = p < 0.5 ? 'a' : 'b'
  const a = seg(p, 0.04, 0.4)
  const b = seg(p, 0.54, 0.9)
  // diagonal centre, % from left: ON TIME pushes right in A, LATE pushes left in B
  const mid = phase === 'a' ? 54 + a * 22 : 54 - b * 30
  const tilt = 10
  const startLeft = 4 * 3600
  const secs = phase === 'a' ? Math.round(startLeft - (startLeft - 72 * 60) * a) : Math.round(startLeft * (1 - b))
  const doneA = phase === 'a' && a >= 0.95
  const doneB = phase === 'b' && b >= 0.95
  const toCreator = Math.round(phase === 'a' ? seg(p, 0.3, 0.4) * 100 : 0)
  const toHolders = Math.round(phase === 'b' ? seg(p, 0.8, 0.9) * 100 : 0)

  return (
    <section ref={ref} className="split" aria-label="On-time path versus late path">
      <div className="split-pin">
        <div className="split-l" />
        <div className="split-r" style={{ clipPath: `polygon(${mid + tilt}% 0, 100% 0, 100% 100%, ${mid - tilt}% 100%)` }} />
        <svg className="split-edge" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <line x1={mid + tilt} y1="0" x2={mid - tilt} y2="100" />
        </svg>

        <div className="split-head label">
          {phase === 'a' ? 'Scenario A · evidence arrives' : 'Scenario B · evidence never arrives'}
        </div>

        <div className={`split-side left ${phase === 'a' ? 'win' : 'dim'}`}>
          <span className="label ok-text">Settles on time</span>
          <div className="split-word ok-text">ON TIME</div>
          <ul className="split-list">
            {A_EVENTS.map((e) => (
              <li key={e.txt} className={p >= e.at && phase === 'a' ? 'on' : ''}>
                <span className="split-ic ok"><Icon name={e.tag as IconName} size={12} /></span>
                <b>{e.txt}</b>
                <span className="mono muted">{e.v}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className={`split-side right ${phase === 'b' ? 'win' : 'dim'}`}>
          <span className="label late-text">Misses deadline</span>
          <div className="split-word late-text">LATE</div>
          <ul className="split-list">
            {B_EVENTS.map((e) => (
              <li key={e.txt} className={p >= e.at ? 'on' : ''}>
                <span className="mono muted">{e.v}</span>
                <b>{e.txt}</b>
                <span className="split-ic late"><Icon name={e.tag as IconName} size={12} /></span>
              </li>
            ))}
          </ul>
        </div>

        <div className="split-center">
          <svg viewBox="0 0 32 32" width="44" height="44" aria-hidden className="split-mark">
            <circle cx="16" cy="16" r="15" fill="var(--bg)" stroke="var(--ink)" strokeWidth="1" />
            <circle cx="16" cy="16" r="7" fill="none" stroke="#d4a253" strokeWidth="1.4" strokeDasharray="2 2" />
            <path d="M16 4v6" stroke="#d4a253" strokeWidth="1.4" />
          </svg>
          <span className="label">Covenant · SOL &gt; $240</span>
          <div className="split-card">
            <span className="label">
              {doneA ? 'Finalized early' : doneB ? 'Guarantee triggered' : 'Deadline in'}
            </span>
            <span className={`num split-clock ${doneB ? 'late-text' : doneA ? 'ok-text' : ''}`}>
              {doneB ? '0:00:00' : hms(secs).replace(/^0/, '')}
            </span>
          </div>
          <span className="mono split-meta">
            <b>200</b> eligible · <b>20.00</b> reserve
          </span>
        </div>

        <div className="split-foot">
          <span className="label">Where the reserve goes</span>
          <span className="mono">
            <b className="ok-text">{toCreator}% creator</b>
            <b className="late-text">{toHolders}% holders</b>
          </span>
        </div>
      </div>
    </section>
  )
}
