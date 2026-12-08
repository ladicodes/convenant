/**
 * Server routes for the Covenant frontend, written against the web-standard Request/Response so the
 * same code runs as Vite middleware (dev, preview) and as serverless functions (`api/`).
 *
 *   GET  /api/pyth-update?feed=<hex>&t=<unix>   first Pyth update at or after t (holds PYTH_API_KEY)
 *   GET  /api/actions/devnet/<market>           Solana Action metadata for a devnet market (Blink)
 *   POST /api/actions/devnet/<market>?sets=<n>  unsigned acquire_sets transaction for the caller
 *   GET  /actions.json                          maps site links to the action endpoints
 *   POST /api/faucet {wallet}                   mints test cUSD to a wallet (holds FAUCET_SECRET_KEY)
 *
 * Secrets never reach the browser: PYTH_API_KEY and FAUCET_SECRET_KEY are read from the server environment only.
 */
import { AnchorProvider, Program } from '@anchor-lang/core'
import { Connection, Keypair, PublicKey, Transaction } from '@solana/web3.js'
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import { idl, type Covenant } from '../src/lib/covenant-sdk/index'
import { buildAcquireSetsIx, type MarketRef } from '../src/lib/covenant-sdk/builders'

type Env = { PYTH_API_KEY?: string; HERMES_URL?: string; RPC_URL?: string; FAUCET_SECRET_KEY?: string }

const DEVNET = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1'
const ACTION_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Content-Encoding, Accept-Encoding',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': '2.4',
  'X-Blockchain-Ids': DEVNET,
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

let cached: { program: Program<Covenant>; conn: Connection } | null = null
function chain(env: Env) {
  if (cached) return cached
  const conn = new Connection(env.RPC_URL || 'https://api.devnet.solana.com', 'confirmed')
  const ro = Keypair.generate()
  const program = new Program<Covenant>(
    idl as Covenant,
    new AnchorProvider(
      conn,
      { publicKey: ro.publicKey, signTransaction: async (t: unknown) => t, signAllTransactions: async (t: unknown) => t } as never,
      { commitment: 'confirmed' },
    ),
  )
  cached = { program, conn }
  return cached
}

/** First Pyth update at or after `t` for one feed, fetched with the server-held key. */
async function pythUpdate(url: URL, env: Env) {
  const feed = (url.searchParams.get('feed') ?? '').replace(/^0x/, '').toLowerCase()
  const t = Number(url.searchParams.get('t'))
  if (!/^[0-9a-f]{64}$/.test(feed)) return json({ error: 'feed must be a 32-byte hex id' }, 400)
  const now = Math.floor(Date.now() / 1000)
  if (!Number.isInteger(t) || t < now - 30 * 86400 || t > now + 60) return json({ error: 't must be a recent unix time' }, 400)
  if (!env.PYTH_API_KEY)
    return json({ error: 'Settlement is not set up on this server: PYTH_API_KEY is missing.' }, 503)
  const base = (env.HERMES_URL || 'https://pyth.dourolabs.app/hermes').replace(/\/$/, '')
  const r = await fetch(`${base}/v2/updates/price/${t}?ids%5B%5D=${feed}&encoding=base64&parsed=true`, {
    headers: { Authorization: `Bearer ${env.PYTH_API_KEY}` },
  })
  if (!r.ok) return json({ error: `Pyth Hermes answered ${r.status}` }, 502)
  const d = (await r.json()) as {
    binary: { data: string[] }
    parsed?: { price: { price: string; expo: number; publish_time: number }; metadata?: { prev_publish_time?: number } }[]
  }
  const p = d.parsed?.[0]
  return json(
    {
      binary: d.binary.data,
      publishTime: p?.price.publish_time ?? null,
      prevPublishTime: p?.metadata?.prev_publish_time ?? null,
      price: p ? Number(p.price.price) * 10 ** p.price.expo : null,
    },
    200,
    // a historical update never changes once published
    { 'Cache-Control': 'public, max-age=3600' },
  )
}

const usd = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const FEEDS: Record<string, string> = {
  ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d: 'SOL',
  e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43: 'BTC',
  ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace: 'ETH',
}
const hex = (a: number[]) => a.map((b) => b.toString(16).padStart(2, '0')).join('')

async function readMarket(env: Env, address: string) {
  const { program } = chain(env)
  const m = await program.account.market.fetch(new PublicKey(address))
  const g = await program.account.guarantee.fetch(m.guarantee)
  const asset = FEEDS[hex(m.oracleFeedId as number[])] ?? 'Asset'
  const strike = Number(m.thresholdPrice.toString()) * 10 ** m.thresholdExpo
  const obs = Number(m.observationStart.toString())
  const when = new Date(obs * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
  return {
    ref: { creator: m.creator, marketId: BigInt(m.marketId.toString()), collateralMint: m.collateralMint } as MarketRef,
    question: `${asset} at or above $${usd(strike)} at ${when} UTC?`,
    open: 'open' in (m.status as object) && Math.floor(Date.now() / 1000) < Number(m.participationCutoff.toString()),
    cost: Number(m.costPerSet.toString()) / 1e6,
    rate: Number(g.benefitPerUnit.toString()) / 1e6,
    reserve: Number(g.fundedReserve.toString()) / 1e6,
    left: Number(m.maxSets.toString()) - Number(m.issuedSets.toString()),
  }
}

async function action(url: URL, req: Request, env: Env) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: ACTION_HEADERS })
  const address = url.pathname.split('/').pop() ?? ''
  let m
  try {
    m = await readMarket(env, address)
  } catch {
    return json({ message: 'No Covenant market at that address on devnet.' }, 404, ACTION_HEADERS)
  }
  const href = (n: number) => `${url.pathname}?sets=${n}`
  if (req.method === 'GET')
    return json(
      {
        type: 'action',
        icon: `${url.origin}/blink.png`,
        title: m.question,
        description: `Each set is 1 YES + 1 NO for ${usd(m.cost)} TEST. If the result misses its deadline, every set pays +${usd(m.rate * 2)} from a ${usd(m.reserve)} reserve locked on-chain. Devnet.`,
        label: 'Buy sets',
        disabled: !m.open || m.left <= 0,
        ...(m.open ? {} : { error: { message: 'Entry is closed for this market.' } }),
        links: {
          actions: [1, 5, 10].map((n) => ({ type: 'transaction', label: `${n} set${n > 1 ? 's' : ''} · ${usd(n * m.cost)}`, href: href(n) })),
        },
      },
      200,
      ACTION_HEADERS,
    )
  if (req.method !== 'POST') return json({ message: 'Method not allowed' }, 405, ACTION_HEADERS)
  const sets = Math.max(1, Math.min(100, Math.floor(Number(url.searchParams.get('sets') ?? 1))))
  let account: PublicKey
  try {
    account = new PublicKey(((await req.json()) as { account?: string }).account ?? '')
  } catch {
    return json({ message: 'Send the buyer as { "account": "<base58>" }.' }, 400, ACTION_HEADERS)
  }
  if (!m.open) return json({ message: 'Entry is closed for this market.' }, 400, ACTION_HEADERS)
  const { program, conn } = chain(env)
  const ix = await buildAcquireSetsIx(program, m.ref, account, BigInt(sets))
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash()
  const tx = new Transaction({ feePayer: account, blockhash, lastValidBlockHeight }).add(ix)
  return json(
    {
      type: 'transaction',
      transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64'),
      message: `Bought ${sets} set${sets > 1 ? 's' : ''}: ${sets} YES + ${sets} NO, covered if the result is late.`,
    },
    200,
    ACTION_HEADERS,
  )
}

/** Returns a response for the routes above, or null so the caller falls through to the app. */
// ---- Test cUSD faucet ----
const CUSD = new PublicKey('BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b')
const FAUCET_AMOUNT = 1_000_000_000n // 1,000 cUSD (6 decimals)
const FAUCET_COOLDOWN_MS = 10 * 60 * 1000
const lastDrip = new Map<string, number>()

/** Mints test cUSD to a wallet. The faucet key pays the fees and creates the wallet's token account. */
async function faucet(req: Request, env: Env) {
  if (req.method !== 'POST') return json({ error: 'POST {"wallet": "<address>"}' }, 405)
  if (!env.FAUCET_SECRET_KEY) return json({ error: 'The faucet is not set up on this server: FAUCET_SECRET_KEY is missing.' }, 503)
  let wallet: PublicKey
  try {
    const body = (await req.json()) as { wallet?: string }
    wallet = new PublicKey(String(body.wallet ?? ''))
  } catch {
    return json({ error: 'wallet must be a Solana address' }, 400)
  }
  const now = Date.now()
  const prev = lastDrip.get(wallet.toBase58()) ?? 0
  if (now - prev < FAUCET_COOLDOWN_MS)
    return json({ error: `This wallet got cUSD recently. Try again in ${Math.ceil((FAUCET_COOLDOWN_MS - (now - prev)) / 60000)} min.` }, 429)
  const authority = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env.FAUCET_SECRET_KEY)))
  const { conn } = chain(env)
  const to = getAssociatedTokenAddressSync(CUSD, wallet, true)
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash()
  const tx = new Transaction({ feePayer: authority.publicKey, blockhash, lastValidBlockHeight }).add(
    createAssociatedTokenAccountIdempotentInstruction(authority.publicKey, to, wallet, CUSD),
    createMintToInstruction(CUSD, to, authority.publicKey, FAUCET_AMOUNT),
  )
  tx.sign(authority)
  const signature = await conn.sendRawTransaction(tx.serialize())
  const res = await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed')
  if (res.value.err) return json({ error: `Mint failed: ${JSON.stringify(res.value.err)}` }, 502)
  lastDrip.set(wallet.toBase58(), now)
  return json({ signature, amount: '1,000' })
}

export async function handle(req: Request, env: Env): Promise<Response | null> {
  const url = new URL(req.url)
  try {
    if (url.pathname === '/api/pyth-update') return await pythUpdate(url, env)
    if (url.pathname === '/api/faucet') return await faucet(req, env)
    if (url.pathname.startsWith('/api/actions/devnet/')) return await action(url, req, env)
    if (url.pathname === '/actions.json')
      return json(
        { rules: [{ pathPattern: '/devnet/*', apiPath: '/api/actions/devnet/*' }, { pathPattern: '/api/actions/**', apiPath: '/api/actions/**' }] },
        200,
        ACTION_HEADERS,
      )
  } catch (e) {
    return json({ error: (e as Error).message || 'Server error' }, 500, ACTION_HEADERS)
  }
  return null
}
