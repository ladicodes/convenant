// Shapes mirror the planned Anchor accounts so a real client can replace the
// simulated one without touching the UI. All token amounts are base units (bigint).

export type MarketStatus = 'OPEN' | 'LOCKED' | 'FINALIZED' | 'EXPIRED'
export type GuaranteeStatus = 'NONE' | 'ACTIVE' | 'RELEASED' | 'TRIGGERED'
export type Outcome = 'YES' | 'NO'

export interface Market {
  id: string
  address: string
  question: string
  category: string
  creator: string
  mint: string
  decimals: number
  /** Price feed the market resolves against (Pyth receiver). */
  feed: string
  strike: string
  completeSets: bigint
  /** No new positions at or after this time (unix seconds). */
  cutoff: number
  /** Settlement must be finalized strictly before this time. */
  deadline: number
  status: MarketStatus
  outcome?: Outcome
  finalizedAt?: number
  guarantee?: Guarantee
}

export interface Guarantee {
  address: string
  vault: string
  /** Benefit paid per eligible position unit, in base units. */
  ratePerUnit: bigint
  /** Maximum eligible units that may ever be issued. */
  cap: bigint
  /** Funded reserve. Must equal cap * ratePerUnit. */
  reserve: bigint
  issued: bigint
  claimed: bigint
  status: GuaranteeStatus
}

export interface Position {
  market: string
  owner: string
  side: Outcome
  units: bigint
  eligible: boolean
  redeemed: boolean
  benefitClaimed: boolean
  receipt: string
}

export interface TxRecord {
  sig: string
  ix: string
  ok: boolean
  error?: string
  detail: string
  at: number
}

export type Role = 'trader' | 'creator'
