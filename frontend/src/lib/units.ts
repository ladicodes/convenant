// Checked base-unit arithmetic. Mirrors the on-chain rules: no floats,
// reject non-integral conversions, reserve = cap * rate exactly.

export const DECIMALS = 6
const SCALE = 10n ** BigInt(DECIMALS)

/** Parse a decimal string ("0.10") into base units. Throws on excess precision. */
export function toBase(input: string, decimals = DECIMALS): bigint {
  const s = input.trim()
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error('NotANumber')
  const [whole, frac = ''] = s.split('.')
  if (frac.length > decimals) throw new Error('NonIntegralConversion')
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0')
}

/** Format base units for display, trimming trailing zeros but keeping min decimals. */
export function fmt(base: bigint, minFrac = 2, decimals = DECIMALS): string {
  const neg = base < 0n
  const v = neg ? -base : base
  const scale = 10n ** BigInt(decimals)
  const whole = (v / scale).toLocaleString('en-US')
  let frac = (v % scale).toString().padStart(decimals, '0').replace(/0+$/, '')
  if (frac.length < minFrac) frac = frac.padEnd(minFrac, '0')
  return `${neg ? '-' : ''}${whole}${frac ? '.' + frac : ''}`
}

export function requiredReserve(cap: bigint, rate: bigint): bigint {
  return cap * rate
}

export const UNIT = SCALE
