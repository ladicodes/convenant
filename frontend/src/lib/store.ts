import { createContext, useContext, useSyncExternalStore } from 'react'
import { client, WALLETS } from './sim'
import type { Role } from './types'

export function useClient() {
  useSyncExternalStore(client.subscribe, client.getVersion)
  return client
}

export const RoleContext = createContext<{ role: Role; setRole: (r: Role) => void }>({
  role: 'trader',
  setRole: () => {},
})

export function useWallet() {
  const { role, setRole } = useContext(RoleContext)
  return { role, setRole, address: WALLETS[role] }
}

export function short(addr: string, n = 4) {
  return `${addr.slice(0, n)}…${addr.slice(-n)}`
}

export function relTime(ts: number, now: number) {
  const d = ts - now
  const a = Math.abs(d)
  const h = Math.floor(a / 3600)
  const m = Math.floor((a % 3600) / 60)
  const s = a % 60
  const str = h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s).padStart(2, '0')}s`
  return d >= 0 ? `in ${str}` : `${str} ago`
}

export function utc(ts: number) {
  return new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

export function clock(sec: number) {
  const s = Math.max(0, sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return [h, m, s % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
