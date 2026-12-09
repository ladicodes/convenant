import { lazy, Suspense, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useClient } from '../lib/store'
import { fmt } from '../lib/units'
import { Classic } from '../components/Classic'

const DevnetBlinkPost = lazy(() => import('../devnet/DevnetBlinkPost'))
const SITE_RE = /\/(devnet|amm)\/([1-9A-HJ-NP-Za-km-z]{32,44})/

const POST_RE = /^https?:\/\/(www\.)?(x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})/
const SAMPLE = 'https://x.com/solcourt/status/1866123456789012345'

/**
 * Reader flow for Blinks: load a post (paste its link or connect X), see the Blink it carries,
 * tap YES or NO, and the market opens below with that side picked.
 * Creators make Blinks on the Creators page.
 */
export function Blinks() {
  const c = useClient()
  const open = c.markets().filter((m) => m.guarantee && m.status === 'OPEN')
  const m = open[0]
  const [link, setLink] = useState('')
  const [gate, setGate] = useState<'locked' | 'loading' | 'open'>('locked')
  const [via, setVia] = useState<{ kind: 'link' | 'x'; handle: string; address?: string; market?: 'amm' | 'devnet' } | null>(null)
  const [err, setErr] = useState('')
  const [side, setSide] = useState<'YES' | 'NO'>('YES')
  const [tapped, setTapped] = useState(false)
  if (!m) return null
  const g = m.guarantee!
  const asset = m.question.split(' ')[0]

  const load = (v: { kind: 'link' | 'x'; handle: string; address?: string; market?: 'amm' | 'devnet' }) => {
    setErr('')
    setGate('loading')
    window.setTimeout(() => {
      setVia(v)
      setGate('open')
    }, 900)
  }
  const fetchPost = (e?: FormEvent) => {
    e?.preventDefault()
    const own = link.trim().match(SITE_RE)
    if (own) return load({ kind: 'link', handle: 'covenant', address: own[2], market: own[1] as 'amm' | 'devnet' })
    const hit = link.trim().match(POST_RE)
    if (!hit)
      return setErr('That isn’t a post link. Paste an x.com/name/status/… link or a Covenant /amm/… or /devnet/… market link.')
    load({ kind: 'link', handle: hit[3] })
  }
  const tap = (s: 'YES' | 'NO') => {
    setSide(s)
    setTapped(true)
    window.setTimeout(
      () => document.getElementById('bl-open')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      50,
    )
  }
  const reset = () => {
    setGate('locked')
    setVia(null)
    setTapped(false)
  }

  return (
    <main className="page bl">
      <div className="mk-wrap bl-grid">
        <section className="bl-main">
          <span className="bl-tag">Blinks</span>
          <h1>Trade from a post.</h1>
          <p className="muted">
            Load a post that carries a Covenant Blink. Its buttons buy Yes or No on the pm-AMM on devnet straight from the post, signed by your wallet.
          </p>

          <div className="bl-stage">
            {gate !== 'open' ? (
              <div className={`bl-post bl-ghost ${gate === 'loading' ? 'loading' : ''}`} aria-hidden>
                <div className="bl-who">
                  <span className="bl-av sk" />
                  <span className="sk sk-line" style={{ width: 120 }} />
                </div>
                <span className="sk sk-line" />
                <span className="sk sk-line" style={{ width: '70%' }} />
                <div className="bl-card">
                  <span className="sk sk-line" style={{ width: '60%' }} />
                  <div className="bl-btns">
                    <span className="sk" />
                    <span className="sk" />
                  </div>
                </div>
                <span className="bl-ghost-l muted">
                  {gate === 'loading' ? 'Loading the post…' : 'The post shows up here'}
                </span>
              </div>
            ) : (
              <Suspense fallback={null}>
                <DevnetBlinkPost
                  address={via!.address}
                  kind={via!.market}
                  handle={via!.handle}
                  fallback={
                    <div className="bl-post">
                      <div className="bl-who">
                        <span className="bl-av bl-letter">{via!.handle[0].toUpperCase()}</span>
                        <span>
                          <b>@{via!.handle}</b> <span className="muted">· 12m</span>
                        </span>
                      </div>
                      <p>
                        {m.question} Covered: +{fmt(g.ratePerUnit)} per unit if it doesn’t settle on time.
                      </p>
                      <div className="bl-card">
                        <div className="bl-card-top">
                          <span className="mono muted">covenant · {asset}</span>
                          <span className="tag seal">
                            <span className="dot" />
                            covered
                          </span>
                        </div>
                        <b className="bl-q">{m.question}</b>
                        <span className="mono bl-sub">
                          +{fmt(g.ratePerUnit)}/unit if late · reserve {fmt(g.reserve)} locked
                        </span>
                        <div className="bl-btns">
                          <button className="bl-yes" onClick={() => tap('YES')}>
                            YES · 5
                          </button>
                          <button className="bl-no" onClick={() => tap('NO')}>
                            NO · 5
                          </button>
                        </div>
                      </div>
                    </div>
                  }
                />
              </Suspense>
            )}
          </div>
        </section>

        <aside className="bl-side">
          <div className="lb-fh">
            <b>Load a post</b>
            {gate === 'open' ? (
              <button className="bl-sample" onClick={reset}>
                Use another post
              </button>
            ) : (
              <span className="muted">1 step</span>
            )}
          </div>

          {gate === 'open' ? (
            <div className="bl-fetched">
              <span className="bl-ok">
                <Icon name="check" size={14} />
              </span>
              <span>
                <b>{via!.kind === 'x' ? 'Connected to X as @you' : `Post by @${via!.handle} loaded`}</b>
                <span className="muted">Buy from the post. Your wallet signs; the program does the rest.</span>
              </span>
            </div>
          ) : (
            <>
              <form className="bl-fetch" onSubmit={fetchPost}>
                <label htmlFor="bl-link">Post link</label>
                <div className="bl-fetch-row">
                  <input
                    id="bl-link"
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    placeholder="x.com/name/status/… or an /amm/… link"
                    inputMode="url"
                    autoComplete="off"
                    disabled={gate === 'loading'}
                  />
                  <button className="btn btn-seal" disabled={gate === 'loading' || !link.trim()}>
                    Fetch
                  </button>
                </div>
                {err && <span className="late-text bl-err">{err}</span>}
                <button type="button" className="bl-sample" onClick={() => setLink(SAMPLE)}>
                  Use a sample post
                </button>
              </form>
              <div className="bl-divider muted">
                <span>or</span>
              </div>
              <div className="bl-connect">
                <span className="muted">Open Blinks straight from your timeline.</span>
                <button
                  className="si-google"
                  onClick={() => load({ kind: 'x', handle: 'you' })}
                  disabled={gate === 'loading'}
                >
                  {gate === 'loading' ? 'Loading…' : 'Connect X'}
                </button>
              </div>
            </>
          )}

          <p className="muted bl-note">
            The post is drawn here; its buttons are the real Solana Action on devnet. Making a Blink for your own
            market? <Link to="/creators">Share it from Creators</Link>.
          </p>
        </aside>
      </div>

      {tapped && gate === 'open' && (
        <section id="bl-open" className="bl-open">
          <Classic id={m.id} side={side} setSide={setSide} />
        </section>
      )}
    </main>
  )
}
