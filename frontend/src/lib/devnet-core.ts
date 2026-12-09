/**
 * Real Covenant program on devnet: decode accounts with the contract's IDL and send instructions
 * built by its SDK, signed by the connected browser wallet. Loaded lazily so the landing page stays light.
 */
import { AnchorProvider, Program } from '@anchor-lang/core'
import { Connection, Keypair, PublicKey, Transaction, type TransactionInstruction } from '@solana/web3.js'
import { idl, marketAddresses, marketPhase, type Covenant, type MarketPhase } from './covenant-sdk/index'
import {
  buildAcquireSetsIx,
  buildClaimBenefitIx,
  buildCreateMarketIx,
  buildExpireIx,
  buildFinalizeIx,
  FINALIZE_COMPUTE_UNITS,
  buildRecoverExcessReserveIx,
  buildRedeemIx,
  buildReleaseReserveIx,
  decodeCovenantError,
  type MarketRef,
} from './covenant-sdk/builders'
import { RPC_URL, rpcMessage, TEST_MINT } from './chain'
import { getProvider } from './wallet'

export const conn = new Connection(RPC_URL, 'confirmed')
const readOnly = Keypair.generate()
const program = new Program<Covenant>(
  idl as Covenant,
  new AnchorProvider(
    conn,
    {
      publicKey: readOnly.publicKey,
      signTransaction: async (t: unknown) => t,
      signAllTransactions: async (t: unknown) => t,
    } as never,
    { commitment: 'confirmed' },
  ),
)

const FEEDS: Record<string, string> = {
  ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d: 'SOL',
  e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43: 'BTC',
  ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace: 'ETH',
}

const big = (v: { toString(): string }) => BigInt(v.toString())
const hex = (a: number[]) => a.map((b) => b.toString(16).padStart(2, '0')).join('')
const key = (o: object) => Object.keys(o)[0]

export type ChainMarket = {
  address: string
  /** Pyth feed id (hex) the market settles against. */
  feed: string
  ref: MarketRef
  creator: string
  marketId: bigint
  asset: string
  question: string
  threshold: number
  phase: MarketPhase
  outcome: 'undecided' | 'yes' | 'no'
  cutoff: number
  observationStart: number
  observationEnd: number
  deadline: number
  costPerSet: bigint
  maxSets: bigint
  issuedSets: bigint
  guarantee: string
  benefitPerUnit: bigint
  requiredReserve: bigint
  fundedReserve: bigint
  totalClaimed: bigint
  releasedAmount: bigint
  guaranteeStatus: 'active' | 'released' | 'triggered'
  collateralVault: string
  guaranteeVault: string
  settlementPrice: number | null
}

export type ChainPosition = {
  yes: bigint
  no: bigint
  deposited: bigint
  redeemed: boolean
  redeemedAmount: bigint
  claimed: boolean
  compensation: bigint
}

const utcShort = (s: number) =>
  new Date(s * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })

/** All markets the program owns, with their guarantees, phased by cluster time (never the browser clock). */
export async function loadMarkets(): Promise<{ now: number; markets: ChainMarket[] }> {
  const [slot, markets, guarantees] = await Promise.all([
    conn.getSlot(),
    program.account.market.all(),
    program.account.guarantee.all(),
  ])
  const now = (await conn.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000)
  const gBy = new Map(guarantees.map((g) => [g.publicKey.toBase58(), g.account]))
  const out: ChainMarket[] = []
  for (const { publicKey, account: m } of markets) {
    const g = gBy.get(m.guarantee.toBase58())
    if (!g) continue
    const asset = FEEDS[hex(m.oracleFeedId as number[])] ?? 'Asset'
    const threshold = Number(big(m.thresholdPrice)) * 10 ** m.thresholdExpo
    const s = m.settlement as { price?: { toString(): string }; expo?: number } | null
    out.push({
      address: publicKey.toBase58(),
      feed: hex(m.oracleFeedId as number[]),
      ref: { creator: m.creator, marketId: big(m.marketId), collateralMint: m.collateralMint },
      creator: m.creator.toBase58(),
      marketId: big(m.marketId),
      asset,
      threshold,
      question: `${asset} at or above $${threshold.toLocaleString('en-US', { minimumFractionDigits: 2 })} at ${utcShort(Number(big(m.observationStart)))} UTC?`,
      phase: marketPhase(m, BigInt(now)),
      outcome: key(m.outcome) as ChainMarket['outcome'],
      cutoff: Number(big(m.participationCutoff)),
      observationStart: Number(big(m.observationStart)),
      observationEnd: Number(big(m.observationEnd)),
      deadline: Number(big(m.settlementDeadline)),
      costPerSet: big(m.costPerSet),
      maxSets: big(m.maxSets),
      issuedSets: big(m.issuedSets),
      guarantee: m.guarantee.toBase58(),
      benefitPerUnit: big(g.benefitPerUnit),
      requiredReserve: big(g.requiredReserve),
      fundedReserve: big(g.fundedReserve),
      totalClaimed: big(g.totalClaimed),
      releasedAmount: big(g.releasedAmount),
      guaranteeStatus: key(g.status) as ChainMarket['guaranteeStatus'],
      collateralVault: m.collateralVault.toBase58(),
      guaranteeVault: g.vault.toBase58(),
      settlementPrice: key(m.status) === 'finalized' && s?.price && typeof s.expo === 'number' ? Number(big(s.price)) * 10 ** s.expo : null,
    })
  }
  const order: Record<MarketPhase, number> = { OPEN: 0, EXPIRABLE: 1, LOCKED: 2, EXPIRED: 3, FINALIZED: 4 }
  out.sort((a, b) => order[a.phase] - order[b.phase] || b.deadline - a.deadline)
  return { now, markets: out }
}

export async function loadPosition(market: string, owner: string): Promise<ChainPosition | null> {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), new PublicKey(market).toBuffer(), new PublicKey(owner).toBuffer()],
    program.programId,
  )
  const p = await program.account.position.fetchNullable(pda)
  if (!p) return null
  return {
    yes: big(p.yesUnits),
    no: big(p.noUnits),
    deposited: big(p.collateralDeposited),
    redeemed: p.collateralRedeemed,
    redeemedAmount: big(p.redeemedAmount),
    claimed: p.compensationClaimed,
    compensation: big(p.compensationAmount),
  }
}

/** Every position this owner holds, one RPC call for all markets. */
export async function loadPositions(markets: string[], owner: string): Promise<Map<string, ChainPosition>> {
  const who = new PublicKey(owner)
  const pdas = markets.map(
    (m) =>
      PublicKey.findProgramAddressSync([Buffer.from('position'), new PublicKey(m).toBuffer(), who.toBuffer()], program.programId)[0],
  )
  const all = await program.account.position.fetchMultiple(pdas)
  const out = new Map<string, ChainPosition>()
  all.forEach((p, i) => {
    if (!p) return
    out.set(markets[i], {
      yes: big(p.yesUnits),
      no: big(p.noUnits),
      deposited: big(p.collateralDeposited),
      redeemed: p.collateralRedeemed,
      redeemedAmount: big(p.redeemedAmount),
      claimed: p.compensationClaimed,
      compensation: big(p.compensationAmount),
    })
  })
  return out
}

export async function tokenBalance(account: string): Promise<bigint> {
  try {
    const b = await conn.getTokenAccountBalance(new PublicKey(account))
    return BigInt(b.value.amount)
  } catch {
    return 0n
  }
}

export type Action = 'acquire' | 'finalize' | 'expire' | 'redeem' | 'claim' | 'release' | 'recover'
export const IX_NAME: Record<Action, string> = {
  acquire: 'acquire_sets',
  finalize: 'finalize',
  expire: 'expire',
  redeem: 'redeem',
  claim: 'claim_benefit',
  release: 'release_reserve',
  recover: 'recover_excess_reserve',
}

export type ChainTx = { ix: string; ok: boolean; sig?: string; error?: string; at: number }

/** Builds the instruction with the contract SDK, has the wallet sign it, sends it and waits for confirmation. */
export async function send(action: Action, m: ChainMarket, owner: string, quantity = 1n): Promise<ChainTx> {
  const at = Date.now()
  const w = getProvider()
  if (!w) return { ix: IX_NAME[action], ok: false, error: 'Connect a wallet first.', at }
  const who = new PublicKey(owner)
  if (action === 'finalize') return finalizeMarket(m, owner)
  try {
    let ix: TransactionInstruction
    if (action === 'acquire') ix = await buildAcquireSetsIx(program, m.ref, who, quantity)
    else if (action === 'expire') ix = await buildExpireIx(program, m.ref, who)
    else if (action === 'redeem') ix = await buildRedeemIx(program, m.ref, who)
    else if (action === 'claim') ix = await buildClaimBenefitIx(program, m.ref, who)
    else if (action === 'release') ix = await buildReleaseReserveIx(program, m.ref, who)
    else ix = await buildRecoverExcessReserveIx(program, m.ref)
    return await submit(IX_NAME[action], ix, who, at)
  } catch (e) {
    return failed(IX_NAME[action], e, at)
  }
}

/** Signs one instruction with the connected wallet, sends it and waits for confirmation. */
async function submit(name: string, ix: TransactionInstruction, who: PublicKey, at: number): Promise<ChainTx> {
  const w = getProvider()
  if (!w) return { ix: name, ok: false, error: 'Connect a wallet first.', at }
  try {
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash()
    const tx = new Transaction({ feePayer: who, blockhash, lastValidBlockHeight }).add(ix)
    const signed = await w.signTransaction(tx)
    const sig = await conn.sendRawTransaction(signed.serialize())
    const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed')
    if (res.value.err) {
      const logs = (await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0 }))?.meta?.logMessages ?? []
      const d = decodeCovenantError({ logs })
      return { ix: name, ok: false, sig, error: d.message ? `${d.name}: ${d.message}` : d.name, at }
    }
    return { ix: name, ok: true, sig, at }
  } catch (e) {
    return failed(name, e, at)
  }
}

/**
 * On-time settlement. The program accepts only the first Pyth update at or after observation_start,
 * fully Wormhole-verified. The site's server fetches that update from Hermes (it holds the API key);
 * the Pyth receiver posts and verifies it, then finalize runs against the posted account. The wallet
 * approves the whole batch once. Anyone can settle: the finalizer gains nothing but pays the fees.
 */
export async function finalizeMarket(m: ChainMarket, owner: string): Promise<ChainTx> {
  const at = Date.now()
  const name = IX_NAME.finalize
  const w = getProvider()
  if (!w) return { ix: name, ok: false, error: 'Connect a wallet first.', at }
  const who = new PublicKey(owner)
  try {
    const r = await fetch(`/api/pyth-update?feed=${m.feed}&t=${m.observationStart}`)
    const u = (await r.json()) as { binary?: string[]; publishTime?: number; prevPublishTime?: number; error?: string }
    if (!r.ok || !u.binary) return { ix: name, ok: false, error: rpcMessage(u.error ?? `Price service answered ${r.status}.`), at }
    if (u.publishTime == null || u.publishTime < m.observationStart)
      return { ix: name, ok: false, error: 'Pyth has no price for the observation window yet. Try again in a few seconds.', at }
    if (u.publishTime > m.observationEnd)
      return { ix: name, ok: false, error: 'Pyth published no price inside the observation window, so this market can only expire.', at }

    const { PythSolanaReceiver } = await import('@pythnetwork/pyth-solana-receiver')
    const wallet = {
      publicKey: who,
      signTransaction: <T,>(t: T) => w.signTransaction(t),
      signAllTransactions: <T,>(ts: T[]) => (w.signAllTransactions ? w.signAllTransactions(ts) : Promise.all(ts.map((t) => w.signTransaction(t)))),
    }
    const receiver = new PythSolanaReceiver({ connection: conn, wallet: wallet as never })
    // keep the posted update: it is the evidence finalize records in market.settlement
    const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: false })
    await builder.addPostPriceUpdates(u.binary)
    await builder.addPriceConsumerInstructions(async (get) => [
      {
        instruction: await buildFinalizeIx(program, m.ref, who, get('0x' + m.feed)),
        signers: [],
        computeUnits: FINALIZE_COMPUTE_UNITS, // tightComputeBudget otherwise starves the consumer
      },
    ])
    const built = await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000, tightComputeBudget: true })
    // the receiver's throwaway accounts sign first, then the wallet approves the batch once
    built.forEach(({ tx, signers }) => signers.length && tx.sign(signers))
    const signed = await wallet.signAllTransactions(built.map((b) => b.tx))
    let sig = ''
    for (const tx of signed) {
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash()
      sig = await conn.sendRawTransaction(tx.serialize())
      const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed')
      if (res.value.err) {
        const logs = (await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0 }))?.meta?.logMessages ?? []
        const d = decodeCovenantError({ logs })
        return { ix: name, ok: false, sig, error: d.message ? `${d.name}: ${d.message}` : d.name, at }
      }
    }
    return { ix: name, ok: true, sig, at }
  } catch (e) {
    return failed(name, e, at)
  }
}

function failed(name: string, e: unknown, at: number): ChainTx {
  const msg = (e as Error)?.message ?? ''
  if (/reject|denied|cancel/i.test(msg)) return { ix: name, ok: false, error: 'You declined in the wallet.', at }
  if (rpcMessage(msg) !== msg) return { ix: name, ok: false, error: rpcMessage(msg), at }
  const d = decodeCovenantError(e)
  return { ix: name, ok: false, error: d.message ? `${d.name}: ${d.message}` : d.name === 'Unknown' ? rpcMessage(msg) : d.name, at }
}

export const FEED_IDS: Record<'SOL' | 'BTC' | 'ETH', string> = Object.fromEntries(
  Object.entries(FEEDS).map(([id, a]) => [a, id]),
) as Record<'SOL' | 'BTC' | 'ETH', string>

export type NewMarket = {
  asset: keyof typeof FEED_IDS
  strike: number // USD, settles Yes if the price is at or above it
  deadlineIn: number // seconds from now until results are due
  costPerSet: bigint
  maxSets: bigint
  benefitPerUnit: bigint
}

/** Creates a market and funds its reserve in one create_market transaction. Timeline matches
 *  the operator CLI: entry closes, 60 s buffer, 300 s price window, results due 900 s after it opens. */
export async function createMarket(owner: string, n: NewMarket): Promise<ChainTx & { market?: string }> {
  const at = Date.now()
  const creator = new PublicKey(owner)
  try {
    const now = BigInt(Math.floor(Date.now() / 1000))
    const deadline = now + BigInt(Math.max(1200, n.deadlineIn))
    const observationStart = deadline - 900n
    const participationCutoff = observationStart - 60n
    const marketId = now // unique per creator per second
    const args = {
      creator,
      marketId,
      collateralMint: new PublicKey(TEST_MINT),
      oracleFeedId: Buffer.from(FEED_IDS[n.asset], 'hex'),
      thresholdPrice: BigInt(Math.round(n.strike * 1e8)),
      thresholdExpo: -8,
      maxConfidenceBps: 100,
      participationCutoff,
      observationStart,
      observationEnd: observationStart + 300n,
      settlementDeadline: deadline,
      costPerSet: n.costPerSet,
      maxSets: n.maxSets,
      benefitPerUnit: n.benefitPerUnit,
    }
    const ix = await buildCreateMarketIx(program, args)
    const tx = await submit('create_market', ix, creator, at)
    const market = marketAddresses(creator, marketId, program.programId).market.toBase58()
    return tx.ok ? { ...tx, market } : tx
  } catch (e) {
    return failed('create_market', e, at)
  }
}
