import { useRef } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icon'

/** Demo creator records (simulated). A real build reads these from released and triggered guarantees. */
export const CREATORS = [
  { handle: 'solcourt', seed: 'Cr7aQ1', onTime: 41, total: 42, reserved: 860, paid: 20 },
  { handle: 'pythwatch', seed: 'Px9Lm2', onTime: 28, total: 28, reserved: 540, paid: 0 },
  { handle: 'deadline.dao', seed: 'Dd3Kq8', onTime: 63, total: 66, reserved: 1420, paid: 64 },
  { handle: 'mintmarkets', seed: 'Mm5Rt4', onTime: 17, total: 19, reserved: 300, paid: 40 },
  { handle: 'oddsfoundry', seed: 'Of2Ws6', onTime: 9, total: 9, reserved: 180, paid: 0 },
  { handle: 'brasscall', seed: 'Bc8Yn1', onTime: 22, total: 24, reserved: 410, paid: 36 },
  { handle: 'epochbets', seed: 'Ep4Hz7', onTime: 12, total: 14, reserved: 220, paid: 24 },
  { handle: 'slotcaller', seed: 'Sl6Jv3', onTime: 33, total: 37, reserved: 610, paid: 52 },
  { handle: 'validators', seed: 'Va1Qp9', onTime: 5, total: 6, reserved: 90, paid: 10 },
  { handle: 'orbitmkts', seed: 'Ob3Tc5', onTime: 51, total: 58, reserved: 980, paid: 118 },
]

/** Deterministic 5x5 mirrored mark from a seed: original, no illustration assets. */
export function Mark({ seed }: { seed: string }) {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0
  const bit = (i: number) => (h >>> i) & 1
  const cells: [number, number][] = []
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 3; c++) if (bit(r * 3 + c)) cells.push([r, c], ...(c < 2 ? ([[r, 4 - c]] as [number, number][]) : []))
  const hue = h % 3
  const fill = ['#d4a253', '#f4eee3', '#3ddc97'][hue]
  return (
    <svg viewBox="0 0 100 100" className="cr-mark" aria-hidden>
      <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(244,238,227,0.18)" strokeDasharray="2 4" />
      {cells.map(([r, c]) => (
        <rect key={`${r}-${c}`} x={22 + c * 11.5} y={22 + r * 11.5} width="10" height="10" rx="2" fill={fill} />
      ))}
    </svg>
  )
}

/** Last 24 deadlines, oldest first: grey = on time, red = missed. Deterministic per creator. */
function Record({ seed, total, late }: { seed: string; total: number; late: number }) {
  const n = Math.min(24, total)
  let h = 7
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const lateIdx = new Set<number>()
  const want = Math.min(n, Math.round((late / total) * n) || (late > 0 ? 1 : 0))
  while (lateIdx.size < want) {
    h = (h * 1103515245 + 12345) >>> 0
    lateIdx.add(h % n)
  }
  return (
    <div className="crc-rec" aria-label={`${late} missed of ${total}`}>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={lateIdx.has(i) ? 'late' : ''} />
      ))}
    </div>
  )
}

export function CreatorRow() {
  const track = useRef<HTMLDivElement>(null)
  const go = (d: number) => track.current?.scrollBy({ left: d * track.current.clientWidth * 0.8, behavior: 'smooth' })
  return (
    <section className="crow">
      <div className="mk-head">
        <div>
          <h2>Creators who back their deadlines</h2>
          <span className="muted">On-time record, reserves posted and payouts made · simulated</span>
        </div>
        <div className="crow-nav">
          <Link to="/creators" className="crow-all">
            See all
          </Link>
          <button onClick={() => go(-1)} aria-label="Previous">
            <Icon name="chevronLeft" />
          </button>
          <button onClick={() => go(1)} aria-label="Next">
            <Icon name="chevronRight" />
          </button>
        </div>
      </div>
      <div className="crow-track" ref={track}>
        {CREATORS.map((c) => {
          const pct = Math.round((c.onTime / c.total) * 100)
          return (
            <Link key={c.handle} to="/markets?f=Protected" className="crc">
              <div className="crc-head">
                <span className="mc-asset">{c.handle.slice(0, 1).toUpperCase()}</span>
                <b>@{c.handle}</b>
              </div>
              <div className="crc-rate">
                <span className="num">{pct}%</span>
                <span className="muted">
                  on time
                  <br />
                  {c.onTime} of {c.total} deadlines
                </span>
              </div>
              <Record seed={c.seed} total={c.total} late={c.total - c.onTime} />
              <div className="crc-foot">
                <span>
                  <span className="muted">Reserved</span> {c.reserved.toFixed(2)}
                </span>
                <span>
                  <span className="muted">Paid when late</span> {c.paid.toFixed(2)}
                </span>
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
