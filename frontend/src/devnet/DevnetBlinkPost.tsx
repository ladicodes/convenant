import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Transaction } from '@solana/web3.js'
import { conn } from '../lib/devnet-core'
import { explorer } from '../lib/chain'
import { bump, getProvider, useDevWallet } from '../lib/wallet'
import { useChainMarkets } from './hooks'
import { Icon } from '../components/Icon'

type ActionMeta = {
  title: string
  description: string
  disabled?: boolean
  error?: { message: string }
  links?: { actions: { label: string; href: string }[] }
}

/**
 * A real Blink, rendered the way a Blink client does: read the Solana Action (GET), show its buttons,
 * and on tap ask the action for a transaction (POST), have the wallet sign it and send it to devnet.
 * `address` picks a market; without one it uses the next open market. With nothing open it shows `fallback`.
 */
export default function DevnetBlinkPost({
  address,
  handle,
  fallback,
}: {
  address?: string
  handle: string
  fallback: ReactNode
}) {
  const s = useChainMarkets()
  const w = useDevWallet()
  const market =
    s.state === 'ok'
      ? (address && s.markets.find((m) => m.address === address)) ||
        s.markets.filter((m) => m.phase === 'OPEN').sort((a, b) => a.deadline - b.deadline)[0]
      : undefined
  const [meta, setMeta] = useState<ActionMeta | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [res, setRes] = useState<{ ok: boolean; text: string; sig?: string } | null>(null)

  useEffect(() => {
    if (!market) return
    let alive = true
    fetch(`/api/actions/devnet/${market.address}`)
      .then((r) => r.json())
      .then((d) => alive && setMeta(d as ActionMeta))
      .catch(() => alive && setMeta(null))
    return () => {
      alive = false
    }
  }, [market?.address]) // eslint-disable-line react-hooks/exhaustive-deps

  if (s.state === 'ok' && !market) return <>{fallback}</>
  if (!market || !meta)
    return (
      <div className="bl-post bl-ghost loading" aria-hidden>
        <span className="sk sk-line" />
        <span className="bl-ghost-l muted">Reading the action…</span>
      </div>
    )

  const tap = async (href: string, label: string) => {
    const p = getProvider()
    if (!w.address || !p)
      return setRes({ ok: false, text: 'Sign in with a devnet wallet (top right) to buy from the post.' })
    setBusy(label)
    setRes(null)
    try {
      const r = await fetch(href, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: w.address }),
      })
      const d = (await r.json()) as { transaction?: string; message?: string }
      if (!r.ok || !d.transaction) throw new Error(d.message ?? `The action answered ${r.status}`)
      const tx = Transaction.from(Uint8Array.from(atob(d.transaction), (c) => c.charCodeAt(0)))
      const signed = await p.signTransaction(tx)
      const sig = await conn.sendRawTransaction(signed.serialize())
      const { blockhash, lastValidBlockHeight } = tx.recentBlockhash
        ? {
            blockhash: tx.recentBlockhash,
            lastValidBlockHeight: tx.lastValidBlockHeight ?? (await conn.getBlockHeight()) + 150,
          }
        : await conn.getLatestBlockhash()
      const c = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed')
      if (c.value.err) throw new Error('The transaction failed on devnet.')
      setRes({ ok: true, text: d.message ?? 'Done.', sig })
      bump()
    } catch (e) {
      const msg = (e as Error).message || 'Something went wrong.'
      setRes({ ok: false, text: /reject|denied|cancel/i.test(msg) ? 'You declined in the wallet.' : msg })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="bl-post">
      <div className="bl-who">
        <span className="bl-av bl-letter">{handle[0]?.toUpperCase() ?? 'C'}</span>
        <span>
          <b>@{handle}</b> <span className="muted">· now</span>
        </span>
      </div>
      <p>{meta.title} Covered if it doesn’t settle on time.</p>
      <div className="bl-card">
        <div className="bl-card-top">
          <span className="mono muted">covenant · devnet</span>
          <span className="tag seal">
            <span className="dot" />
            live action
          </span>
        </div>
        <b className="bl-q">{meta.title}</b>
        <span className="bl-sub">{meta.description}</span>
        {meta.error && <span className="late-text bl-sub">{meta.error.message}</span>}
        <div className="bl-btns bl-btns-3">
          {meta.links?.actions.map((a) => (
            <button
              key={a.href}
              className="bl-yes"
              disabled={meta.disabled || busy !== null}
              onClick={() => tap(a.href, a.label)}
            >
              {busy === a.label ? 'Waiting…' : a.label}
            </button>
          ))}
        </div>
        {res && (
          <span className={`bl-sub ${res.ok ? 'ok-text' : 'late-text'}`} role="status">
            {res.text}{' '}
            {res.sig && (
              <a className="link" href={explorer(res.sig, 'tx')} target="_blank" rel="noreferrer">
                Transaction <Icon name="arrowUpRight" size={11} />
              </a>
            )}
          </span>
        )}
        <Link to={`/devnet/${market.address}`} className="mono muted bl-sub link">
          Open the market
        </Link>
      </div>
    </div>
  )
}
