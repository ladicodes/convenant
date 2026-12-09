/**
 * Covenant x Predict pm-AMM on devnet: read covers and their pm-AMM markets, quote swaps by simulating
 * them against the real pm-AMM program, and send every action signed by the connected browser wallet.
 */
import { AnchorProvider, Program } from '@anchor-lang/core'
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
  type TransactionInstruction,
} from '@solana/web3.js'
import { idl, type Covenant } from './covenant-sdk/index'
import { decodeCovenantError } from './covenant-sdk/builders'
import {
  PM_PROTOCOL_DAO,
  SwapDirection,
  ammBenefit,
  ammPositionPda,
  ammRequiredReserve,
  buildClaimAmmBenefitIx,
  buildCollectAmmFeesIx,
  buildCoverIx,
  buildCreateAmmMarketIx,
  buildExpireAmmIx,
  buildFinalizeAmmIx,
  buildReleaseAmmReserveIx,
  buildResolveAmmLateIx,
  buildUncoverIx,
  buildWithdrawCoveredIx,
  coverAddresses,
  parsePmMarket,
  pmAddresses,
  pmClaimWinningsIx,
  parsePmLpPosition,
  pmClaimLpResidualsIx,
  pmDepositLiquidityIx,
  pmLpPositionPda,
  pmPendingResiduals,
  pmSwapIx,
  pmWithdrawLiquidityIx,
} from './covenant-sdk/amm'
import { COLLATERAL_MINT, rpcMessage, TOKEN_DECIMALS } from './chain'
import { conn, FEED_IDS, type ChainTx } from './devnet-core'
import { getProvider } from './wallet'

export { SwapDirection, ammBenefit, ammRequiredReserve }

const readOnly = Keypair.generate()
export const program = new Program<Covenant>(
  idl as Covenant,
  new AnchorProvider(
    conn,
    { publicKey: readOnly.publicKey, signTransaction: async (t: unknown) => t, signAllTransactions: async (t: unknown) => t } as never,
    { commitment: 'confirmed' },
  ),
)

export const MINT = new PublicKey(COLLATERAL_MINT)
export const ONE = 10n ** BigInt(TOKEN_DECIMALS)
const CU = () => ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 })
const PRIORITY = () => ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 })
const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true)
const big = (v: { toString(): string }) => BigInt(v.toString())
const key = (o: object) => Object.keys(o)[0]
const hex = (a: number[]) => a.map((b) => b.toString(16).padStart(2, '0')).join('')
const ASSETS: Record<string, string> = Object.fromEntries(Object.entries(FEED_IDS).map(([a, id]) => [id, a]))

export type AmmPhase = 'open' | 'locked' | 'settled' | 'expired'

export type AmmMarket = {
  /** pm-AMM market address: the id used in URLs. */
  address: string
  cover: string
  ammMarketId: bigint
  name: string
  creator: string
  feed: string
  asset: string
  threshold: number
  cutoff: number
  observationStart: number
  observationEnd: number
  deadline: number
  benefitPerToken: bigint
  maxCovered: bigint
  coveredTotal: bigint
  requiredReserve: bigint
  fundedReserve: bigint
  totalClaimed: bigint
  releasedAmount: bigint
  guaranteeStatus: 'active' | 'released' | 'triggered'
  status: 'open' | 'finalized' | 'expired'
  phase: AmmPhase
  outcome: 'undecided' | 'yes' | 'no'
  ammResolved: boolean
  settlementPrice: number | null
  /** Publish time (unix s) of the Pyth price the market was settled from; null if unsettled. */
  settledAt: number | null
  /** pm-AMM curve price of YES (0..1); 1 or 0 once the pm-AMM is resolved; null before liquidity. */
  yesPrice: number | null
  yesMint: string
  noMint: string
  /** pm-AMM per-share residual accumulators (I80F48 bits), for LP residual math. */
  cumYesPerShare: bigint
  cumNoPerShare: bigint
  feeVault: string
  reserveVault: string
  /** Resolution authority stored on the pm-AMM market, and the Covenant PDA it must equal. */
  pmAuthority: string | null
  expectedAuthority: string
}

function phaseOf(status: AmmMarket['status'], cutoff: number, now: number): AmmPhase {
  if (status === 'finalized') return 'settled'
  if (status === 'expired') return 'expired'
  return now >= cutoff ? 'locked' : 'open'
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toMarket(publicKey: PublicKey, a: any, pmData: Buffer | null, now: number): AmmMarket {
    const pm = pmData ? parsePmMarket(pmData) : null
    const feed = hex(a.oracleFeedId as number[])
    const status = key(a.status) as AmmMarket['status']
    const threshold = Number(big(a.thresholdPrice)) * 10 ** a.thresholdExpo
    const c = coverAddresses(a.pmMarket, program.programId)
    const m: AmmMarket = {
      address: a.pmMarket.toBase58(),
      cover: publicKey.toBase58(),
      ammMarketId: big(a.ammMarketId),
      name: pm?.name ?? 'pm-AMM market',
      creator: a.creator.toBase58(),
      feed,
      asset: ASSETS[feed] ?? 'Asset',
      threshold,
      cutoff: Number(big(a.participationCutoff)),
      observationStart: Number(big(a.observationStart)),
      observationEnd: Number(big(a.observationEnd)),
      deadline: Number(big(a.settlementDeadline)),
      benefitPerToken: big(a.benefitPerToken),
      maxCovered: big(a.maxCovered),
      coveredTotal: big(a.coveredTotal),
      requiredReserve: big(a.requiredReserve),
      fundedReserve: big(a.fundedReserve),
      totalClaimed: big(a.totalClaimed),
      releasedAmount: big(a.releasedAmount),
      guaranteeStatus: key(a.guaranteeStatus) as AmmMarket['guaranteeStatus'],
      status,
      phase: phaseOf(status, Number(big(a.participationCutoff)), now),
      outcome: key(a.outcome) as AmmMarket['outcome'],
      ammResolved: a.ammResolved,
      settlementPrice: a.settlement.publishTime.toString() !== '0' ? Number(big(a.settlement.price)) * 10 ** a.settlement.expo : null,
      settledAt: a.settlement.publishTime.toString() !== '0' ? Number(big(a.settlement.publishTime)) : null,
      // A resolved pm-AMM pays 1 per winning token: show that instead of the frozen curve price.
      yesPrice: a.ammResolved ? (key(a.outcome) === 'yes' ? 1 : 0) : (pm?.yesPrice ?? null),
      yesMint: a.yesMint.toBase58(),
      noMint: a.noMint.toBase58(),
      cumYesPerShare: pm?.cumYesPerShare ?? 0n,
      cumNoPerShare: pm?.cumNoPerShare ?? 0n,
      feeVault: c.feeVault.toBase58(),
      reserveVault: a.reserveVault.toBase58(),
      pmAuthority: pm ? pm.authority.toBase58() : null,
      expectedAuthority: c.authority.toBase58(),
    }
    return m
}

/** Every pm-AMM cover on devnet, newest first, joined with its live pm-AMM market state. */
export async function loadAmmMarkets(): Promise<{ now: number; markets: AmmMarket[] }> {
  const [covers, slot] = await withRetry(() => Promise.all([program.account.ammCover.all(), conn.getSlot('confirmed')]))
  const now = (await conn.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000)
  const pms = covers.length
    ? await conn.getMultipleAccountsInfo(covers.map((c) => c.account.pmMarket), 'confirmed')
    : []
  const markets = covers.map(({ publicKey, account: a }, i) => toMarket(publicKey, a, pms[i] ? Buffer.from(pms[i]!.data) : null, now))
  markets.sort((x, y) => Number(y.ammMarketId - x.ammMarketId))
  return { now, markets }
}

/** One market by its pm-AMM address: two account reads, no program scan. */
export async function loadAmmMarket(pmMarket: string): Promise<{ now: number; market: AmmMarket | null }> {
  const pm = new PublicKey(pmMarket)
  const c = coverAddresses(pm, program.programId)
  const [infos, slot] = await withRetry(() => Promise.all([conn.getMultipleAccountsInfo([c.cover, pm], 'confirmed'), conn.getSlot('confirmed')]))
  const now = (await conn.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000)
  if (!infos[0]) return { now, market: null }
  const a = program.coder.accounts.decode('ammCover', infos[0].data)
  return { now, market: toMarket(c.cover, a, infos[1] ? Buffer.from(infos[1].data) : null, now) }
}

export type AmmHolding = {
  /** Tokens in the wallet (tradable). */
  walletYes: bigint
  walletNo: bigint
  /** Tokens locked in Covenant's escrow (covered). */
  coveredYes: bigint
  coveredNo: bigint
  benefitClaimed: boolean
  benefitAmount: bigint
  tokensWithdrawn: boolean
  hasPosition: boolean
  collateral: bigint
  /** pm-AMM LP shares (raw I80F48 bits) and the cUSD deposited for them; 0 if not an LP. */
  lpShares: bigint
  lpDeposited: bigint
  /** YES + NO residuals the LP can claim now. */
  lpPending: bigint
  /** The same residuals by side, for showing what a resolved pool claim pays. */
  lpPendingYes: bigint
  lpPendingNo: bigint
}

/** Retries public-RPC rate limits (429) with backoff before giving up. */
async function withRetry<T>(f: () => Promise<T>, tries = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f()
    } catch (e) {
      if (i >= tries - 1 || !/429|Too Many/i.test(String((e as Error)?.message))) throw e
      await new Promise((r) => setTimeout(r, 600 * 2 ** i))
    }
  }
}

/** SPL token amounts of several accounts in one RPC call. A missing account is 0; an RPC error throws. */
async function tokenAmounts(keys: PublicKey[]): Promise<bigint[]> {
  const infos = await withRetry(() => conn.getMultipleAccountsInfo(keys, 'confirmed'))
  return infos.map((a) => (a && a.data.length >= 72 ? Buffer.from(a.data).readBigUInt64LE(64) : 0n))
}
const tokenAmount = async (k: PublicKey) => (await tokenAmounts([k]))[0]

export async function loadHolding(m: AmmMarket, owner: string): Promise<AmmHolding> {
  const who = new PublicKey(owner)
  const pos = ammPositionPda(new PublicKey(m.cover), who, program.programId)
  const keys = [ata(new PublicKey(m.yesMint), who), ata(new PublicKey(m.noMint), who), ata(MINT, who), pos, pmLpPositionPda(new PublicKey(m.address), who)]
  const infos = await withRetry(() => conn.getMultipleAccountsInfo(keys, 'confirmed'))
  const amt = (i: number) => (infos[i] && infos[i]!.data.length >= 72 ? Buffer.from(infos[i]!.data).readBigUInt64LE(64) : 0n)
  const p = infos[3] ? program.coder.accounts.decode('ammPosition', infos[3].data) : null
  const lp = infos[4] ? parsePmLpPosition(Buffer.from(infos[4].data)) : null
  const res = lp ? pmPendingResiduals(m, lp) : { yes: 0n, no: 0n }
  return {
    lpShares: lp?.shares ?? 0n,
    lpDeposited: lp?.collateralDeposited ?? 0n,
    lpPending: res.yes + res.no,
    lpPendingYes: res.yes,
    lpPendingNo: res.no,
    walletYes: amt(0),
    walletNo: amt(1),
    collateral: amt(2),
    hasPosition: !!p,
    coveredYes: p ? big(p.yesCovered) : 0n,
    coveredNo: p ? big(p.noCovered) : 0n,
    benefitClaimed: p?.benefitClaimed ?? false,
    benefitAmount: p ? big(p.benefitAmount) : 0n,
    tokensWithdrawn: p?.tokensWithdrawn ?? false,
  }
}

/** Every cover position of `owner`, for the portfolio. */
export async function loadAmmPositions(owner: string) {
  const who = new PublicKey(owner)
  const rows = await program.account.ammPosition.all([{ memcmp: { offset: 8 + 32, bytes: who.toBase58() } }])
  return rows.map((r) => ({
    cover: r.account.cover.toBase58(),
    yes: big(r.account.yesCovered),
    no: big(r.account.noCovered),
    benefitClaimed: r.account.benefitClaimed,
    benefitAmount: big(r.account.benefitAmount),
    tokensWithdrawn: r.account.tokensWithdrawn,
  }))
}

// ---- transactions ----

const ref = (m: AmmMarket) => ({ ammMarketId: m.ammMarketId, collateralMint: MINT })

function failed(name: string, e: unknown, at: number): ChainTx {
  const msg = (e as Error)?.message ?? ''
  if (/reject|denied|cancel/i.test(msg)) return { ix: name, ok: false, error: 'You declined in the wallet.', at }
  if (rpcMessage(msg) !== msg) return { ix: name, ok: false, error: rpcMessage(msg), at }
  const d = decodeCovenantError(e)
  return { ix: name, ok: false, error: d.message ? `${d.name}: ${d.message}` : d.name === 'Unknown' ? rpcMessage(msg) : d.name, at }
}

/**
 * Waits for a signature. Public RPCs rate-limit (429) the confirmation polling, so the blockhash can
 * expire before we see the result even though the transaction landed: on any confirmation error,
 * look the signature up directly before calling it failed.
 */
async function confirm(sig: string, blockhash: string, lastValidBlockHeight: number): Promise<{ err: unknown }> {
  try {
    const res = await withRetry(() => conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed'))
    return { err: res.value.err }
  } catch (e) {
    for (let i = 0; i < 6; i++) {
      const st = (await withRetry(() => conn.getSignatureStatuses([sig], { searchTransactionHistory: true })).catch(() => null))?.value[0]
      if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return { err: st.err }
      await new Promise((r) => setTimeout(r, 2000))
    }
    throw e
  }
}

/** Signs a batch of transactions with one wallet approval and sends them in order. */
async function submit(name: string, batches: TransactionInstruction[][], who: PublicKey): Promise<ChainTx> {
  const at = Date.now()
  const w = getProvider()
  if (!w) return { ix: name, ok: false, error: 'Connect a wallet first.', at }
  try {
    const { blockhash, lastValidBlockHeight } = await withRetry(() => conn.getLatestBlockhash(), 7)
    const txs = batches.map((ixs) => new Transaction({ feePayer: who, blockhash, lastValidBlockHeight }).add(...ixs))
    const signed = txs.length > 1 && w.signAllTransactions ? await w.signAllTransactions(txs) : await Promise.all(txs.map((t) => w.signTransaction(t)))
    let sig = ''
    for (const tx of signed) {
      sig = await withRetry(() => conn.sendRawTransaction(tx.serialize()))
      const res = await confirm(sig, blockhash, lastValidBlockHeight)
      if (res.err) {
        const logs = (await withRetry(() => conn.getTransaction(sig, { maxSupportedTransactionVersion: 0 })))?.meta?.logMessages ?? []
        const d = decodeCovenantError({ logs })
        const pm = logs.find((l) => /Error Message:/.test(l))?.split('Error Message:')[1]?.trim()
        return { ix: name, ok: false, sig, error: d.name !== 'Unknown' ? `${d.name}: ${d.message}` : pm ?? JSON.stringify(res.err), at }
      }
    }
    return { ix: name, ok: true, sig, at }
  } catch (e) {
    return failed(name, e, at)
  }
}

function tradeIxs(m: AmmMarket, who: PublicKey, dir: SwapDirection, amountIn: bigint, minOutput: bigint) {
  const yes = new PublicKey(m.yesMint)
  const no = new PublicKey(m.noMint)
  return [
    CU(),
    PRIORITY(),
    createAssociatedTokenAccountIdempotentInstruction(who, ata(yes, who), who, yes),
    createAssociatedTokenAccountIdempotentInstruction(who, ata(no, who), who, no),
    createAssociatedTokenAccountIdempotentInstruction(who, ata(MINT, who), who, MINT),
    createAssociatedTokenAccountIdempotentInstruction(who, ata(MINT, PM_PROTOCOL_DAO), PM_PROTOCOL_DAO, MINT),
    pmSwapIx(
      ref(m),
      {
        signer: who,
        userCollateral: ata(MINT, who),
        userYes: ata(yes, who),
        userNo: ata(no, who),
        daoCollateral: ata(MINT, PM_PROTOCOL_DAO),
        direction: dir,
        amountIn,
        minOutput,
      },
      program.programId,
    ),
  ]
}

const outputAccount = (m: AmmMarket, who: PublicKey, dir: SwapDirection) =>
  dir === SwapDirection.UsdcToYes || dir === SwapDirection.NoToYes
    ? ata(new PublicKey(m.yesMint), who)
    : dir === SwapDirection.UsdcToNo || dir === SwapDirection.YesToNo
      ? ata(new PublicKey(m.noMint), who)
      : ata(MINT, who)

/**
 * Exact swap output: simulates the swap against the live pm-AMM program and reads the output token
 * account afterwards. Returns null if the swap would fail (e.g. trading closed, no balance).
 */
export async function quote(m: AmmMarket, owner: string, dir: SwapDirection, amountIn: bigint): Promise<bigint | null> {
  if (amountIn <= 0n) return null
  const who = new PublicKey(owner)
  const out = outputAccount(m, who, dir)
  const msg = new TransactionMessage({
    payerKey: who,
    recentBlockhash: PublicKey.default.toBase58(),
    instructions: tradeIxs(m, who, dir, amountIn, 0n),
  }).compileToV0Message()
  const before = await tokenAmount(out).catch(() => null)
  if (before === null) return null
  const r = await withRetry(() => conn
    .simulateTransaction(new VersionedTransaction(msg), {
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: 'confirmed',
      accounts: { encoding: 'base64', addresses: [out.toBase58()] },
    }))
    .catch(() => null)
  if (!r || r.value.err || !r.value.accounts?.[0]) return null
  const data = Buffer.from(r.value.accounts[0].data[0], 'base64')
  return data.readBigUInt64LE(64) - before
}

export function trade(m: AmmMarket, owner: string, dir: SwapDirection, amountIn: bigint, expectedOut: bigint) {
  const who = new PublicKey(owner)
  const min = (expectedOut * 97n) / 100n // 3% slippage guard
  return submit('pm-AMM swap', [tradeIxs(m, who, dir, amountIn, min)], who)
}

export async function cover(m: AmmMarket, owner: string, yes: bigint, no: bigint, undo = false) {
  const who = new PublicKey(owner)
  const ix = undo
    ? await buildUncoverIx(program, m.ammMarketId, { owner: who }, yes, no)
    : await buildCoverIx(program, m.ammMarketId, { owner: who }, yes, no)
  return submit(undo ? 'uncover' : 'cover', [[PRIORITY(), ix]], who)
}

export async function expire(m: AmmMarket, owner: string) {
  const who = new PublicKey(owner)
  return submit('expire_amm', [[PRIORITY(), await buildExpireAmmIx(program, m.ammMarketId, who)]], who)
}

/**
 * Everything a holder can collect, in one approval: the deadline benefit (if expired and covered),
 * the escrowed tokens back, and pm-AMM winnings (if the pm-AMM is resolved).
 */
export async function collect(m: AmmMarket, owner: string, h: AmmHolding) {
  const who = new PublicKey(owner)
  const ixs: TransactionInstruction[] = [CU(), PRIORITY()]
  const covered = h.coveredYes + h.coveredNo > 0n
  if (m.status === 'expired' && covered && !h.benefitClaimed) {
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(who, ata(MINT, who), who, MINT))
    ixs.push(await buildClaimAmmBenefitIx(program, ref(m), who))
  }
  if (covered && !h.tokensWithdrawn) {
    for (const mint of [m.yesMint, m.noMint].map((k) => new PublicKey(k)))
      ixs.push(createAssociatedTokenAccountIdempotentInstruction(who, ata(mint, who), who, mint))
    ixs.push(await buildWithdrawCoveredIx(program, m.ammMarketId, { owner: who }))
  }
  const tokens = h.walletYes + h.walletNo + (h.tokensWithdrawn ? 0n : h.coveredYes + h.coveredNo)
  if (m.ammResolved && tokens > 0n)
    ixs.push(
      pmClaimWinningsIx(ref(m), {
        signer: who,
        userYes: ata(new PublicKey(m.yesMint), who),
        userNo: ata(new PublicKey(m.noMint), who),
        userCollateral: ata(MINT, who),
      }),
    )
  if (ixs.length === 2) return { ix: 'collect', ok: false, error: 'Nothing to collect yet.', at: Date.now() } as ChainTx
  return submit('collect', [ixs], who)
}

export async function releaseReserve(m: AmmMarket, owner: string) {
  const who = new PublicKey(owner)
  const creator = new PublicKey(m.creator)
  return submit(
    'release_amm_reserve',
    [[PRIORITY(), createAssociatedTokenAccountIdempotentInstruction(who, ata(MINT, creator), creator, MINT), await buildReleaseAmmReserveIx(program, ref(m), who, creator)]],
    who,
  )
}

export async function collectFees(m: AmmMarket, owner: string) {
  const who = new PublicKey(owner)
  const creator = new PublicKey(m.creator)
  return submit(
    'collect_amm_fees',
    [[PRIORITY(), createAssociatedTokenAccountIdempotentInstruction(who, ata(MINT, creator), creator, MINT), await buildCollectAmmFeesIx(program, ref(m), who, creator)]],
    who,
  )
}

export type AmmTrade = { t: number; side: 'yes' | 'no'; buy: boolean; tokens: number; cusd: number; yesPrice: number; sig: string }

/**
 * Recent pm-AMM fills for a market, newest last, read from the market account's transactions:
 * each swap's token-balance changes give side, size and fill price (fee included).
 */
// Parsed fills by signature: a confirmed transaction never changes, so each is read once per session.
const fillCache = new Map<string, AmmTrade | null>()

/**
 * Recent pm-AMM fills for a market, newest last, read from the market account's transactions:
 * each swap's token-balance changes give side, size and fill price (fee included). The public
 * devnet RPC rate-limits batched transaction reads per call, so new transactions are read one at
 * a time and cached; a read that is still rate-limited is skipped and retried on the next refresh.
 */
export async function loadAmmTrades(m: AmmMarket, limit = 20): Promise<AmmTrade[]> {
  const sigs = await withRetry(() => conn.getSignaturesForAddress(new PublicKey(m.address), { limit }, 'confirmed'))
  const mint = MINT.toBase58()
  for (const x of sigs) {
    if (x.err || fillCache.has(x.signature)) continue
    let tx
    try {
      tx = await withRetry(() => conn.getTransaction(x.signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }), 3)
    } catch {
      continue
    }
    fillCache.set(x.signature, parseFill(tx, x.signature, x.blockTime ?? 0, m, mint))
    await new Promise((r) => setTimeout(r, 150))
  }
  return sigs
    .map((x) => fillCache.get(x.signature))
    .filter((t): t is AmmTrade => !!t)
    .sort((x, y) => x.t - y.t)
}

function parseFill(
  tx: Awaited<ReturnType<typeof conn.getTransaction>>,
  sig: string,
  blockTime: number,
  m: AmmMarket,
  mint: string,
): AmmTrade | null {
  const meta = tx?.meta
  if (!tx || !meta || !meta.logMessages?.some((l) => l.includes('Instruction: Swap'))) return null
  const owner = tx.transaction.message.getAccountKeys().get(0)?.toBase58()
  const delta = (mt: string) => {
    const amt = (list: typeof meta.preTokenBalances) =>
      (list ?? []).filter((b) => b.mint === mt && b.owner === owner).reduce((t, b) => t + Number(b.uiTokenAmount.amount), 0)
    return (amt(meta.postTokenBalances) - amt(meta.preTokenBalances)) / 1e6
  }
  const dy = delta(m.yesMint)
  const dn = delta(m.noMint)
  const dc = delta(mint)
  const side = dy !== 0 ? 'yes' : dn !== 0 ? 'no' : null
  const tokens = Math.abs(side === 'yes' ? dy : dn)
  if (!side || !tokens || !dc) return null
  const px = Math.abs(dc) / tokens
  return {
    t: tx.blockTime ?? blockTime,
    side,
    buy: dc < 0,
    tokens,
    cusd: Math.abs(dc),
    yesPrice: Math.min(1, Math.max(0, side === 'yes' ? px : 1 - px)),
    sig,
  }
}

export const feeBalance = (m: AmmMarket) => tokenAmount(new PublicKey(m.feeVault))

const lpAccounts = (m: AmmMarket, who: PublicKey) => {
  const yes = new PublicKey(m.yesMint)
  const no = new PublicKey(m.noMint)
  return {
    create: [yes, no].map((mint) => createAssociatedTokenAccountIdempotentInstruction(who, ata(mint, who), who, mint)),
    userYes: ata(yes, who),
    userNo: ata(no, who),
  }
}

/**
 * Takes the creator's pool liquidity out of the pm-AMM: all LP shares become YES + NO in the wallet,
 * which pay out like any other tokens once the market resolves. Only possible before resolution.
 */
export function withdrawLiquidity(m: AmmMarket, owner: string, shares: bigint) {
  const who = new PublicKey(owner)
  const a = lpAccounts(m, who)
  return submit(
    'withdraw_liquidity',
    [[CU(), PRIORITY(), ...a.create, pmWithdrawLiquidityIx(ref(m), { signer: who, userYes: a.userYes, userNo: a.userNo, sharesToBurn: shares })]],
    who,
  )
}

/** Claims the LP's YES + NO residuals (released as pm-AMM liquidity decays), then winnings if resolved. */
export function claimLpResiduals(m: AmmMarket, owner: string) {
  const who = new PublicKey(owner)
  const a = lpAccounts(m, who)
  const ixs = [CU(), PRIORITY(), ...a.create, pmClaimLpResidualsIx(ref(m), { signer: who, userYes: a.userYes, userNo: a.userNo })]
  if (m.ammResolved) {
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(who, ata(MINT, who), who, MINT))
    ixs.push(pmClaimWinningsIx(ref(m), { signer: who, userYes: a.userYes, userNo: a.userNo, userCollateral: ata(MINT, who) }))
  }
  return submit('claim_lp_residuals', [ixs], who)
}

/** What `collect` would do for this holding right now; false means there is nothing to collect. */
export function hasSomethingToCollect(m: AmmMarket, h: AmmHolding) {
  const covered = h.coveredYes + h.coveredNo > 0n
  if (m.status === 'expired' && covered && !h.benefitClaimed) return true
  if (covered && !h.tokensWithdrawn) return true
  return m.ammResolved && h.walletYes + h.walletNo > 0n
}

/**
 * Settles from Pyth: the server fetches the first update in the observation window (it holds the
 * Hermes key), the Pyth receiver posts and verifies it, then finalize_amm (on time) or resolve_amm_late
 * (after expiry) resolves the pm-AMM market. One wallet approval for the batch.
 */
export async function settle(m: AmmMarket, owner: string): Promise<ChainTx> {
  const at = Date.now()
  const late = m.status === 'expired'
  const name = late ? 'resolve_amm_late' : 'finalize_amm'
  const w = getProvider()
  if (!w) return { ix: name, ok: false, error: 'Connect a wallet first.', at }
  const who = new PublicKey(owner)
  try {
    const r = await fetch(`/api/pyth-update?feed=${m.feed}&t=${m.observationStart}`)
    const u = (await r.json()) as { binary?: string[]; publishTime?: number; error?: string }
    if (!r.ok || !u.binary) return { ix: name, ok: false, error: rpcMessage(u.error ?? `Price service answered ${r.status}.`), at }
    if (u.publishTime == null || u.publishTime < m.observationStart)
      return { ix: name, ok: false, error: 'Pyth has no price for the observation window yet. Try again in a few seconds.', at }
    if (u.publishTime > m.observationEnd)
      return { ix: name, ok: false, error: 'Pyth published no price inside the observation window.', at }
    const { PythSolanaReceiver } = await import('@pythnetwork/pyth-solana-receiver')
    const wallet = {
      publicKey: who,
      signTransaction: <T,>(t: T) => w.signTransaction(t),
      signAllTransactions: <T,>(ts: T[]) => (w.signAllTransactions ? w.signAllTransactions(ts) : Promise.all(ts.map((t) => w.signTransaction(t)))),
    }
    const receiver = new PythSolanaReceiver({ connection: conn, wallet: wallet as never })
    const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: false })
    await builder.addPostPriceUpdates(u.binary)
    await builder.addPriceConsumerInstructions(async (get) => [
      {
        instruction: late
          ? await buildResolveAmmLateIx(program, m.ammMarketId, who, get('0x' + m.feed))
          : await buildFinalizeAmmIx(program, m.ammMarketId, who, get('0x' + m.feed)),
        signers: [],
        computeUnits: 200_000,
      },
    ])
    const built = await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000, tightComputeBudget: true })
    built.forEach(({ tx, signers }) => signers.length && tx.sign(signers))
    const signed = await wallet.signAllTransactions(built.map((b) => b.tx))
    let sig = ''
    const { lastValidBlockHeight } = await withRetry(() => conn.getLatestBlockhash())
    for (const tx of signed) {
      sig = await withRetry(() => conn.sendRawTransaction(tx.serialize()))
      const res = await confirm(sig, tx.message.recentBlockhash, lastValidBlockHeight)
      if (res.err) {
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

export type NewAmmMarket = {
  asset: keyof typeof FEED_IDS
  strike: number
  /** Seconds from now until trading and covering close. */
  closesIn: number
  benefitPerToken: bigint
  maxCovered: bigint
  liquidity: bigint
  initialPriceBps: number
}

/**
 * Creates the pm-AMM market (by CPI, Covenant PDA as resolution authority) with its reserve, then
 * seeds liquidity. Timeline: trading closes -> 40 s -> 300 s Pyth window -> results due 600 s later.
 */
export async function createAmmMarket(owner: string, n: NewAmmMarket): Promise<ChainTx & { market?: string }> {
  const at = Date.now()
  const creator = new PublicKey(owner)
  try {
    const now = BigInt(Math.floor(Date.now() / 1000))
    const cutoff = now + BigInt(Math.max(420, n.closesIn))
    const observationStart = cutoff + 40n
    const observationEnd = observationStart + 300n
    const deadline = observationEnd + 600n
    const ammMarketId = BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000))
    const name = `${n.asset} >= $${n.strike.toLocaleString('en-US')} by ${new Date(Number(observationStart) * 1000).toISOString().slice(11, 16)} UTC`
    const create = await buildCreateAmmMarketIx(program, {
      creator,
      collateralMint: MINT,
      creatorToken: ata(MINT, creator),
      ammMarketId,
      name,
      initialPriceBps: n.initialPriceBps,
      oracleFeedId: Buffer.from(FEED_IDS[n.asset], 'hex'),
      thresholdPrice: BigInt(Math.round(n.strike * 1e8)),
      thresholdExpo: -8,
      maxConfidenceBps: 100,
      participationCutoff: cutoff,
      observationStart,
      observationEnd,
      settlementDeadline: deadline,
      benefitPerToken: n.benefitPerToken,
      maxCovered: n.maxCovered,
      decimals: TOKEN_DECIMALS,
    })
    const seed = pmDepositLiquidityIx({ ammMarketId, collateralMint: MINT }, creator, ata(MINT, creator), n.liquidity)
    const tx = await submit('create_amm_market', [[CU(), PRIORITY(), create], [CU(), PRIORITY(), seed]], creator)
    return tx.ok ? { ...tx, market: pmAddresses(ammMarketId).market.toBase58() } : tx
  } catch (e) {
    return failed('create_amm_market', e, at)
  }
}

export { requestFaucet } from './wallet'
