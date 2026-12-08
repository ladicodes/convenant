import { useState } from 'react'
import { useChainMarkets } from './hooks'
import { fmtTest } from '../lib/wallet'
import { Icon } from '../components/Icon'

/** Creator tool: turn an open devnet market into a Blink. The link points at this site's Solana
 *  Action endpoint, which returns a real acquire_sets transaction for whoever taps it. */
export default function DevnetBlinkMaker() {
  const s = useChainMarkets()
  const open = s.state === 'ok' ? s.markets.filter((m) => m.phase === 'OPEN') : []
  const [addr, setAddr] = useState('')
  const [copied, setCopied] = useState(false)
  const m = open.find((x) => x.address === addr) ?? open[0]

  const origin = window.location.origin
  const local = /localhost|127\.0\.0\.1/.test(origin)
  return (
    <section className="pf-card bl-side">
      <div className="lb-fh">
        <b>Share as a Blink</b>
        <span className="muted">Traders buy straight from the post</span>
      </div>
      {s.state === 'loading' && <span className="sk" style={{ height: 120, display: 'block' }} />}
      {s.state === 'ok' && !m && <p className="muted cr-empty">No open market on devnet to share. Create one above.</p>}
      {m &&
        (() => {
          const action = `${origin}/api/actions/devnet/${m.address}`
          const blink = `solana-action:${action}`
          const page = `${origin}/devnet/${m.address}`
          const text = `${m.question} Covered: +${fmtTest(2n * m.benefitPerUnit)} per set if it doesn't settle on time.`
          const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(page)}`
          const dial = `https://dial.to/?action=${encodeURIComponent(blink)}&cluster=devnet`
          const copy = async () => {
            try {
              await navigator.clipboard.writeText(blink)
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1800)
            } catch {
              setCopied(false)
            }
          }
          return (
            <>
              <label className="bl-step">
                <span className="bl-num">1</span>
                <span className="bl-st">
                  <b>Market</b>
                  <select value={m.address} onChange={(e) => setAddr(e.target.value)}>
                    {open.map((x) => (
                      <option key={x.address} value={x.address}>
                        {x.question}
                      </option>
                    ))}
                  </select>
                </span>
              </label>
              <div className="bl-step">
                <span className="bl-num">2</span>
                <span className="bl-st">
                  <b>Buttons on the post</b>
                  <span className="muted">
                    1, 5 and 10 sets at {fmtTest(m.costPerSet)} TEST each. Each set is 1 YES + 1 NO, covered if late.
                  </span>
                </span>
              </div>
              <div className="bl-url">
                <span className="mono">{blink}</span>
                <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
              </div>
              <a className="si-google bl-post-btn" href={intent} target="_blank" rel="noreferrer">
                Post on X
              </a>
              <p className="muted bl-note">
                {local ? (
                  'This is a local build, so wallets and X can’t reach the action yet. Deploy the site and the same link works as is.'
                ) : (
                  <>
                    The action is live on devnet.{' '}
                    <a className="link" href={dial} target="_blank" rel="noreferrer">
                      Try it on dial.to <Icon name="arrowUpRight" size={11} />
                    </a>
                  </>
                )}
              </p>
            </>
          )
        })()}
    </section>
  )
}
