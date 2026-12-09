import { useEffect, useState } from 'react'
import { loadAmmMarket, loadAmmMarkets, loadHolding, type AmmHolding, type AmmMarket } from '../lib/amm-core'
import { rpcMessage } from '../lib/chain'

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | ({ state: 'ok' } & T)

let cache: { at: number; p: Promise<{ now: number; markets: AmmMarket[] }> } | null = null
const fetchAll = (force = false) => {
  if (force || !cache || Date.now() - cache.at > 10000) cache = { at: Date.now(), p: loadAmmMarkets() }
  return cache.p
}

/** Every pm-AMM cover on devnet. Refetches every 15 s and when `tick` changes (after a transaction). */
export function useAmmMarkets(tick = 0): Load<{ now: number; markets: AmmMarket[] }> {
  const [s, setS] = useState<Load<{ now: number; markets: AmmMarket[] }>>({ state: 'loading' })
  useEffect(() => {
    let alive = true
    const run = (force: boolean) =>
      fetchAll(force)
        .then((r) => alive && setS({ state: 'ok', ...r }))
        .catch((e) => {
          cache = null
          if (alive) setS((p) => (p.state === 'ok' ? p : { state: 'error', message: rpcMessage((e as Error).message) }))
        })
    run(tick > 0)
    const t = window.setInterval(() => run(true), 15000)
    return () => {
      alive = false
      window.clearInterval(t)
    }
  }, [tick])
  return s
}

/** One market, polled every 10 s and after each transaction. */
export function useAmmMarket(address: string, tick = 0): Load<{ now: number; market: AmmMarket | null }> {
  const [s, setS] = useState<Load<{ now: number; market: AmmMarket | null }>>({ state: 'loading' })
  useEffect(() => {
    let alive = true
    const run = () =>
      loadAmmMarket(address)
        .then((r) => alive && setS({ state: 'ok', ...r }))
        .catch((e) => alive && setS((p) => (p.state === 'ok' ? p : { state: 'error', message: rpcMessage((e as Error).message) })))
    run()
    const t = window.setInterval(run, 10000)
    return () => {
      alive = false
      window.clearInterval(t)
    }
  }, [address, tick])
  return s
}

export function useHolding(m: AmmMarket | undefined, owner: string | null, tick: number) {
  const [h, setH] = useState<AmmHolding | null>(null)
  useEffect(() => {
    if (!m || !owner) return setH(null)
    let alive = true
    loadHolding(m, owner)
      .then((x) => alive && setH(x))
      .catch(() => alive && setH(null))
    return () => {
      alive = false
    }
  }, [m?.cover, owner, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  return h
}

/** Seconds since epoch, ticking every second (for countdowns between refetches). */
export function useNow(base: number | undefined) {
  const [offset, setOffset] = useState(0)
  useEffect(() => {
    if (base === undefined) return
    const start = Date.now()
    setOffset(0)
    const t = window.setInterval(() => setOffset(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => window.clearInterval(t)
  }, [base])
  return base === undefined ? Math.floor(Date.now() / 1000) : base + offset
}
