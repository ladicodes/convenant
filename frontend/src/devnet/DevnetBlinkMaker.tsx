import { useState } from 'react'
import { useChainMarkets } from './hooks'
import { useAmmMarkets } from './ammHooks'
import { marketName } from './AmmMarket'
import { fmtTest } from '../lib/wallet'
import { Icon } from '../components/Icon'

type Shareable = { kind: 'amm' | 'devnet'; address: string; label: string; text: string; buttons: string }

/** Creator tool: turn an open devnet market into a Blink. The link points at this site's Solana
 *  Action endpoint, which returns a real pm-AMM buy (or acquire_sets) transaction for whoever taps it. */
export default function DevnetBlinkMaker() {
  const s = useChainMarkets()
  const a = useAmmMarkets()
  const open: Shareable[] = [
    ...(a.state === 'ok' ? a.markets : [])
      .filter((m) => m.phase === 'open')
      .map((m) => ({
        kind: 'amm' as const,
        address: m.address,
        label: `pm-AMM · ${marketName(m.name)}`,
        text: `${marketName(m.name)} Trade it on the Predict pm-AMM; covered tokens get +${fmtTest(m.benefitPerToken)} each if it doesn't settle on time.`,
        buttons: 'Buy Yes or No for 10 or 25 cUSD at the live pm-AMM price. Buyers cover their tokens on the market page.',
      })),
    ...(s.state === 'ok' ? s.markets : [])
      .filter((m) => m.phase === 'OPEN')
      .map((m) => ({
        kind: 'devnet' as const,
        address: m.address,
        label: m.question,
        text: `${m.question} Covered: +${fmtTest(2n * m.benefitPerUnit)} per set if it doesn't settle on time.`,
        buttons: `1, 5 and 10 sets at ${fmtTest(m.costPerSet)} cUSD each. Each set is 1 YES + 1 NO, covered if late.`,
      })),
  ]
  const [addr, setAddr] = useState('')
  const [copied, setCopied] = useState(false)
  const m = open.find((x) => x.address === addr) ?? open[0]
  const loading = s.state === 'loading' || a.state === 'loading'

  const origin = window.location.origin
  const local = /localhost|127\.0\.0\.1/.test(origin)
  return (
    <section className="pf-card bl-side">
      <div className="lb-fh">
        <b>Share as a Blink</b>
        <span className="muted">Traders buy straight from the post</span>
      </div>
      {loading && !m && <span className="sk" style={{ height: 120, display: 'block' }} />}
      {!loading && !m && <p className="muted cr-empty">No open market on devnet to share. Create one above.</p>}
      {m &&
        (() => {
          const action = `${origin}/api/actions/${m.kind}/${m.address}`
          const blink = `solana-action:${action}`
          const page = `${origin}/${m.kind}/${m.address}`
          const text = m.text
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
                        {x.label}
                      </option>
                    ))}
                  </select>
                </span>
              </label>
              <div className="bl-step">
                <span className="bl-num">2</span>
                <span className="bl-st">
                  <b>Buttons on the post</b>
                  <span className="muted">{m.buttons}</span>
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
