import { useState } from 'react'
import { Link } from 'react-router-dom'
import { explorer } from '../lib/chain'
import { ONE, createAmmMarket, type NewAmmMarket } from '../lib/amm-core'
import type { ChainTx } from '../lib/devnet-core'
import { bump, fmtTest, useDevWallet } from '../lib/wallet'
import { useBalances } from './hooks'
import { Icon } from '../components/Icon'

const ASSETS: NewAmmMarket['asset'][] = ['SOL', 'BTC', 'ETH']
const STRIKE: Record<NewAmmMarket['asset'], string> = { SOL: '200', BTC: '100000', ETH: '3500' }

/**
 * Creates a real Predict pm-AMM market through Covenant (Covenant's PDA holds its resolution authority),
 * funds the deadline reserve from the builder's numbers, and seeds the pool. `sets` covered positions
 * = 2 x sets outcome tokens (Yes + No); `rate` = benefit per token; results are due `deadlineIn` from now.
 */
export default function CreateAmm({ sets, rate, deadlineIn }: { sets: bigint; rate: bigint; deadlineIn: number }) {
  const w = useDevWallet()
  const bal = useBalances(w.address, w.tick)
  const [asset, setAsset] = useState<NewAmmMarket['asset']>('SOL')
  const [strike, setStrike] = useState(STRIKE.SOL)
  const [liq, setLiq] = useState('100')
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<(ChainTx & { market?: string }) | null>(null)

  const maxCovered = 2n * sets * ONE
  const reserve = 2n * sets * rate
  const liquidity = BigInt(Math.max(0, Math.floor(Number(liq) || 0))) * ONE
  const need = reserve + liquidity
  const strikeN = Number(strike)
  const short = bal ? bal.test < need : false
  const ok = !!w.address && sets > 0n && rate > 0n && strikeN > 0 && liquidity >= ONE && !busy && !short

  const go = async () => {
    if (!w.address) return
    setBusy(true)
    setRes(null)
    const r = await createAmmMarket(w.address, {
      asset,
      strike: strikeN,
      closesIn: Math.max(420, deadlineIn - 940),
      benefitPerToken: rate,
      maxCovered,
      liquidity,
      initialPriceBps: 5000,
    })
    setRes(r)
    setBusy(false)
    if (r.ok) bump()
  }

  return (
    <div className="cd">
      <div className="cd-row">
        <span className="cd-k">Asset</span>
        <span className="cd-seg">
          {ASSETS.map((a) => (
            <button
              key={a}
              className={a === asset ? 'on' : ''}
              onClick={() => {
                setAsset(a)
                setStrike(STRIKE[a])
              }}
            >
              {a}
            </button>
          ))}
        </span>
      </div>
      <label className="cd-row">
        <span className="cd-k">Yes if price at or above</span>
        <span className="cd-in">
          $
          <input inputMode="decimal" value={strike} onChange={(e) => setStrike(e.target.value.replace(/[^\d.]/g, ''))} aria-label="Strike price in USD" />
        </span>
      </label>
      <label className="cd-row">
        <span className="cd-k">Seed pm-AMM liquidity</span>
        <span className="cd-in">
          <input inputMode="numeric" value={liq} onChange={(e) => setLiq(e.target.value.replace(/[^\d]/g, ''))} aria-label="Liquidity in cUSD" /> cUSD
        </span>
      </label>
      <p className="cd-note muted">
        Pyth {asset}/USD · traded on the Predict pm-AMM · reserve {fmtTest(reserve)} + liquidity {fmtTest(liquidity)} = {fmtTest(need)} cUSD
        {bal && <> · you hold {fmtTest(bal.test)}</>}. You earn 1% of every swap.
      </p>

      <button className="ft-sc-btn cr-fund" disabled={!ok} onClick={go}>
        {busy ? 'Waiting for wallet…' : !w.address ? 'Sign in to create on devnet' : `Create pm-AMM market · ${fmtTest(need)} cUSD`}
      </button>

      {short && w.address && <p className="cd-msg late-text">Not enough cUSD. Use “Get test cUSD” in the wallet menu.</p>}
      {res && !res.ok && <p className="cd-msg late-text">{res.error}</p>}
      {res?.ok && res.market && (
        <p className="cd-msg ok-text">
          pm-AMM market created and reserve locked.{' '}
          <Link to={`/amm/${res.market}`} className="link">
            Open it
          </Link>{' '}
          ·{' '}
          <a href={explorer(res.sig!, 'tx')} target="_blank" rel="noreferrer" className="link">
            Transaction <Icon name="arrowUpRight" size={11} />
          </a>
        </p>
      )}
    </div>
  )
}
