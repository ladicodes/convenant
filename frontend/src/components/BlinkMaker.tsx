import { useState } from 'react'
import { useClient } from '../lib/store'
import { fmt } from '../lib/units'

/** Creator tool: turn a protected market into a Blink link and post it to X. */
export function BlinkMaker() {
  const c = useClient()
  const open = c.markets().filter((m) => m.guarantee && m.status === 'OPEN')
  const [id, setId] = useState(open[0]?.id ?? '')
  const [amt, setAmt] = useState('5')
  const [copied, setCopied] = useState(false)
  const m = open.find((x) => x.id === id) ?? open[0]
  if (!m) return null
  const g = m.guarantee!
  const origin = window.location.origin
  const blink = `solana-action:${origin}/api/actions/markets/${m.id}?amount=${amt}`
  const text = `${m.question} Covered: +${fmt(g.ratePerUnit)} per unit if it doesn't settle on time.`
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${origin}/markets/${m.id}`)}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(blink)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }
  return (
    <section className="pf-card bl-side">
      <div className="lb-fh">
        <b>Share as a Blink</b>
        <span className="muted">Traders take a side from the post</span>
      </div>
      <label className="bl-step">
        <span className="bl-num">1</span>
        <span className="bl-st">
          <b>Market</b>
          <select value={m.id} onChange={(e) => setId(e.target.value)}>
            {open.map((x) => (
              <option key={x.id} value={x.id}>
                {x.question}
              </option>
            ))}
          </select>
        </span>
      </label>
      <div className="bl-step">
        <span className="bl-num">2</span>
        <span className="bl-st">
          <b>Button amount</b>
          <span className="acq-quick">
            {['1', '5', '10', '25'].map((q) => (
              <button type="button" key={q} aria-pressed={amt === q} onClick={() => setAmt(q)}>
                {q}
              </button>
            ))}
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
      <p className="muted bl-note">The action endpoint goes live with the devnet program. Until then the post links to the market page.</p>
    </section>
  )
}
