import { useSyncExternalStore } from 'react'
import { RPC_URL, TEST_MINT, TOKEN_DECIMALS } from './chain'

/** The slice of an injected Solana wallet (Phantom, Solflare, Backpack, …) that Covenant uses. */
export interface Injected {
  publicKey?: { toBase58(): string } | null
  connect(opts?: { onlyIfTrusted?: boolean }): Promise<unknown>
  disconnect(): Promise<void>
  signTransaction<T>(tx: T): Promise<T>
  signAllTransactions?<T>(txs: T[]): Promise<T[]>
  on?(event: string, fn: (...a: unknown[]) => void): void
  off?(event: string, fn: (...a: unknown[]) => void): void
}

/** Wallets we look for. `get` reads the object each extension injects into the page. */
export const WALLET_APPS: { name: string; k: string; get: (w: any) => Injected | undefined }[] = [
  { name: 'Phantom', k: 'P', get: (w) => w.phantom?.solana },
  { name: 'Solflare', k: 'S', get: (w) => w.solflare },
  { name: 'Backpack', k: 'B', get: (w) => w.backpack },
  { name: 'Glow', k: 'G', get: (w) => w.glowSolana },
  { name: 'Coinbase Wallet', k: 'C', get: (w) => w.coinbaseSolana },
  { name: 'OKX Wallet', k: 'O', get: (w) => w.okxwallet?.solana },
  { name: 'Magic Eden', k: 'M', get: (w) => w.magicEden?.solana },
  { name: 'Trust Wallet', k: 'T', get: (w) => w.trustwallet?.solana },
  { name: 'Exodus', k: 'E', get: (w) => w.exodus?.solana },
]

export const detected = (name: string) =>
  typeof window !== 'undefined' && !!WALLET_APPS.find((a) => a.name === name)?.get(window)

type State = { name: string | null; address: string | null; busy: boolean; error: string | null; tick: number }
let state: State = { name: null, address: null, busy: false, error: null, tick: 0 }
let provider: Injected | null = null
const subs = new Set<() => void>()
const set = (p: Partial<State>) => {
  state = { ...state, ...p }
  subs.forEach((f) => f())
}

const onChange = () => {
  const a = provider?.publicKey?.toBase58() ?? null
  if (a) set({ address: a, tick: state.tick + 1 })
  else disconnectWallet()
}

export async function connectWallet(name: string) {
  const app = WALLET_APPS.find((a) => a.name === name)
  const p = app?.get(window)
  if (!p) return set({ error: `${name} is not installed in this browser.` })
  set({ busy: true, error: null })
  try {
    await p.connect()
    const address = p.publicKey?.toBase58()
    if (!address) throw new Error('Wallet returned no address.')
    provider = p
    p.on?.('accountChanged', onChange)
    p.on?.('disconnect', onChange)
    localStorage.setItem('covenant.wallet', name)
    set({ name, address, busy: false })
  } catch (e) {
    set({ busy: false, error: (e as Error).message || 'Connection was rejected.' })
  }
}

export async function disconnectWallet() {
  const p = provider
  provider = null
  localStorage.removeItem('covenant.wallet')
  set({ name: null, address: null })
  p?.off?.('accountChanged', onChange)
  p?.off?.('disconnect', onChange)
  await p?.disconnect().catch(() => {})
}

/** Reconnects silently on load if the user connected before and the wallet still trusts the site. */
export async function restoreWallet() {
  const name = localStorage.getItem('covenant.wallet')
  const p = name ? WALLET_APPS.find((a) => a.name === name)?.get(window) : undefined
  if (!name || !p) return
  try {
    await p.connect({ onlyIfTrusted: true })
    const address = p.publicKey?.toBase58()
    if (address) {
      provider = p
      p.on?.('accountChanged', onChange)
      set({ name, address })
    }
  } catch {
    /* not trusted yet: the user connects from the sign-in modal */
  }
}

export const getProvider = () => provider
/** Call after a transaction lands so balances and positions refetch. */
export const bump = () => set({ tick: state.tick + 1 })

export function useDevWallet() {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
  )
}

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const body = await res.json()
  if (body.error) throw new Error(body.error.message)
  return body.result as T
}

/** SOL and cUSD balances of an address, straight from devnet RPC. */
export async function balances(owner: string): Promise<{ sol: number; test: bigint; hasTokenAccount: boolean }> {
  const [sol, toks] = await Promise.all([
    rpc<{ value: number }>('getBalance', [owner, { commitment: 'confirmed' }]),
    rpc<{ value: { account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] }>(
      'getTokenAccountsByOwner',
      [owner, { mint: TEST_MINT }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
    ),
  ])
  const test = toks.value.reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n)
  return { sol: sol.value / 1e9, test, hasTokenAccount: toks.value.length > 0 }
}

export const fmtTest = (v: bigint) => {
  const d = 10n ** BigInt(TOKEN_DECIMALS)
  const cents = (v * 100n) / d
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

/** Asks the site's faucet for test cUSD (rate-limited per wallet). */
export async function requestFaucet(owner: string): Promise<{ ok: boolean; message: string; sig?: string }> {
  try {
    const r = await fetch('/api/faucet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet: owner }),
    })
    const b = (await r.json()) as { signature?: string; error?: string; amount?: string }
    return r.ok ? { ok: true, message: `Sent ${b.amount ?? ''} cUSD`, sig: b.signature } : { ok: false, message: b.error ?? `Faucet answered ${r.status}` }
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }
}
