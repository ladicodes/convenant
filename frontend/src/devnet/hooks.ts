import { useEffect, useState } from 'react'
import { loadMarkets, loadPosition, type ChainMarket, type ChainPosition } from '../lib/devnet-core'
import { balances } from '../lib/wallet'
import { rpcMessage } from '../lib/chain'

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | ({ state: 'ok' } & T)

// one shared fetch per refresh, so several sections on a page don't each hit the RPC
let cache: { at: number; p: Promise<{ now: number; markets: ChainMarket[] }> } | null = null
const fetchMarkets = (force = false) => {
  if (force || !cache || Date.now() - cache.at > 15000) cache = { at: Date.now(), p: loadMarkets() }
  return cache.p
}

/** Every market on devnet. Refetches every 20 s, and when `tick` changes (after a transaction). */
export function useChainMarkets(tick = 0): Load<{ now: number; markets: ChainMarket[] }> {
  const [s, setS] = useState<Load<{ now: number; markets: ChainMarket[] }>>({ state: 'loading' })
  useEffect(() => {
    let alive = true
    const run = (force: boolean) =>
      fetchMarkets(force)
        .then((r) => alive && setS({ state: 'ok', ...r }))
        .catch((e) => {
          cache = null
          if (alive) setS((p) => (p.state === 'ok' ? p : { state: 'error', message: rpcMessage((e as Error).message) }))
        })
    run(tick > 0)
    const t = window.setInterval(() => run(true), 20000)
    return () => {
      alive = false
      window.clearInterval(t)
    }
  }, [tick])
  return s
}

export function usePosition(market: string | undefined, owner: string | null, tick: number) {
  const [p, setP] = useState<ChainPosition | null | undefined>(undefined)
  useEffect(() => {
    if (!market || !owner) return setP(undefined)
    let alive = true
    loadPosition(market, owner)
      .then((x) => alive && setP(x))
      .catch(() => alive && setP(null))
    return () => {
      alive = false
    }
  }, [market, owner, tick])
  return p
}

export function useBalances(owner: string | null, tick: number) {
  const [b, setB] = useState<{ sol: number; test: bigint; hasTokenAccount: boolean } | null>(null)
  useEffect(() => {
    if (!owner) return setB(null)
    let alive = true
    balances(owner)
      .then((x) => alive && setB(x))
      .catch(() => alive && setB(null))
    return () => {
      alive = false
    }
  }, [owner, tick])
  return b
}
