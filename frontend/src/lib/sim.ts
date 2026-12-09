// Simulated Covenant program. Enforces the same rules the Anchor program will,
// so the UI shows real rejections instead of canned messages. Replace this with
// the devnet client once the program is deployed; the UI only uses `CovenantClient`.

import type { Market, Outcome, Position, Role, TxRecord } from './types'
import { UNIT, requiredReserve } from './units'

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function b58(n: number, seed: string) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let out = ''
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) ^ i
    out += B58[Math.abs(h) % B58.length]
  }
  return out
}

export const WALLETS: Record<Role, string> = {
  trader: b58(44, 'trader'),
  creator: b58(44, 'creator'),
}
const MINT = b58(44, 'mint')
const FEED_SOL = b58(44, 'feed-sol')
const FEED_BTC = b58(44, 'feed-btc')
const HALF = UNIT / 2n
const RATE = UNIT / 10n // 0.10 test units

export class ProgramError extends Error {
  code: string
  constructor(code: string, msg: string) {
    super(msg)
    this.code = code
  }
}

interface State {
  now: () => number
  markets: Market[]
  positions: Position[]
  balances: Record<string, bigint>
  txs: TxRecord[]
}

function seed(): State {
  const t = Math.floor(Date.now() / 1000)
  const H = 3600
  /** "Dec 9, 18:00 UTC" for a deadline, on the hour, so demo questions never show a stale date. */
  const at = (ts: number) => {
    const d = new Date(Math.floor(ts / H) * H * 1000)
    return `${d.toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}, ${d.toUTCString().slice(17, 22)} UTC`
  }
  const g = (id: string, sets: bigint, issued: bigint, status: 'ACTIVE' | 'RELEASED' | 'TRIGGERED' = 'ACTIVE') => {
    const cap = sets * 2n
    return {
      address: b58(44, 'guar-' + id),
      vault: b58(44, 'vault-' + id),
      ratePerUnit: RATE,
      cap,
      reserve: requiredReserve(cap, RATE),
      issued,
      claimed: 0n,
      status,
    }
  }
  const base = (id: string, over: Partial<Market>): Market => ({
    id,
    address: b58(44, 'mkt-' + id),
    question: '',
    category: 'Crypto',
    creator: WALLETS.creator,
    mint: MINT,
    decimals: 6,
    feed: FEED_SOL,
    strike: '',
    completeSets: 100n,
    cutoff: t + 2 * H,
    deadline: t + 6 * H,
    status: 'OPEN',
    ...over,
  })

  const markets: Market[] = [
    base('sol-240', {
      question: `SOL closes above $240.00 on ${at(t + 7 * H)}?`,
      strike: '$240.00',
      cutoff: t + 3 * H,
      deadline: t + 7 * H,
    }),
    base('sol-240-c', {
      question: `SOL closes above $240.00 on ${at(t + 7 * H)}?`,
      strike: '$240.00',
      cutoff: t + 3 * H,
      deadline: t + 7 * H,
      guarantee: g('sol-240-c', 100n, 64n),
    }),
    base('btc-110k', {
      question: `BTC trades above $110,000 at ${at(t + 14 * H)}?`,
      feed: FEED_BTC,
      strike: '$110,000',
      completeSets: 250n,
      cutoff: t + 9 * H,
      deadline: t + 14 * H,
      guarantee: g('btc-110k', 250n, 120n),
    }),
    base('sol-expired', {
      question: `SOL closes above $230.00 on ${at(t - 2 * H)}?`,
      strike: '$230.00',
      cutoff: t - 8 * H,
      deadline: t - 2 * H,
      status: 'LOCKED',
      guarantee: g('sol-expired', 100n, 200n),
    }),
    base('btc-timely', {
      question: `BTC trades above $105,000 at ${at(t - 3 * H)}?`,
      feed: FEED_BTC,
      strike: '$105,000',
      cutoff: t - 10 * H,
      deadline: t - 3 * H,
      status: 'FINALIZED',
      outcome: 'YES',
      finalizedAt: t - 5 * H,
      guarantee: g('btc-timely', 100n, 200n),
    }),
  ]

  const pos = (market: string, side: Outcome, units: bigint, eligible = true): Position => ({
    market,
    owner: WALLETS.trader,
    side,
    units,
    eligible,
    redeemed: false,
    benefitClaimed: false,
    receipt: b58(44, `rcpt-${market}-${side}`),
  })

  return {
    now: () => Math.floor(Date.now() / 1000),
    markets,
    positions: [pos('sol-expired', 'YES', 10n), pos('btc-timely', 'YES', 6n)],
    balances: {
      [WALLETS.trader]: 250n * UNIT,
      [WALLETS.creator]: 5_000n * UNIT,
    },
    txs: [],
  }
}

function withVaults(st: State): State {
  for (const m of st.markets) {
    st.balances[m.address] = m.completeSets * UNIT
    if (m.guarantee) st.balances[m.guarantee.vault] = m.guarantee.reserve
  }
  return st
}

type Listener = () => void

export class CovenantClient {
  private s: State = withVaults(seed())
  private listeners = new Set<Listener>()
  private version = 0

  subscribe = (l: Listener) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  getVersion = () => this.version
  private emit() {
    this.version++
    this.listeners.forEach((l) => l())
  }

  reset() {
    this.s = withVaults(seed())
    this.emit()
  }

  // ---------- reads (what any independent client can see) ----------
  now() {
    return this.s.now()
  }
  markets() {
    return this.s.markets
  }
  market(id: string) {
    return this.s.markets.find((m) => m.id === id)
  }
  positions(owner: string, market?: string) {
    return this.s.positions.filter((p) => p.owner === owner && (!market || p.market === market))
  }
  balance(owner: string) {
    return this.s.balances[owner] ?? 0n
  }
  txs() {
    return this.s.txs
  }
  /** Raw account view, as a second client would decode it. */
  rawGuarantee(id: string) {
    const m = this.market(id)
    if (!m?.guarantee) return null
    const g = m.guarantee
    return {
      account: 'Guarantee',
      address: g.address,
      market: m.address,
      creator: m.creator,
      mint: m.mint,
      vault: g.vault,
      rate_per_unit: g.ratePerUnit.toString(),
      cap: g.cap.toString(),
      reserve: g.reserve.toString(),
      issued: g.issued.toString(),
      claimed: g.claimed.toString(),
      cutoff_ts: m.cutoff,
      deadline_ts: m.deadline,
      oracle_feed: m.feed,
      status: g.status,
    }
  }

  // ---------- instructions ----------
  private run(ix: string, signer: string, fn: () => string): TxRecord {
    const sig = b58(88, `${ix}-${signer}-${this.s.txs.length}-${Date.now()}`)
    let rec: TxRecord
    try {
      rec = { sig, ix, ok: true, detail: fn(), at: Date.now() }
    } catch (e) {
      const err = e as ProgramError
      rec = { sig, ix, ok: false, error: err.code ?? 'Error', detail: err.message, at: Date.now() }
    }
    this.s.txs = [rec, ...this.s.txs]
    this.emit()
    return rec
  }

  private need(id: string) {
    const m = this.market(id)
    if (!m) throw new ProgramError('AccountNotInitialized', 'Market account not found.')
    return m
  }

  private move(from: string, to: string, amt: bigint) {
    const bal = this.s.balances[from] ?? 0n
    if (bal < amt) throw new ProgramError('InsufficientFunds', 'Token account balance too low.')
    this.s.balances[from] = bal - amt
    this.s.balances[to] = (this.s.balances[to] ?? 0n) + amt
  }

  acquire(id: string, signer: string, side: Outcome, units: bigint) {
    return this.run('acquire_position', signer, () => {
      const m = this.need(id)
      if (units <= 0n) throw new ProgramError('ZeroAmount', 'Units must be positive.')
      if (m.status !== 'OPEN' || this.now() >= m.cutoff)
        throw new ProgramError('EligibilityClosed', 'Cutoff reached. No new positions.')
      const g = m.guarantee
      if (g && g.issued + units > g.cap)
        throw new ProgramError('CapExceeded', `Only ${g.cap - g.issued} eligible units remain.`)
      const cost = units * HALF
      this.move(signer, m.address, cost)
      if (g) g.issued += units
      const ex = this.s.positions.find((p) => p.market === id && p.owner === signer && p.side === side)
      if (ex) ex.units += units
      else
        this.s.positions.push({
          market: id,
          owner: signer,
          side,
          units,
          eligible: !!g,
          redeemed: false,
          benefitClaimed: false,
          receipt: b58(44, `rcpt-${id}-${side}-${signer}`),
        })
      return `Acquired ${units} ${side} units.${g ? ' Coverage receipt issued.' : ''}`
    })
  }

  withdrawReserve(id: string, signer: string) {
    return this.run('withdraw_reserve', signer, () => {
      const m = this.need(id)
      const g = m.guarantee
      if (!g) throw new ProgramError('NoGuarantee', 'Market has no guarantee.')
      if (signer !== m.creator) throw new ProgramError('ConstraintSigner', 'Signer is not the market creator.')
      if (g.status === 'TRIGGERED')
        throw new ProgramError('ReserveLocked', 'Guarantee triggered. Reserve belongs to eligible holders.')
      if (g.status === 'RELEASED') throw new ProgramError('AlreadyReleased', 'Reserve already returned.')
      if (g.issued > 0n)
        throw new ProgramError('ReserveLocked', 'Protected positions exist. Reserve releases only after timely finalization.')
      this.move(g.vault, m.creator, g.reserve)
      g.status = 'RELEASED'
      return 'Reserve withdrawn before issuance.'
    })
  }

  trigger(id: string, signer: string) {
    return this.run('trigger_guarantee', signer, () => {
      const m = this.need(id)
      const g = m.guarantee
      if (!g) throw new ProgramError('NoGuarantee', 'Market has no guarantee.')
      if (g.status !== 'ACTIVE') throw new ProgramError('InvalidGuaranteeState', `Guarantee is ${g.status}.`)
      if (m.status === 'FINALIZED' && (m.finalizedAt ?? Infinity) < m.deadline)
        throw new ProgramError('SettledOnTime', 'Market finalized before deadline.')
      if (this.now() < m.deadline) throw new ProgramError('DeadlineNotReached', 'Deadline has not passed.')
      m.status = 'EXPIRED'
      g.status = 'TRIGGERED'
      return 'Deadline missed. Market expired, guarantee triggered.'
    })
  }

  claimBenefit(id: string, signer: string) {
    return this.run('claim_benefit', signer, () => {
      const m = this.need(id)
      const g = m.guarantee
      if (!g || g.status !== 'TRIGGERED') throw new ProgramError('NotTriggered', 'Guarantee is not triggered.')
      const ps = this.s.positions.filter((p) => p.market === id && p.owner === signer && p.eligible)
      if (!ps.length) throw new ProgramError('NotEligible', 'No eligible positions for signer.')
      if (ps.every((p) => p.benefitClaimed)) throw new ProgramError('AlreadyClaimed', 'Benefit already claimed.')
      let total = 0n
      for (const p of ps) {
        if (p.benefitClaimed) continue
        total += p.units * g.ratePerUnit
        p.benefitClaimed = true
      }
      if (g.claimed + total > g.reserve) throw new ProgramError('ReserveExhausted', 'Claim exceeds reserve.')
      this.move(g.vault, signer, total)
      g.claimed += total
      return `Paid ${total} base units from guarantee vault.`
    })
  }

  redeem(id: string, signer: string) {
    return this.run('redeem_underlying', signer, () => {
      const m = this.need(id)
      if (m.status !== 'FINALIZED' && m.status !== 'EXPIRED')
        throw new ProgramError('NotSettled', 'Market is not finalized or expired.')
      const ps = this.s.positions.filter((p) => p.market === id && p.owner === signer && !p.redeemed)
      if (!ps.length) throw new ProgramError('NothingToRedeem', 'No unredeemed positions.')
      let total = 0n
      for (const p of ps) {
        total += m.status === 'EXPIRED' ? p.units * HALF : p.side === m.outcome ? p.units * UNIT : 0n
        p.redeemed = true
      }
      this.move(m.address, signer, total)
      return `Redeemed underlying collateral: ${total} base units. Benefit claim unaffected.`
    })
  }

  release(id: string, signer: string) {
    return this.run('release_reserve', signer, () => {
      const m = this.need(id)
      const g = m.guarantee
      if (!g) throw new ProgramError('NoGuarantee', 'Market has no guarantee.')
      if (signer !== m.creator) throw new ProgramError('ConstraintSigner', 'Signer is not the market creator.')
      if (g.status !== 'ACTIVE') throw new ProgramError('InvalidGuaranteeState', `Guarantee is ${g.status}.`)
      if (m.status !== 'FINALIZED' || (m.finalizedAt ?? Infinity) >= m.deadline)
        throw new ProgramError('NotTimelyFinalized', 'Release needs finalization before deadline.')
      this.move(g.vault, m.creator, g.reserve)
      g.status = 'RELEASED'
      return `Reserve of ${g.reserve} base units returned to creator.`
    })
  }
}

export const client = new CovenantClient()
