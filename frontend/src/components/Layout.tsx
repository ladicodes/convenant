import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom'
import { RoleContext, clock, short, useClient } from '../lib/store'
import { WALLETS } from '../lib/sim'
import type { Market, Role } from '../lib/types'
import { fmt } from '../lib/units'
import { useNow } from './ui'
import { Mark } from './CreatorRow'
import { Icon } from './Icon'
import { PROGRAM_ID, explorer } from '../lib/chain'
import { WALLET_APPS, balances, connectWallet, detected, disconnectWallet, fmtTest, restoreWallet, useDevWallet } from '../lib/wallet'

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

  const other: Role = role === 'trader' ? 'creator' : 'trader'

  if (dw.address)
    return (
      <div className="wallet" ref={box}>
        <button className="nav-bal" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
          <span className="num">{bal ? fmtTest(bal.test) : '…'}</span>
          <span className="nav-unit">TEST</span>
          <span className="nav-caret" aria-hidden>▾</span>
        </button>
        <button className="nav-addr" onClick={() => setOpen((o) => !o)} aria-label="Wallet menu">
          <span className="nav-av real">{dw.address[0]}</span>
          <span className="mono">{short(dw.address)}</span>
        </button>
        {open && (
          <div className="wallet-pop panel" role="menu">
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
              <Link className="btn btn-sm" to="/markets" onClick={() => setOpen(false)}>
                Devnet markets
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
          </div>
        )}
      </div>
    )

  return (
    <div className="wallet" ref={box}>
      <button
        className={`nav-icon ${role}`}
        onClick={() => setRole(other)}
        aria-label={`Acting as ${role}. Switch to ${other}.`}
        title={`Acting as ${role} · switch to ${other}`}
      >
        {role === 'trader' ? (
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
            <circle cx="10" cy="7" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M3.5 17c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
            <rect x="3" y="6" width="14" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M7 6V4.5h6V6M3 10h14" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        )}
      </button>

      {!connected ? (
        <button className="nav-pill" onClick={() => setSignIn(true)}>
          Sign in
        </button>
      ) : (
        <>
          <button className="nav-bal" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
            <span className="num">{fmt(c.balance(WALLETS[role]))}</span>
            <span className="nav-unit">TEST</span>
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
        <div className="wallet-pop panel" role="menu">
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

  return createPortal(
    <div className="si-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="si" role="dialog" aria-modal="true" aria-labelledby="si-title">
        <div className="si-head">
          <h2 id="si-title">Sign in</h2>
          <button className="si-x" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>

        <div className="si-body">
          <section className="si-demo">
            <span className="si-label">Try the demo</span>
            <p>Pick a funded test wallet. Nothing to install, no seed phrase.</p>
            {(['trader', 'creator'] as Role[]).map((r, i) => (
              <button key={r} ref={i === 0 ? first : undefined} className="si-opt big" onClick={() => onPick(r)}>
                <span className={`si-ico ${r}`}>
                  <Icon name={r === 'trader' ? 'user' : 'vault'} size={18} />
                </span>
                <span className="si-txt">
                  <b>{r === 'trader' ? 'Trader' : 'Market creator'}</b>
                  <span className="mono">
                    {short(WALLETS[r], 4)} · {fmt(c.balance(WALLETS[r]))} test
                  </span>
                </span>
                <Icon name="chevronRight" className="si-arr" />
              </button>
            ))}
          </section>

          <section className="si-apps">
            <span className="si-label">On this device</span>
            <button className="si-google" disabled title="Needs an embedded-wallet provider, added with the devnet program">
              <span className="si-g" aria-hidden>
                G
              </span>
              Continue with Google
              <span className="tag">Soon</span>
            </button>
            <div className="si-list">
              {WALLET_APPS.map((w) => {
                const found = detected(w.name)
                return (
                  <button
                    key={w.name}
                    className="si-opt"
                    disabled={!found || dw.busy}
                    title={found ? `Connect ${w.name} on devnet` : `${w.name} is not installed in this browser`}
                    onClick={() => {
                      setTrying(w.name)
                      connectWallet(w.name)
                    }}
                  >
                    <span className="si-ico app">{w.k}</span>
                    <span className="si-txt">
                      <b>{w.name}</b>
                      {found && <span className="mono ok-text">detected</span>}
                    </span>
                    <span className="tag">{dw.busy && trying === w.name ? 'Connecting…' : found ? 'Devnet' : 'Not installed'}</span>
                  </button>
                )
              })}
            </div>
            {dw.error && <p className="late-text si-err">{dw.error}</p>}
            <div className="si-note">
              <span className="live-dot" />
              <span>Set your wallet to devnet. You need a little devnet SOL for fees and TEST tokens from the deployer. No wallet? Use a demo wallet on the left.</span>
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function Nav() {
  return (
    <header className="nav">
      <div className="nav-inner">
        <Link to="/" className="brand" aria-label="Covenant home">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden>
            <circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="16" cy="16" r="7" fill="none" stroke="var(--seal)" strokeWidth="1.4" strokeDasharray="2 2" />
            <path d="M16 3v5" stroke="var(--seal)" strokeWidth="1.4" />
          </svg>
          <span>COVENANT</span>
        </Link>
        <nav className="nav-links" aria-label="Primary">
          <NavLink to="/markets" end>
            Markets
          </NavLink>
          <NavLink to="/blinks">Blinks</NavLink>
          <NavLink to="/portfolio">Portfolio</NavLink>
          <NavLink to="/leaderboard">Leaderboard</NavLink>
          <NavLink to="/creators">Creators</NavLink>
          <NavLink to="/verify">Verify</NavLink>
          <NavLink to="/how">How it works</NavLink>
        </nav>
        <Wallet />
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="foot-big">
          <span className="serif">Put something</span> on the line.
        </div>
        <div className="foot-grid">
          <div>
            <div className="label">Covenant</div>
            <p className="muted">Creator-funded settlement deadline protection for prediction markets on Solana.</p>
          </div>
          <div>
            <div className="label">Product</div>
            <Link to="/markets">Markets</Link>
            <Link to="/verify">Independent read</Link>
            <Link to="/portfolio">Portfolio</Link>
            <Link to="/creators">Creators</Link>
            <Link to="/leaderboard">Leaderboard</Link>
            <Link to="/blinks">Blinks</Link>
            <Link to="/how">How it works</Link>
          </div>
          <div>
            <div className="label">Boundary</div>
            <span className="muted">Devnet only</span>
            <span className="muted">Not regulated insurance</span>
            <span className="muted">No guaranteed returns</span>
          </div>
          <div>
            <div className="label">Build</div>
            <span className="muted mono">Proposal V4</span>
            <span className="muted mono">Solana · Anchor · Pyth</span>
            <span className="muted mono">Dec 2026</span>
            <a className="muted" href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
              Charts by TradingView
            </a>
          </div>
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
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <RoleContext.Provider value={{ role, setRole }}>
      <Ticker />
      <Nav />
      <Outlet />
      <Footer />
    </RoleContext.Provider>
  )
}
