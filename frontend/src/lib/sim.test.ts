import { describe, expect, it } from 'vitest'
import { CovenantClient, WALLETS } from './sim'
import { UNIT } from './units'

const T = WALLETS.trader
const C = WALLETS.creator

function fresh() {
  const c = new CovenantClient()
  const total = () =>
    Object.values((c as unknown as { s: { balances: Record<string, bigint> } }).s.balances).reduce((a, b) => a + b, 0n)
  return { c, total }
}

describe('late path', () => {
  it('rejects early trigger and creator withdrawal, pays the benefit once', () => {
    const { c, total } = fresh()
    const t0 = total()
    expect(c.trigger('sol-240-c', T).error).toBe('DeadlineNotReached')
    expect(c.claimBenefit('sol-expired', T).error).toBe('NotTriggered')
    expect(c.withdrawReserve('sol-expired', C).error).toBe('ReserveLocked')
    expect(c.trigger('sol-expired', T).ok).toBe(true)
    expect(c.withdrawReserve('sol-expired', C).error).toBe('ReserveLocked')

    const before = c.balance(T)
    expect(c.claimBenefit('sol-expired', T).ok).toBe(true)
    expect(c.balance(T) - before).toBe(UNIT) // 10 units x 0.10
    expect(c.claimBenefit('sol-expired', T).error).toBe('AlreadyClaimed')

    // benefit claim survives underlying redemption; redemption pays half per unit
    const b2 = c.balance(T)
    expect(c.redeem('sol-expired', T).ok).toBe(true)
    expect(c.balance(T) - b2).toBe(5n * UNIT)
    expect(total()).toBe(t0)
  })
})

describe('on-time path', () => {
  it('blocks trigger, only creator can release, release is one-shot', () => {
    const { c, total } = fresh()
    const t0 = total()
    expect(c.trigger('btc-timely', T).error).toBe('SettledOnTime')
    expect(c.release('btc-timely', T).error).toBe('ConstraintSigner')
    const before = c.balance(C)
    expect(c.release('btc-timely', C).ok).toBe(true)
    expect(c.balance(C) - before).toBe(20n * UNIT)
    expect(c.release('btc-timely', C).error).toBe('InvalidGuaranteeState')
    expect(total()).toBe(t0)
  })
})

describe('issuance', () => {
  it('enforces cap and cutoff', () => {
    const { c } = fresh()
    expect(c.acquire('sol-240-c', T, 'NO', 137n).error).toBe('CapExceeded')
    expect(c.acquire('sol-240-c', T, 'NO', 136n).ok).toBe(true)
    expect(c.acquire('sol-expired', T, 'NO', 1n).error).toBe('EligibilityClosed')
    expect(c.acquire('sol-240-c', T, 'YES', 0n).error).toBe('ZeroAmount')
  })
})
