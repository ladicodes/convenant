import { useEffect, useMemo, useRef, useState } from 'react'
import type { Market } from '../lib/types'
import { clock, useClient, useWallet } from '../lib/store'
import { fmt } from '../lib/units'
import { useNow } from './ui'
import { Ticket } from './Ticket'
import { makeCandles } from './TVChart'

type Side = 'YES' | 'NO'
const strikeNum = (m: Market) => Number(m.strike.replace(/[^\d.]/g, ''))
const asset = (m: Market) => m.question.split(' ')[0]
const fmtP = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Simulated recent entries per side, deterministic per market. */
function crowd(seed: string) {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const r = () => (h = (h * 1103515245 + 12345) >>> 0) / 2 ** 32
  const names = ['solcourt', 'yesman', 'hedgehog', 'nosayer', 'tapeworm', 'coinflip', 'slowpoke', 'basispt', 'crankr']
  const pick = () => names[Math.floor(r() * names.length)]
  const yesShare = 0.42 + r() * 0.2
  const mk = () => Array.from({ length: 3 }, () => ({ who: pick(), units: 5 + Math.floor(r() * 9) * 5, you: false }))
  return { yesShare, yes: mk(), no: mk() }
}

type Fx = { id: number; x: number; y: number; side: Side; units: number }

/**
 * Classic view: one market as a two-sided scene.
 * Hover leans the divide toward you, tap picks a side, double-tap takes it with the current amount,
 * arrow keys switch sides and Enter takes the picked side.
 */
export function Classic(p: { id?: string; side?: Side; setSide?: (s: Side) => void }) {
  const c = useClient()
  const now = useNow()
  const { role, address } = useWallet()
  const live = c.markets().filter((m) => m.guarantee && m.status === 'OPEN')
  const [ownId, setId] = useState(live[0]?.id)
  const [ownSide, setOwnSide] = useState<Side>('YES')
  const id = p.id ?? ownId
  const side = p.side ?? ownSide
  const setSide = p.setSide ?? setOwnSide
  const m = live.find((x) => x.id === id) ?? live[0]

  const [units, setUnits] = useState(10)
  const [hover, setHover] = useState<Side | null>(null)
  const [lean, setLean] = useState(0) // pointer pull on the divide, -1..1
  const [fx, setFx] = useState<Fx[]>([])
  const [thump, setThump] = useState<Side | null>(null)
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null)
  const [mineFeed, setMineFeed] = useState<{ side: Side; units: number }[]>([])
  const box = useRef<HTMLElement>(null)
  const lastTap = useRef<{ side: Side; t: number }>({ side: 'YES', t: 0 })
  const raf = useRef(0)

  const candles = useMemo(
    () => (m ? makeCandles(m.id, strikeNum(m), Math.floor(Date.now() / 60000) * 60) : []),
    [m?.id], // eslint-disable-line react-hooks/exhaustive-deps
  )
  useEffect(() => setMineFeed([]), [m?.id])
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  // flash the lead pill when the leader changes
  const strike = m ? strikeNum(m) : 0
  const closes = candles.slice(-48).map((k) => k.close)
  const price = m ? closes[closes.length - 1] + Math.sin(now / 3) * strike * 0.0012 : 0
  const above = price >= strike
  const [flip, setFlip] = useState(0)
  const prevAbove = useRef(above)
  useEffect(() => {
    if (prevAbove.current !== above) setFlip((f) => f + 1)
    prevAbove.current = above
  }, [above])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(t)
  }, [toast])

  if (!m) return null
  const g = m.guarantee!
  const cr = crowd(m.id)
  const mine = c.positions(address, m.id)
  const myYes = Number(mine.filter((x) => x.side === 'YES').reduce((s, x) => s + x.units, 0n))
  const myNo = Number(mine.filter((x) => x.side === 'NO').reduce((s, x) => s + x.units, 0n))
  const rest = Math.max(0, Number(g.issued) - myYes - myNo)
  const yesN = Math.round(rest * cr.yesShare) + myYes
  const noN = rest - Math.round(rest * cr.yesShare) + myNo
  const yesPct = yesN + noN ? Math.round((yesN / (yesN + noN)) * 100) : 50
  const delta = price - strike

  const lo = Math.min(...closes)
  const hi = Math.max(...closes)
  const spark = closes
    .map((v, i) => `${i ? 'L' : 'M'}${((i / (closes.length - 1)) * 160).toFixed(1)} ${(36 - ((v - lo) / (hi - lo || 1)) * 32).toFixed(1)}`)
    .join(' ')
  const recent = candles.slice(-16).map((k) => k.close >= strike)

  // the divide: crowd sets the base, hover and pointer lean it, the picked side holds a little more room
  const base = 50 + (yesPct / 100 - 0.5) * 24
  const mid = base + (hover === 'YES' ? 9 : hover === 'NO' ? -9 : side === 'YES' ? 3 : -3) + lean * 4
  const tilt = 8

  const place = (s: Side, u: number, at?: { x: number; y: number }) => {
    if (role !== 'trader') {
      setToast({ ok: false, text: 'Switch to the trader wallet to take a side.' })
      return
    }
    const tx = c.acquire(m.id, address, s, BigInt(u))
    setToast({ ok: tx.ok, text: tx.ok ? `${u} on ${s === 'YES' ? 'Yes' : 'No'} · covered +${fmt(BigInt(u) * g.ratePerUnit)} if late` : (tx.error ?? 'Failed') })
    if (!tx.ok) return
    setMineFeed((f) => [{ side: s, units: u }, ...f].slice(0, 3))
    setThump(s)
    window.setTimeout(() => setThump(null), 450)
    const r = box.current?.getBoundingClientRect()
    const pt = at ?? (r ? { x: r.width * (s === 'YES' ? 0.18 : 0.82), y: r.height * 0.45 } : { x: 0, y: 0 })
    const f: Fx = { id: Date.now() + Math.random(), ...pt, side: s, units: u }
    setFx((xs) => [...xs, f])
    window.setTimeout(() => setFx((xs) => xs.filter((x) => x.id !== f.id)), 900)
  }

  const tapSide = (s: Side, e: React.MouseEvent) => {
    const t = performance.now()
    const r = box.current!.getBoundingClientRect()
    const at = { x: e.clientX - r.left, y: e.clientY - r.top }
    if (lastTap.current.side === s && t - lastTap.current.t < 340) {
      lastTap.current.t = 0
      place(s, units, at)
    } else {
      lastTap.current = { side: s, t }
      setSide(s)
    }
  }

  const onMove = (e: React.MouseEvent) => {
    const r = box.current!.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * 2 - 1
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => setLean(Math.max(-1, Math.min(1, x))))
  }

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select, a')) return
    if (e.key === 'ArrowLeft') setSide('YES')
    else if (e.key === 'ArrowRight') setSide('NO')
    else if (e.key === 'Enter') place(side, units)
    else return
    e.preventDefault()
  }

  const yesFeed = [...mineFeed.filter((x) => x.side === 'YES').map((x) => ({ who: 'you', units: x.units, you: true })), ...cr.yes].slice(0, 3)
  const noFeed = [...mineFeed.filter((x) => x.side === 'NO').map((x) => ({ who: 'you', units: x.units, you: true })), ...cr.no].slice(0, 3)

  return (
    <section
      ref={box}
      tabIndex={0}
      onKeyDown={onKey}
      onMouseMove={onMove}
      onMouseLeave={() => {
        setLean(0)
        setHover(null)
      }}
      aria-label="Pick a side. Arrow keys switch, Enter takes it."
      className={`cl ${side === 'YES' ? 'pick-y' : 'pick-n'} ${hover ? `hov-${hover === 'YES' ? 'y' : 'n'}` : ''}`}
    >
      <div className="cl-y" />
      <div className="cl-n" style={{ clipPath: `polygon(${mid + tilt}% 0, 100% 0, 100% 100%, ${mid - tilt}% 100%)` }} />
      <svg className="cl-edge" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <line x1={mid + tilt} y1="0" x2={mid - tilt} y2="100" />
      </svg>

      {/* tap zones: whole halves are targets, not just the words */}
      <div
        className="cl-hit y"
        onMouseEnter={() => setHover('YES')}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => tapSide('YES', e)}
        aria-hidden
      />
      <div
        className="cl-hit n"
        onMouseEnter={() => setHover('NO')}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => tapSide('NO', e)}
        aria-hidden
      />

      {fx.map((f) => (
        <span key={f.id} className={`cl-fx ${f.side === 'YES' ? 'y' : 'n'}`} style={{ left: f.x, top: f.y }}>
          <i />
          <b className="num">
            +{f.units} {f.side === 'YES' ? 'Yes' : 'No'}
          </b>
        </span>
      ))}

      <div className="cl-bar">
        {p.id ? (
          <span className="cl-src mono">covenant · opened from a post</span>
        ) : (
          <div className="ft-chips" role="tablist" aria-label="Market">
            {live.map((x) => (
              <button key={x.id} role="tab" aria-selected={x.id === m.id} onClick={() => setId(x.id)}>
                {asset(x)} &gt; {x.strike.replace(/\.00$/, '')}
              </button>
            ))}
          </div>
        )}
        <div className="cl-recent" aria-label="Last 16 minutes against the strike">
          {recent.map((up, i) => (
            <i key={i} className={up ? 'y' : 'n'} />
          ))}
        </div>
        <span key={flip} className={`cl-live ${flip ? 'flash' : ''}`}>
          <i className="live-dot" /> strike <b className="num">{m.strike}</b>
          <span className={`cl-lead ${above ? 'y' : 'n'}`}>
            {above ? 'Yes ahead' : 'No ahead'}{' '}
            <span className="num">
              {delta >= 0 ? '+' : '−'}
              {fmtP(Math.abs(delta))}
            </span>
          </span>
        </span>
      </div>

      <div className={`cl-side y ${above ? 'lead' : ''} ${thump === 'YES' ? 'thump' : ''}`}>
        <span className="cl-k">Crowd on Yes</span>
        <button className="cl-word" onClick={(e) => tapSide('YES', e)} aria-pressed={side === 'YES'}>
          YES
        </button>
        <span className="cl-hint">{side === 'YES' ? `Double-tap to take ${units}` : 'Tap to pick'}</span>
        <span className="cl-meta num">
          {yesPct}% · {yesN} units
        </span>
        <ul>
          {yesFeed.map((e, i) => (
            <li key={`${e.who}-${i}-${e.units}`} className={e.you ? 'you' : ''}>
              <span className="cl-tag y">Yes</span>
              <b className="num">{e.units}</b> {e.you ? 'you' : `@${e.who}`}
            </li>
          ))}
        </ul>
      </div>

      <div className={`cl-side n ${!above ? 'lead' : ''} ${thump === 'NO' ? 'thump' : ''}`}>
        <span className="cl-k">Crowd on No</span>
        <button className="cl-word" onClick={(e) => tapSide('NO', e)} aria-pressed={side === 'NO'}>
          NO
        </button>
        <span className="cl-hint">{side === 'NO' ? `Double-tap to take ${units}` : 'Tap to pick'}</span>
        <span className="cl-meta num">
          {100 - yesPct}% · {noN} units
        </span>
        <ul>
          {noFeed.map((e, i) => (
            <li key={`${e.who}-${i}-${e.units}`} className={e.you ? 'you' : ''}>
              {e.you ? 'you' : `@${e.who}`} <b className="num">{e.units}</b>
              <span className="cl-tag n">No</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="cl-center">
        <div className="cl-price">
          <svg viewBox="0 0 160 40" width="160" height="40" aria-hidden>
            <path d={spark} className={above ? 'up' : 'dn'} />
          </svg>
          <span>
            <span className="cl-k">{asset(m)} / USD · simulated</span>
            <b className={`num ${above ? 'ok-text' : 'late-text'}`}>${fmtP(price)}</b>
          </span>
        </div>
        <div className="cl-clock">
          <span className="cl-k">Results due in</span>
          <b className="num">{clock(m.deadline - now)}</b>
          <span className="muted">
            +{fmt(g.ratePerUnit)} per unit if late · {fmt(g.reserve)} locked
          </span>
        </div>
        <Ticket m={m} side={side} setSide={setSide} units={units} setUnits={setUnits} onPlace={(s, u) => place(s, u)} />
        {toast && (
          <span className={`cl-toast ${toast.ok ? 'ok' : 'err'}`} role="status">
            {toast.text}
          </span>
        )}
      </div>

      <div className="cl-crowd">
        <span className="cl-k">Where the crowd is</span>
        <div className="cl-split">
          <i style={{ width: `${yesPct}%` }} />
        </div>
        <span className="num">
          <b className="ok-text">{yesPct}% Yes</b> · <b className="late-text">{100 - yesPct}% No</b>
        </span>
      </div>
    </section>
  )
}
