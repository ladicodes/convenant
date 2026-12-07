import type { ChainMarket } from '../lib/devnet-core'

/** Plain-language label and colour role for each on-chain phase. */
export function phaseLabel(m: ChainMarket): { text: string; tone: 'ok' | 'late' | 'seal' | 'muted' } {
  switch (m.phase) {
    case 'OPEN':
      return { text: 'Open', tone: 'ok' }
    case 'LOCKED':
      return { text: 'Waiting for the result', tone: 'muted' }
    case 'EXPIRABLE':
      return { text: 'Deadline missed · anyone can expire', tone: 'late' }
    case 'EXPIRED':
      return { text: 'Expired · paying holders', tone: 'late' }
    case 'FINALIZED':
      return { text: `Settled on time · ${m.outcome === 'yes' ? 'Yes' : m.outcome === 'no' ? 'No' : '—'}`, tone: 'seal' }
  }
}
