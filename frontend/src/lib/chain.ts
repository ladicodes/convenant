import { useEffect, useState } from 'react'

/** Deployed Covenant program on Solana devnet. */
export const PROGRAM_ID = '3tQzbodFN3k4MsdrB2QB51YVsyQeDiD8FZiNCnCpPDhv'
/** Covenant's devnet test dollar (cUSD): collateral for pm-AMM markets and reserves. Free from /api/faucet. */
export const COLLATERAL_MINT = 'BawPbCF2jXJ2qWJB7WzhafFgtiGQEcARAJcHpVA8FW7b'
/** Kept for the original complete-set markets, which use the same collateral. */
export const TEST_MINT = COLLATERAL_MINT
export const TOKEN_SYMBOL = 'cUSD'
/** Predict pm-AMM program. */
export const PM_AMM_PROGRAM_ID = 'GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y'
export const TOKEN_DECIMALS = 6
export const CLUSTER = 'devnet'
/** Public devnet RPC rate-limits heavily; set VITE_RPC_URL (e.g. a Helius/Triton devnet URL) for real traffic. */
export const RPC_URL: string = import.meta.env.VITE_RPC_URL || 'https://api.devnet.solana.com'

/** Plain-language text for RPC failures; the public devnet RPC answers bursts with raw 429 JSON. */
export const rpcMessage = (msg: string) =>
  /429|Too Many|rate limit/i.test(msg)
    ? 'The public devnet RPC is rate-limiting requests. Wait a few seconds and try again.'
    : /fetch failed|Failed to fetch|NetworkError/i.test(msg)
      ? 'Could not connect to the devnet RPC. Check your connection and try again.'
      : msg

export const explorer = (address: string, kind: 'address' | 'tx' = 'address') =>
  `https://explorer.solana.com/${kind}/${address}?cluster=${CLUSTER}`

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

export type DevnetStatus =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; executable: boolean; accounts: number; bySize: Record<number, number>; supply: string; slot: number }

/** Reads the live program and mint from devnet: is the program executable, how many accounts it owns. */
export function useDevnet(): DevnetStatus {
  const [s, setS] = useState<DevnetStatus>({ state: 'loading' })
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [prog, owned, mint] = await Promise.all([
          rpc<{ context: { slot: number }; value: { executable: boolean } | null }>('getAccountInfo', [
            PROGRAM_ID,
            { encoding: 'base64', dataSlice: { offset: 0, length: 0 } },
          ]),
          rpc<{ account: { space: number } }[]>('getProgramAccounts', [
            PROGRAM_ID,
            { encoding: 'base64', dataSlice: { offset: 0, length: 0 } },
          ]),
          rpc<{ value: { data: { parsed: { info: { supply: string } } } } | null }>('getAccountInfo', [
            TEST_MINT,
            { encoding: 'jsonParsed' },
          ]),
        ])
        const bySize: Record<number, number> = {}
        for (const a of owned) bySize[a.account.space] = (bySize[a.account.space] ?? 0) + 1
        const raw = mint.value?.data.parsed.info.supply ?? '0'
        const supply = (Number(raw) / 10 ** TOKEN_DECIMALS).toLocaleString('en-US', { maximumFractionDigits: 2 })
        if (alive)
          setS({ state: 'ok', executable: !!prog.value?.executable, accounts: owned.length, bySize, supply, slot: prog.context.slot })
      } catch (e) {
        if (alive) setS({ state: 'error', message: rpcMessage((e as Error).message) })
      }
    })()
    return () => {
      alive = false
    }
  }, [])
  return s
}
