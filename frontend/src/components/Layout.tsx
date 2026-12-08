import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom'
import { gsap, reducedMotion, ScrollTrigger, useGSAP } from '../lib/motion'
import { RoleContext, clock, short, useClient } from '../lib/store'
import { WALLETS } from '../lib/sim'
import type { Market, Role } from '../lib/types'
import { fmt } from '../lib/units'
import { useNow } from './ui'
import { Mark } from './CreatorRow'
import { Icon } from './Icon'
import { Logo } from './Logo'
import { setTheme, useTheme } from '../lib/theme'
import { PROGRAM_ID, explorer } from '../lib/chain'
import { WALLET_APPS, balances, bump, connectWallet, detected, disconnectWallet, fmtTest, requestFaucet, restoreWallet, useDevWallet } from '../lib/wallet'

const marketLabel = (m: Market) => `${m.question.split(' ')[0]} > ${m.strike.replace(/\.00$/, '')}`

/**
 * Status bar: one fact at a time, rotating, instead of a scrolling marquee.
 * Facts come from the program state: next deadline, missed deadlines, money locked.
 */
function Ticker() {
  const c = useClient()
  const now = useNow()
  const [k, setK] = useState(0)
  const covered = c.markets().filter((m) => m.guarantee)
  const upcoming = covered.filter((m) => m.status === 'OPEN' && m.deadline > now).sort((a, b) => a.deadline - b.deadline)
  const missed = covered.filter((m) => m.guarantee!.status === 'ACTIVE' && m.status !== 'FINALIZED' && now >= m.deadline)
  const locked = covered.reduce(
    (sum, m) => (m.guarantee!.status === 'RELEASED' ? sum : sum + m.guarantee!.reserve - m.guarantee!.claimed),
    0n,
  )

  const facts: { to: string; body: ReactNode }[] = []
  if (upcoming[0])
    facts.push({
      to: `/markets/${upcoming[0].id}`,
      body: (
        <>
          Next deadline · {marketLabel(upcoming[0])} in <b className="num">{clock(upcoming[0].deadline - now)}</b>
        </>
      ),
    })
  if (missed[0])
    facts.push({
      to: `/markets/${missed[0].id}`,
      body: (
        <>
          {marketLabel(missed[0])} missed its deadline · <b className="late-text">payout can be triggered</b>
        </>
      ),
    })
  facts.push({
    to: '/verify',
    body: (
      <>
        <b className="seal-text num">{fmt(locked)}</b> locked in deadline reserves across {covered.length} markets
      </>
    ),
  })

  useEffect(() => {
    const t = setInterval(() => setK((x) => x + 1), 4500)
    return () => clearInterval(t)
  }, [])
  const f = facts[k % facts.length]

  return (
    <div className="ticker">
      <a className="tk-env" href={explorer(PROGRAM_ID)} target="_blank" rel="noreferrer">
        Devnet · program <span className="mono">{short(PROGRAM_ID, 4)}</span>
      </a>
      <Link to={f.to} className="tk-fact" key={k % facts.length}>
        {f.body}
        <Icon name="arrowRight" size={12} />
      </Link>
      <span className="tk-dots" aria-hidden>
        {facts.map((_, i) => (
          <i key={i} className={i === k % facts.length ? 'on' : ''} />
        ))}
      </span>
    </div>
  )
}

function Wallet() {
  const c = useClient()
  const { role, setRole } = useContext(RoleContext)
  const [connected, setConnected] = useState(false)
  const [open, setOpen] = useState(false)
  const [signIn, setSignIn] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', off)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', off)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const dw = useDevWallet()
  const [drip, setDrip] = useState<string | null>(null)
  const [bal, setBal] = useState<{ sol: number; test: bigint } | null>(null)
  useEffect(() => {
    if (!dw.address) return setBal(null)
    let alive = true
    balances(dw.address)
      .then((b) => alive && setBal(b))
      .catch(() => alive && setBal(null))
    return () => {
      alive = false
    }
  }, [dw.address, dw.tick])

  if (dw.address)
    return (
      <div className="wallet" ref={box}>
        <ThemeButton />
        <button className="nav-bal" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
          <span className="num">{bal ? fmtTest(bal.test) : '…'}</span>
          <span className="nav-unit">cUSD</span>
          <span className="nav-caret" aria-hidden>▾</span>
        </button>
        <button className="nav-addr" onClick={() => setOpen((o) => !o)} aria-label="Wallet menu">
          <span className="nav-av real">{dw.address[0]}</span>
          <span className="mono">{short(dw.address)}</span>
        </button>
        {open && (
          <div className="wallet-pop panel milk" role="menu">
            <div className="label" style={{ marginBottom: 10 }}>
              {dw.name} · devnet
            </div>
            <a className="wallet-opt" href={explorer(dw.address)} target="_blank" rel="noreferrer">
              <span className="wdot trader" />
              <span>
                <b>{short(dw.address, 6)}</b>
                <span className="mono muted">{bal ? `${bal.sol.toFixed(3)} SOL` : '…'}</span>
              </span>
              <span className="num">{bal ? fmtTest(bal.test) : '…'}</span>
            </a>
            <div className="wallet-actions">
              <button
                className="btn btn-sm"
                disabled={drip === 'busy'}
                onClick={async () => {
                  setDrip('busy')
                  const r = await requestFaucet(dw.address!)
                  setDrip(r.message)
                  if (r.ok) window.setTimeout(bump, 1500)
                }}
              >
                {drip === 'busy' ? 'Minting…' : 'Get test cUSD'}
              </button>
              <Link className="btn btn-sm" to="/markets" onClick={() => setOpen(false)}>
                Markets
              </Link>
              <button
                className="btn btn-sm"
                onClick={() => {
                  disconnectWallet()
                  setOpen(false)
                }}
              >
                Disconnect
              </button>
            </div>
            {drip && drip !== 'busy' && <p className="muted" style={{ margin: '8px 0 0', fontSize: 13 }}>{drip}</p>}
            {bal && bal.sol < 0.01 && (
              <p className="muted" style={{ margin: '8px 0 0', fontSize: 13 }}>
                You need devnet SOL for fees:{' '}
                <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">
                  faucet.solana.com
                </a>
              </p>
            )}
          </div>
        )}
      </div>
    )

  return (
    <div className="wallet" ref={box}>
        <ThemeButton />
      {!connected ? (
        <button className="nav-pill" onClick={() => setSignIn(true)}>
          Sign in
        </button>
      ) : (
        <>
          <button className="nav-bal" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
            <span className="num">{fmt(c.balance(WALLETS[role]))}</span>
            <span className="nav-unit">cUSD</span>
            <span className="nav-caret" aria-hidden>▾</span>
          </button>
          <button className="nav-addr" onClick={() => setOpen((o) => !o)} aria-label="Wallet menu">
            <span className={`nav-av ${role}`}>
              <Mark seed={WALLETS[role]} />
            </span>
            <span className="mono">{short(WALLETS[role])}</span>
          </button>
        </>
      )}

      {signIn && (
        <SignIn
          onClose={() => setSignIn(false)}
          onPick={(r) => {
            setRole(r)
            setConnected(true)
            setSignIn(false)
          }}
        />
      )}

      {open && connected && (
        <div className="wallet-pop panel milk" role="menu">
          <div className="label" style={{ marginBottom: 10 }}>Demo wallet</div>
          {(['trader', 'creator'] as Role[]).map((r) => (
            <button
              key={r}
              role="menuitemradio"
              aria-checked={role === r}
              className="wallet-opt"
              onClick={() => {
                setRole(r)
                setOpen(false)
              }}
            >
              <span className={`wdot ${r}`} />
              <span>
                <b>{r === 'trader' ? 'Trader' : 'Market creator'}</b>
                <span className="mono muted">{short(WALLETS[r], 6)}</span>
              </span>
              <span className="num">{fmt(c.balance(WALLETS[r]))}</span>
            </button>
          ))}
          <div className="wallet-actions">
            <button className="btn btn-sm" onClick={() => c.reset()}>
              Reset demo
            </button>
            <button
              className="btn btn-sm"
              onClick={() => {
                setConnected(false)
                setOpen(false)
              }}
            >
              Disconnect
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Sign-in modal. Demo wallets drive the simulated markets; browser wallets sign real devnet transactions. */
function SignIn({ onClose, onPick }: { onClose: () => void; onPick: (r: Role) => void }) {
  const c = useClient()
  const dw = useDevWallet()
  const [trying, setTrying] = useState<string | null>(null)
  useEffect(() => {
    if (dw.address) onClose()
  }, [dw.address, onClose])
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    first.current?.focus()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', esc)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', esc)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const found = WALLET_APPS.filter((w) => detected(w.name))
  const [primary, ...others] = found
  const connect = (name: string) => {
    setTrying(name)
    connectWallet(name)
  }

  return createPortal(
    <div className="si-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="si milk si2" role="dialog" aria-modal="true" aria-labelledby="si-title">
        <div className="si-head">
          <h2 id="si-title">Sign in</h2>
          <button className="si-x" onClick={onClose} aria-label="Close">
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="si-cols">
          <PhoneQR />

          <section className="si-side">
            <span className="si-label">On this computer</span>
            {primary ? (
              <button ref={first} className="si-cta" disabled={dw.busy} onClick={() => connect(primary.name)}>
                <span className="si-mono inv">{primary.k}</span>
                {dw.busy && trying === primary.name ? 'Waiting for approval…' : `Continue with ${primary.name}`}
              </button>
            ) : (
              <button ref={first} className="si-cta" onClick={() => onPick('trader')}>
                <span className="si-mono inv">
                  <Icon name="user" size={14} />
                </span>
                Try it as a trader
              </button>
            )}
            {others.map((w) => (
              <button key={w.name} className="si-row" disabled={dw.busy} onClick={() => connect(w.name)}>
                <span className="si-mono">{w.k}</span>
                <b>{dw.busy && trying === w.name ? 'Waiting for approval…' : w.name}</b>
                <Icon name="chevronRight" size={16} className="si-arr" />
              </button>
            ))}
            {(['trader', 'creator'] as Role[])
              .filter((r) => primary || r !== 'trader')
              .map((r) => (
                <button key={r} className="si-row" onClick={() => onPick(r)}>
                  <span className="si-mono">
                    <Icon name={r === 'trader' ? 'user' : 'vault'} size={14} />
                  </span>
                  <b>
                    {r === 'trader' ? 'Test trader' : 'Test market creator'}
                    <small className="mono">{fmt(c.balance(WALLETS[r]))} test</small>
                  </b>
                  <Icon name="chevronRight" size={16} className="si-arr" />
                </button>
              ))}
            {dw.error && <p className="si-err">{dw.error}</p>}
            <div className="si-note">
              <span className="si-note-i" aria-hidden>
                ◎
              </span>
              <span>
                {primary
                  ? 'Set your wallet to devnet. You need a little devnet SOL for fees. Test wallets need nothing.'
                  : 'No Solana wallet in this browser. Test wallets are funded and need no install or seed phrase.'}
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Opens this page inside Phantom's in-app browser on a phone, where the wallet is built in. */
function PhoneQR() {
  const [svg, setSvg] = useState('')
  const [copied, setCopied] = useState(false)
  const here = typeof window !== 'undefined' ? window.location.href : ''
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const link = `https://phantom.app/ul/browse/${encodeURIComponent(here)}?ref=${encodeURIComponent(origin)}`
  const local = /localhost|127\.0\.0\.1/.test(origin)
  useEffect(() => {
    let alive = true
    import('qrcode').then((q) =>
      q.toString(link, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#16140f', light: '#ffffff00' } }).then(
        (s) => alive && setSvg(s),
      ),
    )
    return () => {
      alive = false
    }
  }, [link])
  const copy = () => {
    navigator.clipboard?.writeText(link).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    })
  }
  return (
    <section className="si-qr">
      <div className="si-qr-code" aria-label="QR code that opens Covenant in Phantom on your phone" role="img">
        {svg ? <span dangerouslySetInnerHTML={{ __html: svg }} /> : <span className="sk" />}
      </div>
      <b>Scan with your phone</b>
      <p>It opens Covenant inside Phantom. Approve once, then trade from there.</p>
      <div className="si-qr-actions">
        <span className="si-chip">
          <i className="live-dot" /> {local ? 'Local build: phone can’t reach it' : 'Devnet'}
        </span>
        <button type="button" className="si-chip btn-like" onClick={copy}>
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </section>
  )
}

/** Light / dark switch: the round header control, sun in dark mode, moon in light. */
function ThemeButton() {
  const t = useTheme()
  const next = t === 'dark' ? 'light' : 'dark'
  return (
    <button className="nav-icon theme-btn" onClick={() => setTheme(next)} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      <svg className="t-sun" viewBox="0 0 20 20" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
        <circle cx="10" cy="10" r="3.4" />
        <path d="M10 2.5v1.8M10 15.7v1.8M2.5 10h1.8M15.7 10h1.8M4.7 4.7l1.3 1.3M14 14l1.3 1.3M4.7 15.3L6 14M14 6l1.3-1.3" />
      </svg>
      <svg className="t-moon" viewBox="0 0 20 20" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
        <path d="M16.2 12.4A6.6 6.6 0 0 1 7.6 3.8a6.6 6.6 0 1 0 8.6 8.6z" />
      </svg>
    </button>
  )
}

const NAV: [string, string][] = [
  ['/markets', 'Markets'],
  ['/blinks', 'Blinks'],
  ['/portfolio', 'Portfolio'],
  ['/leaderboard', 'Leaderboard'],
  ['/creators', 'Creators'],
  ['/verify', 'Verify'],
  ['/how', 'How it works'],
]

function Nav() {
  const { pathname } = useLocation()
  // header firms up (denser glass, soft shadow) once the page scrolls under it
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  // phone/tablet menu: closes on navigation and Escape, locks page scroll while open
  const [menu, setMenu] = useState(false)
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => setMenu(false), [pathname])
  useEffect(() => {
    if (!menu) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false)
    document.addEventListener('keydown', onKey)
    document.documentElement.classList.add('menu-open')
    if (sheet.current && !reducedMotion())
      gsap.fromTo(
        sheet.current.querySelectorAll('nav a, p'),
        { autoAlpha: 0, y: 18 },
        { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.04, ease: 'expo.out' },
      )
    return () => {
      document.removeEventListener('keydown', onKey)
      document.documentElement.classList.remove('menu-open')
    }
  }, [menu])
  // underline glides to the active page; fades out where no nav link is active
  const links = useRef<HTMLElement>(null)
  const ind = useRef<HTMLElement>(null)
  useGSAP(
    () => {
      const place = (animate: boolean) => {
        const a = links.current?.querySelector<HTMLElement>('a.active')
        if (!ind.current) return
        if (!a) return gsap.to(ind.current, { autoAlpha: 0, duration: 0.25 })
        const vars = { x: a.offsetLeft, width: a.offsetWidth, autoAlpha: 1 }
        if (!animate || reducedMotion()) gsap.set(ind.current, vars)
        else gsap.to(ind.current, { ...vars, duration: 0.55, ease: 'expo.out' })
      }
      place(gsap.getProperty(ind.current!, 'width') !== 0)
      const onResize = () => place(false)
      window.addEventListener('resize', onResize)
      return () => window.removeEventListener('resize', onResize)
    },
    { dependencies: [pathname] },
  )
  return (
    <header className={`nav ${scrolled ? 'is-scrolled' : ''}`}>
      <div className="nav-inner">
        <Link to="/" className="brand" aria-label="Covenant home">
          <Logo size={26} />
        </Link>
        <nav className="nav-links" aria-label="Primary" ref={links}>
          <i className="nav-ind" aria-hidden ref={ind} />
          {NAV.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/markets'}>
              {label}
            </NavLink>
          ))}
        </nav>
        <Wallet />
        <button
          type="button"
          className={`nav-burger ${menu ? 'open' : ''}`}
          aria-label={menu ? 'Close menu' : 'Open menu'}
          aria-expanded={menu}
          aria-controls="mnav"
          onClick={() => setMenu((v) => !v)}
        >
          <i />
          <i />
        </button>
      </div>
      {menu &&
        createPortal(
          <div className="mnav" id="mnav" ref={sheet} role="dialog" aria-modal="true" aria-label="Menu">
            <nav aria-label="Primary">
              {NAV.map(([to, label], i) => (
                <NavLink key={to} to={to} end={to === '/markets'} onClick={() => setMenu(false)}>
                  <span className="mono">{String(i + 1).padStart(2, '0')}</span>
                  {label}
                </NavLink>
              ))}
            </nav>
            <p className="muted">Devnet only · not regulated insurance · no guaranteed returns</p>
          </div>,
          document.body,
        )}
    </header>
  )
}

function Footer() {
  const top = () => window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })
  return (
    <footer className="footer">
      <div className="wrap">
        {/* closing call to action */}
        <div className="fo-cta">
          <h2 className="fo-head">
            <span className="serif">Put something</span> on the line.
          </h2>
          <div className="fo-cta-r">
            <p className="muted">Take a side on a market whose deadline is backed by money, or back your own.</p>
            <div className="fo-btns">
              <Link to="/markets" className="btn btn-primary">
                Browse markets <Icon name="arrowRight" className="arr" />
              </Link>
              <Link to="/creators" className="btn">
                Back a deadline
              </Link>
            </div>
          </div>
        </div>

        <div className="fo-cols">
          <div className="fo-brand">
            <Link to="/" className="brand" aria-label="Covenant home">
              <Logo size={22} />
            </Link>
            <p className="muted">Creator-funded settlement deadline protection for prediction markets on Solana.</p>
            <a className="fo-status" href={explorer(PROGRAM_ID)} target="_blank" rel="noreferrer">
              <i className="live-dot" /> Live on devnet · <span className="mono">{short(PROGRAM_ID, 4)}</span>
              <Icon name="arrowUpRight" size={12} />
            </a>
          </div>
          <nav className="fo-col" aria-label="Product">
            <span className="label">Product</span>
            <Link to="/markets">Markets</Link>
            <Link to="/blinks">Blinks</Link>
            <Link to="/portfolio">Portfolio</Link>
            <Link to="/creators">Creators</Link>
          </nav>
          <nav className="fo-col" aria-label="Trust">
            <span className="label">Trust</span>
            <Link to="/verify">Verify a reserve</Link>
            <Link to="/leaderboard">Leaderboard</Link>
            <Link to="/how">How it works</Link>
          </nav>
          <div className="fo-col">
            <span className="label">Boundary</span>
            <span>Devnet only</span>
            <span>Not regulated insurance</span>
            <span>No guaranteed returns</span>
          </div>
        </div>

        <div className="fo-bar">
          <span>© 2026 Covenant · Proposal V4 · Solana · Anchor · Pyth</span>
          <span className="fo-bar-r">
            <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
              Charts by TradingView
            </a>
            <button type="button" onClick={top}>
              Back to top ↑
            </button>
          </span>
        </div>
      </div>
    </footer>
  )
}

export function Layout() {
  useEffect(() => {
    restoreWallet()
  }, [])
  const [role, setRole] = useState<Role>('trader')
  const { pathname, hash } = useLocation()
  // every visit starts at the top: before paint, instantly (the page's smooth
  // scrolling would otherwise animate up from the old position), and with the
  // browser's own restore turned off so reloads and back/forward don't jump.
  // A link to a section (#devnet-positions) still lands on that section.
  useLayoutEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    ScrollTrigger.clearScrollMemory('manual')
  }, [])
  useLayoutEffect(() => {
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null
    if (target) target.scrollIntoView({ behavior: 'instant' as ScrollBehavior })
    else window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
  }, [pathname, hash])
  // short fade on every route change; per-element reveals take over from there
  useGSAP(
    () => {
      const main = document.querySelector('#root > main')
      if (!main || reducedMotion()) return
      gsap.fromTo(main, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5, ease: 'power2.out', clearProps: 'opacity,visibility' })
      ScrollTrigger.refresh()
    },
    { dependencies: [pathname] },
  )
  return (
    <RoleContext.Provider value={{ role, setRole }}>
      <Ticker />
      <Nav />
      <Outlet />
      <Footer />
    </RoleContext.Provider>
  )
}
