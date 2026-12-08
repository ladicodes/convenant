import { useState } from 'react'
import { Link } from 'react-router-dom'
import { explorer } from '../lib/chain'
import { createMarket, type ChainTx, type NewMarket } from '../lib/devnet-core'
import { bump, fmtTest, useDevWallet } from '../lib/wallet'
import { useBalances } from './hooks'
import { Icon } from '../components/Icon'

const ASSETS: NewMarket['asset'][] = ['SOL', 'BTC', 'ETH']
const STRIKE: Record<NewMarket['asset'], string> = { SOL: '200', BTC: '100000', ETH: '3500' }
const COST = 1_000_000n // 1.00 TEST per set, even as the program requires

/** Real create_market on devnet from the reserve builder's numbers. The connected wallet
 *  funds the reserve in the same transaction, so it needs that much TEST. */
export default function CreateOnDevnet({ sets, rate, deadlineIn }: { sets: bigint; rate: bigint; deadlineIn: number }) {
  const w = useDevWallet()
  const bal = useBalances(w.address, w.tick)
  const [asset, setAsset] = useState<NewMarket['asset']>('SOL')
  const [strike, setStrike] = useState(STRIKE.SOL)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<(ChainTx & { market?: string }) | null>(null)

  const reserve = 2n * sets * rate
  const strikeN = Number(strike)
  const short = bal ? bal.test < reserve : false
  const ok = !!w.address && sets > 0n && rate > 0n && strikeN > 0 && !busy && !short

  const go = async () => {
    if (!w.address) return
    setBusy(true)
    setRes(null)
    const r = await createMarket(w.address, {
      asset,
      strike: strikeN,
      deadlineIn,
      costPerSet: COST,
      maxSets: sets,
      benefitPerUnit: rate,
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
          <input
            inputMode="decimal"
            value={strike}
            onChange={(e) => setStrike(e.target.value.replace(/[^\d.]/g, ''))}
            aria-label="Strike price in USD"
          />
        </span>
      </label>
      <p className="cd-note muted">
        Pyth {asset}/USD · 1.00 cUSD per set · your wallet funds {fmtTest(reserve)} cUSD
        {bal && <> · you hold {fmtTest(bal.test)}</>}
      </p>

      <button className="ft-sc-btn cr-fund" disabled={!ok} onClick={go}>
        {busy
          ? 'Waiting for wallet…'
          : !w.address
            ? 'Sign in to fund on devnet'
            : `Create & fund on devnet · ${fmtTest(reserve)}`}
      </button>

      {short && w.address && <p className="cd-msg late-text">Not enough cUSD in this wallet for the reserve.</p>}
      {res && !res.ok && <p className="cd-msg late-text">{res.error}</p>}
      {res?.ok && res.market && (
        <p className="cd-msg ok-text">
          Market created.{' '}
          <Link to={`/devnet/${res.market}`} className="link">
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
